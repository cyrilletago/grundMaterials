// GRUND MATERIALS — Cryptographie Web Crypto (Cloudflare Workers + Node.js 18+)
// - Hachage de mots de passe : PBKDF2-HMAC-SHA256 (100 000 itérations, sel 16 octets)
// - Tokens de session signés : HMAC-SHA256 avec comparaison temps constant

const SESSION_COOKIE_NAME = 'gm_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 jours
const PBKDF2_ITERATIONS = 100000;

function getSubtle() {
  if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle) {
    return globalThis.crypto.subtle;
  }
  throw new Error('Web Crypto API (crypto.subtle) indisponible dans cet environnement.');
}

function getRandomBytes(length) {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

function bytesToHex(bytes) {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  const clean = String(hex || '').trim();
  if (clean.length % 2 !== 0) return new Uint8Array(0);
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const padded = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function timingSafeEqual(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array)) return false;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function isHashedPassword(stored) {
  return typeof stored === 'string' && stored.startsWith('pbkdf2_sha256$');
}

async function hashPassword(plainPassword) {
  const subtle = getSubtle();
  const salt = getRandomBytes(16);
  const enc = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    enc.encode(String(plainPassword)),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derivedBits = await subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  const hashBytes = new Uint8Array(derivedBits);
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(hashBytes)}`;
}

async function verifyPassword(plainPassword, storedPassword) {
  if (!plainPassword || !storedPassword) return { valid: false, needsRehash: false };

  if (isHashedPassword(storedPassword)) {
    const parts = storedPassword.split('$');
    if (parts.length !== 4) return { valid: false, needsRehash: false };
    const iterations = parseInt(parts[1], 10) || PBKDF2_ITERATIONS;
    const salt = hexToBytes(parts[2]);
    const expectedHash = hexToBytes(parts[3]);
    if (salt.length === 0 || expectedHash.length === 0) return { valid: false, needsRehash: false };

    const subtle = getSubtle();
    const enc = new TextEncoder();
    const keyMaterial = await subtle.importKey(
      'raw',
      enc.encode(String(plainPassword)),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const derivedBits = await subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      keyMaterial,
      expectedHash.length * 8
    );
    const actualHash = new Uint8Array(derivedBits);
    const valid = timingSafeEqual(actualHash, expectedHash);
    return { valid, needsRehash: false };
  }

  // Compatibilité ascendante avec anciens mots de passe en clair (migration transparente)
  const enc = new TextEncoder();
  const a = enc.encode(String(plainPassword));
  const b = enc.encode(String(storedPassword));
  const valid = timingSafeEqual(a, b);
  return { valid, needsRehash: valid };
}

async function importHmacKey(secret) {
  const subtle = getSubtle();
  const enc = new TextEncoder();
  return subtle.importKey(
    'raw',
    enc.encode(String(secret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

async function createSessionToken(payload, secret) {
  const nowSec = Math.floor(Date.now() / 1000);
  const fullPayload = {
    uid: payload.uid,
    act: payload.act || null,
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS
  };
  const enc = new TextEncoder();
  const payloadB64 = toBase64Url(enc.encode(JSON.stringify(fullPayload)));
  const key = await importHmacKey(secret);
  const sigBuf = await getSubtle().sign('HMAC', key, enc.encode(payloadB64));
  const sigB64 = toBase64Url(new Uint8Array(sigBuf));
  return `${payloadB64}.${sigB64}`;
}

async function verifySessionToken(token, secret) {
  if (!token || typeof token !== 'string' || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  try {
    const enc = new TextEncoder();
    const key = await importHmacKey(secret);
    const expectedSigBuf = await getSubtle().sign('HMAC', key, enc.encode(payloadB64));
    const expectedSig = new Uint8Array(expectedSigBuf);
    const actualSig = fromBase64Url(sigB64);
    if (!timingSafeEqual(actualSig, expectedSig)) return null;

    const payloadJson = new TextDecoder().decode(fromBase64Url(payloadB64));
    const payload = JSON.parse(payloadJson);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload || !payload.uid || !payload.exp || payload.exp < nowSec) {
      return null;
    }
    return payload;
  } catch (_err) {
    return null;
  }
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  cookieHeader.split(';').forEach(part => {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) return;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch (_e) {
        out[key] = val;
      }
    }
  });
  return out;
}

function buildSessionCookieHeader(token, isHttps) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SECONDS}`
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

function buildClearSessionCookieHeader(isHttps) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0'
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

function generateRandomSecretHex() {
  return bytesToHex(getRandomBytes(32));
}

module.exports = {
  SESSION_COOKIE_NAME,
  hashPassword,
  verifyPassword,
  isHashedPassword,
  createSessionToken,
  verifySessionToken,
  parseCookies,
  buildSessionCookieHeader,
  buildClearSessionCookieHeader,
  generateRandomSecretHex
};
