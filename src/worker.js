// GRUND MATERIALS — Entrypoint Cloudflare Workers + Cloudflare D1 + Static Assets
import registerApiRoutes from './api-routes.js';
import { createD1Store } from './d1-store.js';

function getCorsHeaders(request) {
  const origin = request.headers.get('origin');
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization'
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return headers;
}

function compilePattern(pattern) {
  const keys = [];
  const regexStr = pattern
    .replace(/\/+$/, '')
    .replace(/:([a-zA-Z0-9_]+)/g, (_, key) => {
      keys.push(key);
      return '([^/]+)';
    });
  return { regex: new RegExp(`^${regexStr || '/'}/?$`), keys };
}

function createMiniExpressApp() {
  const middlewares = [];
  const routes = [];

  function addRoute(method, pathPattern, handler) {
    const { regex, keys } = compilePattern(pathPattern);
    routes.push({ method, regex, keys, handler });
  }

  return {
    use: (fn) => middlewares.push(fn),
    get: (p, h) => addRoute('GET', p, h),
    post: (p, h) => addRoute('POST', p, h),
    put: (p, h) => addRoute('PUT', p, h),
    patch: (p, h) => addRoute('PATCH', p, h),
    delete: (p, h) => addRoute('DELETE', p, h),
    middlewares,
    match(method, pathname) {
      for (const r of routes) {
        if (r.method !== method) continue;
        const m = pathname.match(r.regex);
        if (m) {
          const params = {};
          r.keys.forEach((k, idx) => {
            params[k] = decodeURIComponent(m[idx + 1] || '');
          });
          return { handler: r.handler, params };
        }
      }
      return null;
    }
  };
}

async function parseRequestBody(request) {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return {};
  }
  const contentType = (request.headers.get('content-type') || '').toLowerCase();
  try {
    if (contentType.includes('application/json')) {
      const text = await request.text();
      return text ? JSON.parse(text) : {};
    }
    if (contentType.includes('application/x-www-form-urlencoded')) {
      const text = await request.text();
      const params = new URLSearchParams(text);
      const obj = {};
      for (const [k, v] of params.entries()) obj[k] = v;
      return obj;
    }
    const text = await request.text();
    if (!text) return {};
    try {
      return JSON.parse(text);
    } catch (_e) {
      return { raw: text };
    }
  } catch (_err) {
    return {};
  }
}

async function sendWorkerTransactionalEmail(env, { to, subject, html, text }) {
  const toAddr = String(to || '').trim();
  if (!toAddr || !toAddr.includes('@')) {
    return { sent: false, reason: 'missing_recipient' };
  }
  const fromAddr = String(env.EMAIL_FROM || 'GRUND MATERIALS <no-reply@grundmaterials.com>').trim();

  // 1. Resend (recommandé : 3000 emails/mois gratuits vers n'importe quelle adresse depuis no-reply@grundmaterials.com)
  if (env.RESEND_API_KEY) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${env.RESEND_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: fromAddr,
          to: [toAddr],
          subject,
          html,
          text
        })
      });
      if (resp.ok) {
        const data = await resp.json().catch(() => ({}));
        return { sent: true, provider: 'resend', id: data.id || null };
      }
      const errText = await resp.text().catch(() => '');
      return { sent: false, provider: 'resend', reason: `http_${resp.status}`, error: errText.slice(0, 200) };
    } catch (e) {
      return { sent: false, provider: 'resend', reason: 'network_error', error: e.message };
    }
  }

  // 2. Brevo (300 emails/jour gratuits)
  if (env.BREVO_API_KEY) {
    try {
      const match = fromAddr.match(/^(.*?)<([^>]+)>$/);
      const senderObj = match
        ? { name: match[1].trim() || 'GRUND MATERIALS', email: match[2].trim() }
        : { name: 'GRUND MATERIALS', email: fromAddr };
      const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': env.BREVO_API_KEY,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          sender: senderObj,
          to: [{ email: toAddr }],
          subject,
          htmlContent: html,
          textContent: text
        })
      });
      if (resp.ok) {
        const data = await resp.json().catch(() => ({}));
        return { sent: true, provider: 'brevo', id: data.messageId || null };
      }
      const errText = await resp.text().catch(() => '');
      return { sent: false, provider: 'brevo', reason: `http_${resp.status}`, error: errText.slice(0, 200) };
    } catch (e) {
      return { sent: false, provider: 'brevo', reason: 'network_error', error: e.message };
    }
  }

  // 3. Cloudflare Email Sending native binding (si activé et bindé en env.EMAIL)
  if (env.EMAIL && typeof env.EMAIL.send === 'function') {
    try {
      const match = fromAddr.match(/^(.*?)<([^>]+)>$/);
      const fromObj = match
        ? { name: match[1].trim() || 'GRUND MATERIALS', email: match[2].trim() }
        : { name: 'GRUND MATERIALS', email: fromAddr };
      await env.EMAIL.send({
        from: fromObj,
        to: toAddr,
        subject,
        html,
        text
      });
      return { sent: true, provider: 'cloudflare_email' };
    } catch (e) {
      return { sent: false, provider: 'cloudflare_email', reason: 'binding_error', error: e.message };
    }
  }

  return { sent: false, reason: 'provider_not_configured' };
}

export default {
  async fetch(request, env, _ctx) {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    const isLocalHost = url.hostname === 'localhost' || url.hostname === '127.0.0.1';

    // 0. Forcer HTTPS (redirection 301 permanente pour éviter tout accès HTTP non sécurisé sur iPhone/Safari)
    if (!isLocalHost && url.protocol === 'http:') {
      const httpsUrl = new URL(request.url);
      httpsUrl.protocol = 'https:';
      return new Response(null, {
        status: 301,
        headers: {
          'Location': httpsUrl.toString(),
          'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
          'Cache-Control': 'no-cache'
        }
      });
    }

    const securityHeaders = isLocalHost
      ? { 'X-Content-Type-Options': 'nosniff' }
      : {
          'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'strict-origin-when-cross-origin',
          'Content-Security-Policy': 'upgrade-insecure-requests'
        };
    const corsHeaders = { ...getCorsHeaders(request), ...securityHeaders };

    // 1. Préflight CORS
    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // 2. Routes API -> Cloudflare D1
    if (url.pathname.startsWith('/api/')) {
      const startMs = Date.now();
      try {
        const { DB, flush } = await createD1Store(env.DB);
        const miniApp = createMiniExpressApp();
        registerApiRoutes(miniApp, DB, {
          sessionSecret: env.SESSION_SECRET || null,
          environment: env.APP_ENV || 'production',
          sendEmail: (payload) => sendWorkerTransactionalEmail(env, payload),
          emailConfigured: Boolean(env.RESEND_API_KEY || env.BREVO_API_KEY || (env.EMAIL && typeof env.EMAIL.send === 'function'))
        });

        const matched = miniApp.match(method, url.pathname);
        if (!matched) {
          return new Response(
            JSON.stringify({ success: false, message: `Route API introuvable : ${method} ${url.pathname}` }),
            {
              status: 404,
              headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders }
            }
          );
        }

        const headersObj = {};
        for (const [k, v] of request.headers.entries()) {
          headersObj[k.toLowerCase()] = v;
        }

        const queryObj = {};
        for (const [k, v] of url.searchParams.entries()) {
          queryObj[k] = v;
        }

        const bodyObj = await parseRequestBody(request);
        const isHttps = url.protocol === 'https:' || headersObj['x-forwarded-proto'] === 'https';

        const req = {
          method,
          path: url.pathname,
          url: url.pathname + url.search,
          headers: headersObj,
          query: queryObj,
          params: matched.params,
          body: bodyObj,
          secure: isHttps,
          protocol: isHttps ? 'https' : 'http'
        };

        let statusCode = 200;
        const responseHeaders = new Headers(corsHeaders);
        let responseBody = null;
        let sent = false;

        const res = {
          status(code) {
            statusCode = code;
            return res;
          },
          setHeader(key, value) {
            if (key.toLowerCase() === 'set-cookie') {
              responseHeaders.append(key, value);
            } else {
              responseHeaders.set(key, value);
            }
            return res;
          },
          json(payload) {
            if (!responseHeaders.has('Content-Type')) {
              responseHeaders.set('Content-Type', 'application/json; charset=utf-8');
            }
            responseBody = JSON.stringify(payload);
            sent = true;
            return res;
          },
          send(payload) {
            if (typeof payload === 'object' && payload !== null) {
              return res.json(payload);
            }
            if (!responseHeaders.has('Content-Type')) {
              responseHeaders.set('Content-Type', 'text/plain; charset=utf-8');
            }
            responseBody = payload === undefined || payload === null ? '' : String(payload);
            sent = true;
            return res;
          }
        };

        // Exécuter les middlewares (authentification / session signée)
        for (const mw of miniApp.middlewares) {
          let nextCalled = false;
          await mw(req, res, () => {
            nextCalled = true;
          });
          if (sent || !nextCalled) break;
        }

        if (!sent) {
          await matched.handler(req, res);
        }

        // Persister de manière atomique dans Cloudflare D1 avant de répondre
        await flush();

        console.log(JSON.stringify({
          event: 'api_request',
          env: env.APP_ENV || 'production',
          method,
          path: url.pathname,
          status: statusCode,
          duration_ms: Date.now() - startMs
        }));

        if (!sent) {
          return new Response(null, { status: statusCode, headers: responseHeaders });
        }
        return new Response(responseBody, { status: statusCode, headers: responseHeaders });
      } catch (err) {
        console.error(JSON.stringify({
          event: 'api_error',
          env: env.APP_ENV || 'production',
          method,
          path: url.pathname,
          error: err instanceof Error ? err.message : String(err)
        }));
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Erreur interne serveur (Cloudflare Worker / D1).',
            error: err instanceof Error ? err.message : String(err)
          }),
          {
            status: 500,
            headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders }
          }
        );
      }
    }

    // 3. Fichiers statiques (public/index.html, css, js, PWA manifest & sw.js) servis par Workers Assets
    if (env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      const headers = new Headers(assetRes.headers);
      Object.entries(securityHeaders).forEach(([k, v]) => headers.set(k, v));
      if (url.pathname === '/sw.js') {
        headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
        headers.set('Service-Worker-Allowed', '/');
      } else if (url.pathname === '/manifest.webmanifest') {
        headers.set('Content-Type', 'application/manifest+json; charset=utf-8');
        headers.set('Cache-Control', 'no-cache');
      }
      const isTestEnv = String(env.APP_ENV || 'production').toLowerCase() === 'test';
      const contentType = (headers.get('content-type') || '').toLowerCase();
      if (isTestEnv && contentType.includes('text/html')) {
        let html = await assetRes.text();
        html = html
          .replace(/<body(\b[^>]*)>/i, '<body$1 data-app-env="test">')
          .replace(/<title>/i, '<title>[TEST] ');
        headers.delete('content-length');
        headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
        return new Response(html, { status: assetRes.status, statusText: assetRes.statusText, headers });
      }
      return new Response(assetRes.body, { status: assetRes.status, statusText: assetRes.statusText, headers });
    }

    return new Response('GRUND MATERIALS Worker actif — assets non configurés.', { status: 404 });
  }
};
