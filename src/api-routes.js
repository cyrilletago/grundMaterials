// GRUND MATERIALS — Toutes les routes API (partagées entre Node Express local et Cloudflare Workers + D1)
// Aucune dépendance Node (fs/http/path) : fonctionne sur le runtime V8 Cloudflare Workers ET sur Node.js.

const {
  SESSION_COOKIE_NAME,
  SESSION_TTL_LONG_SECONDS,
  SESSION_TTL_SHORT_SECONDS,
  RESET_TOKEN_TTL_MS,
  validateStrongPassword,
  sha256Hex,
  generateResetToken,
  hashPassword,
  verifyPassword,
  createSessionToken,
  verifySessionToken,
  parseCookies,
  buildSessionCookieHeader,
  buildClearSessionCookieHeader,
  generateRandomSecretHex
} = require('./auth-crypto');
const { DEFAULT_ROLE_PERMISSIONS, DEFAULT_PHYSICAL_SITE, DEFAULT_REFERENTIELS, DEFAULT_WHATSAPP_CONFIG } = require('./defaults');

module.exports = function registerApiRoutes(app, DB, options = {}) {
const APP_ENV = options.environment || 'production';
const EMAIL_CONFIGURED = Boolean(options.emailConfigured);

async function dispatchTransactionalEmail(payload) {
  if (typeof options.sendEmail === 'function') {
    return options.sendEmail(payload);
  }
  return { sent: false, reason: 'provider_not_configured' };
}

function getRequestPublicOrigin(req) {
  const hdrs = (req && req.headers) || {};
  if (hdrs.origin && /^https?:\/\//i.test(String(hdrs.origin))) {
    return String(hdrs.origin).replace(/\/+$/, '');
  }
  const proto = isRequestHttps(req) ? 'https' : 'http';
  const host = hdrs['x-forwarded-host'] || hdrs.host || 'grundmaterials.com';
  return `${proto}://${host}`.replace(/\/+$/, '');
}

function generateUniqueInvoiceNumber(salesListOverride = null) {
  const year = new Date().getFullYear();
  const prefix = `FAC-${year}-`;
  const sales = Array.isArray(salesListOverride) ? salesListOverride : (DB.getSales() || []);
  const credits = DB.getClientCredits ? (DB.getClientCredits() || []) : [];
  let maxSeq = 0;
  const scanInv = (inv) => {
    const s = String(inv || '').trim();
    if (!s.startsWith(prefix)) return;
    const m = s.slice(prefix.length).match(/^(\d+)/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  };
  sales.forEach(s => s && scanInv(s.invoice_number));
  credits.forEach(c => c && scanInv(c.invoice_number));
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

function buildPasswordResetEmailContent({ compName, userName, username, resetUrl, expiresMinutes = 15 }) {
  const safeComp = String(compName || 'GRUND MATERIALS');
  const safeUser = String(userName || username || 'Utilisateur');
  const subject = `[${safeComp}] Réinitialisation de votre mot de passe`;
  const text = [
    `Bonjour ${safeUser},`,
    ``,
    `Une demande de réinitialisation de mot de passe a été effectuée pour votre compte "${username}" sur ${safeComp}.`,
    ``,
    `Cliquez sur le lien ci-dessous pour définir un nouveau mot de passe sécurisé (valable ${expiresMinutes} minutes, usage unique) :`,
    resetUrl,
    ``,
    `Si vous n'êtes pas à l'origine de cette demande, vous pouvez ignorer cet email en toute sécurité.`,
    ``,
    `— ${safeComp}`
  ].join('\n');

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; background:#f5f5f7; padding:32px 16px; color:#1d1d1f;">
      <div style="max-width:520px; margin:0 auto; background:#ffffff; border-radius:18px; padding:32px 28px; border:1px solid #e5e7eb;">
        <div style="font-size:18px; font-weight:800; color:#0f5c64; letter-spacing:-0.01em; margin-bottom:4px;">${safeComp}</div>
        <div style="font-size:12px; color:#6e6e73; margin-bottom:22px;">Sécurité du compte</div>
        <p style="font-size:15px; line-height:1.55; margin:0 0 14px;">Bonjour <strong>${safeUser}</strong>,</p>
        <p style="font-size:14.5px; line-height:1.55; color:#424245; margin:0 0 22px;">
          Cliquez sur le bouton ci-dessous pour réinitialiser le mot de passe de votre compte <strong>${username}</strong>. Ce lien est à usage unique et expire dans <strong>${expiresMinutes} minutes</strong>.
        </p>
        <div style="text-align:center; margin:24px 0;">
          <a href="${resetUrl}" style="display:inline-block; background:#0f5c64; color:#ffffff; text-decoration:none; font-weight:700; font-size:14.5px; padding:12px 26px; border-radius:980px;">
            Réinitialiser mon mot de passe
          </a>
        </div>
        <p style="font-size:12px; color:#6e6e73; line-height:1.5; word-break:break-all; margin:18px 0 0;">
          Si le bouton ne s'affiche pas, copiez ce lien dans votre navigateur :<br>
          <a href="${resetUrl}" style="color:#0f5c64;">${resetUrl}</a>
        </p>
        <hr style="border:none; border-top:1px solid #e5e7eb; margin:22px 0 14px;">
        <p style="font-size:11.5px; color:#86868b; margin:0;">
          Si vous n'avez pas demandé cette réinitialisation, ignorez simplement ce message.
        </p>
      </div>
    </div>
  `;
  return { subject, text, html };
}

function getSessionSecret() {
  if (options.sessionSecret && String(options.sessionSecret).trim().length >= 16) {
    return String(options.sessionSecret).trim();
  }
  const company = DB.getCompany();
  if (company && company._session_secret && String(company._session_secret).length >= 32) {
    return company._session_secret;
  }
  const generated = generateRandomSecretHex();
  const updated = { ...(company || {}), _session_secret: generated };
  DB.saveCompany(updated);
  return generated;
}

function normalizeReferentielItem(item) {
  if (typeof item === 'string') {
    const t = item.trim();
    return t ? { value: t, label: t } : null;
  }
  if (!item || typeof item !== 'object') return null;
  const label = String(item.label || item.name || item.value || '').trim();
  const value = String(item.value !== undefined && item.value !== '' ? item.value : label).trim();
  if (!label || !value) return null;
  return { value, label };
}

function getEffectiveReferentiels(companyOverride = null) {
  const comp = companyOverride || DB.getCompany() || {};
  const saved = (comp && comp.referentiels && typeof comp.referentiels === 'object') ? comp.referentiels : {};
  const physicalSite = String(comp.physical_site || '').trim() || DEFAULT_PHYSICAL_SITE;
  const merged = {};

  Object.keys(DEFAULT_REFERENTIELS).forEach(key => {
    const rawList = Array.isArray(saved[key]) ? saved[key] : null;
    if (rawList && rawList.length > 0) {
      const cleaned = rawList.map(normalizeReferentielItem).filter(Boolean);
      merged[key] = cleaned.length > 0 ? cleaned : JSON.parse(JSON.stringify(DEFAULT_REFERENTIELS[key]));
    } else if (key === 'storage_locations') {
      merged[key] = [{ value: physicalSite, label: physicalSite }];
    } else {
      merged[key] = JSON.parse(JSON.stringify(DEFAULT_REFERENTIELS[key]));
    }
  });

  // Filtrer d'éventuels anciens codes codés en dur si aucun lieu personnalisé n'existe
  if (!Array.isArray(saved.storage_locations) || saved.storage_locations.length === 0) {
    merged.storage_locations = [{ value: physicalSite, label: physicalSite }];
  }
  return merged;
}

function getDefaultStorageLocation(companyOverride = null) {
  const comp = companyOverride || DB.getCompany() || {};
  const site = String(comp.physical_site || '').trim();
  if (site) return site;
  const refs = getEffectiveReferentiels(comp);
  if (refs.storage_locations && refs.storage_locations.length > 0) {
    return refs.storage_locations[0].label || refs.storage_locations[0].value || DEFAULT_PHYSICAL_SITE;
  }
  return DEFAULT_PHYSICAL_SITE;
}

function resolveStorageLocation(explicitDepot, productDepot = '') {
  const cleanExplicit = String(explicitDepot || '').trim();
  if (cleanExplicit && cleanExplicit !== 'DEP-BONABERI' && cleanExplicit !== 'DEP-NDOKOTI') {
    return cleanExplicit;
  }
  const cleanProd = String(productDepot || '').trim();
  if (cleanProd && cleanProd !== 'DEP-BONABERI' && cleanProd !== 'DEP-NDOKOTI' && cleanProd !== 'BOUTIQUE') {
    return cleanProd;
  }
  return getDefaultStorageLocation();
}

function syncDepotsFromReferentiels(storageLocations) {
  if (!Array.isArray(storageLocations) || storageLocations.length === 0) return;
  const nextDepots = storageLocations.map((loc, idx) => ({
    id: loc.value || loc.label,
    name: loc.label || loc.value,
    type: idx === 0 ? 'magasin' : 'depot',
    is_default_exit: idx === 0
  }));
  if (typeof DB.saveDepots === 'function') {
    DB.saveDepots(nextDepots);
  }
}

function getEffectiveWhatsappConfig(companyOverride = null) {
  const comp = companyOverride || DB.getCompany() || {};
  const saved = (comp && comp.whatsapp_config && typeof comp.whatsapp_config === 'object') ? comp.whatsapp_config : {};
  const cleanTemplates = Array.isArray(saved.templates)
    ? saved.templates
        .map((t, idx) => {
          if (!t || typeof t !== 'object') return null;
          const title = String(t.title || '').trim();
          const body = String(t.body || '').trim();
          if (!title || !body) return null;
          return {
            id: String(t.id || `tpl_${idx + 1}`).trim(),
            icon: String(t.icon || '💬').trim().slice(0, 6),
            title,
            desc: String(t.desc || '').trim(),
            subject: String(t.subject || title).trim(),
            body
          };
        })
        .filter(Boolean)
    : [];

  return {
    catalog_intro: (saved.catalog_intro !== undefined && String(saved.catalog_intro).trim())
      ? String(saved.catalog_intro)
      : DEFAULT_WHATSAPP_CONFIG.catalog_intro,
    catalog_footer: (saved.catalog_footer !== undefined && String(saved.catalog_footer).trim())
      ? String(saved.catalog_footer)
      : DEFAULT_WHATSAPP_CONFIG.catalog_footer,
    campaign_subject: (saved.campaign_subject !== undefined && String(saved.campaign_subject).trim())
      ? String(saved.campaign_subject)
      : DEFAULT_WHATSAPP_CONFIG.campaign_subject,
    campaign_body: (saved.campaign_body !== undefined && String(saved.campaign_body).trim())
      ? String(saved.campaign_body)
      : DEFAULT_WHATSAPP_CONFIG.campaign_body,
    templates: cleanTemplates.length > 0
      ? cleanTemplates
      : JSON.parse(JSON.stringify(DEFAULT_WHATSAPP_CONFIG.templates))
  };
}

function sanitizeCompany(company) {
  if (!company) return {};
  const { _session_secret, _catalog_seeded_v1, ...safe } = company;
  const physicalSite = String(safe.physical_site || '').trim() || DEFAULT_PHYSICAL_SITE;
  return {
    ...safe,
    physical_site: physicalSite,
    role_permissions: getEffectiveRolePermissionsMatrix(safe),
    referentiels: getEffectiveReferentiels({ ...safe, physical_site: physicalSite }),
    whatsapp_config: getEffectiveWhatsappConfig(safe)
  };
}

// Helpers Carrelage : les prix (achat & vente) des carreaux sont en FCFA/m², tandis que les quantités sont en cartons (surface_par_carton_m2)
function isTileCategoryBackend(catId, categoriesListArg = null) {
  const cid = String(catId || '').trim().toLowerCase();
  if (!cid) return false;
  if (cid.includes('accessoire') || cid.includes('colle') || cid.includes('tole')) return false;
  if (cid.includes('carreau') || cid.includes('faience') || cid.includes('faïence')) return true;
  const cats = Array.isArray(categoriesListArg) ? categoriesListArg : (DB.getCategories ? DB.getCategories() : []);
  const found = cats.find(c => String(c.id || '').toLowerCase() === cid);
  if (!found) return false;
  const name = String(found.name || '').toLowerCase();
  const type = String(found.type || '').toLowerCase();
  if (name.includes('accessoire') || name.includes('colle')) return false;
  return type === 'carreau' || name.includes('carreau') || name.includes('faïence') || name.includes('faience');
}

function isTileProductBackend(prod, categoriesListArg = null) {
  if (!prod || prod.is_prestation) return false;
  return isTileCategoryBackend(prod.category_id, categoriesListArg);
}

function getProductM2PerCartonBackend(prod, categoriesListArg = null) {
  if (!isTileProductBackend(prod, categoriesListArg)) return 1;
  const surf = Number(prod.surface_par_carton_m2);
  return (surf > 0 && isFinite(surf)) ? surf : 1;
}

function getStoredItemM2FactorBackend(item) {
  if (!item || item.is_prestation) return 1;
  if (item.is_tile_m2 === true) {
    const s = Number(item.surface_par_carton_m2);
    return (s > 0 && isFinite(s)) ? s : 1;
  }
  return 1;
}

function getEffectiveRolePermissionsMatrix(companyOverride = null) {
  const comp = companyOverride || DB.getCompany() || {};
  const saved = (comp && comp.role_permissions && typeof comp.role_permissions === 'object') ? comp.role_permissions : {};
  const merged = {};
  Object.keys(DEFAULT_ROLE_PERMISSIONS).forEach(role => {
    merged[role] = { ...DEFAULT_ROLE_PERMISSIONS[role] };
    if (saved[role] && typeof saved[role] === 'object') {
      Object.keys(DEFAULT_ROLE_PERMISSIONS[role]).forEach(permKey => {
        if (typeof saved[role][permKey] === 'boolean') {
          merged[role][permKey] = saved[role][permKey];
        }
      });
    }
  });
  return merged;
}

function userHasPermission(user, permKey) {
  if (!user) return false;
  if (isPlatformAdmin(user)) return true;
  const matrix = getEffectiveRolePermissionsMatrix();
  const roles = getUserRoles(user);
  return roles.some(r => {
    const mapped = (r === 'admin') ? 'partenaire' : r;
    return Boolean(matrix[mapped] && matrix[mapped][permKey] === true);
  });
}

const VALID_ROLES = ['super_admin', 'partenaire', 'directeur', 'employe', 'commercial'];
const ROLE_PRIORITY = ['super_admin', 'partenaire', 'directeur', 'employe', 'commercial'];

const ROLE_DEFAULT_LABELS = {
  'super_admin': 'Administrateur de Plateforme',
  'partenaire': 'Partenaire / Actionnaire',
  'directeur': 'Directeur / Gérant Boutique',
  'employe': 'Employé(e) Boutique',
  'commercial': 'Commercial / Apporteur d\'Affaires'
};

function normalizeUserRoles(rolesInput, fallbackRole) {
  let raw = [];
  if (Array.isArray(rolesInput)) {
    raw = rolesInput;
  } else if (typeof rolesInput === 'string' && rolesInput.trim()) {
    raw = rolesInput.split(',');
  } else if (fallbackRole) {
    raw = [fallbackRole];
  }
  const normalized = [];
  raw.forEach(r => {
    let clean = String(r || '').trim().toLowerCase();
    if (clean === 'admin') clean = 'partenaire';
    if (VALID_ROLES.includes(clean) && !normalized.includes(clean)) {
      normalized.push(clean);
    }
  });
  normalized.sort((a, b) => ROLE_PRIORITY.indexOf(a) - ROLE_PRIORITY.indexOf(b));
  return normalized;
}

function getUserRoles(user) {
  if (!user) return [];
  if (Array.isArray(user.roles)) {
    return normalizeUserRoles(user.roles, null);
  }
  return normalizeUserRoles(null, user.role);
}

function getPrimaryRole(rolesArr) {
  if (!Array.isArray(rolesArr) || rolesArr.length === 0) return null;
  for (const r of ROLE_PRIORITY) {
    if (rolesArr.includes(r)) return r;
  }
  return rolesArr[0];
}

function buildRoleLabel(rolesArr) {
  if (!rolesArr || rolesArr.length === 0) return 'Aucun rôle';
  return rolesArr.map(r => ROLE_DEFAULT_LABELS[r] || r.toUpperCase()).join(' • ');
}

function userHasRole(user, roleName) {
  return getUserRoles(user).includes(roleName);
}

function userHasAnyRole(user, roleNames) {
  const roles = getUserRoles(user);
  return roleNames.some(r => roles.includes(r));
}

function normalizeOptionalEmail(raw) {
  if (raw === undefined || raw === null) return { valid: true, value: '' };
  const clean = String(raw).trim().toLowerCase();
  if (!clean) return { valid: true, value: '' };
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(clean)) {
    return { valid: false, message: "Format d'adresse e-mail invalide (ex: nom@domaine.com)." };
  }
  return { valid: true, value: clean };
}

function normalizeGuideState(raw) {
  const s = (raw && typeof raw === 'object') ? raw : {};
  const completedGuides = Array.isArray(s.completed_guides)
    ? [...new Set(s.completed_guides.map(x => String(x || '').trim()).filter(Boolean))].slice(0, 50)
    : [];
  return {
    completed_onboarding: Boolean(s.completed_onboarding),
    dismissed_onboarding: Boolean(s.dismissed_onboarding),
    last_step_index: Math.max(0, Math.min(100, parseInt(s.last_step_index, 10) || 0)),
    completed_guides: completedGuides,
    show_hotspots: s.show_hotspots !== false,
    updated_at: s.updated_at || null
  };
}

function normalizeUserAcronym(val) {
  return String(val || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 8);
}

function computeUserAcronym(name, existingUsers = [], excludeId = null) {
  const cleaned = String(name || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/(?:^|\s)(M\.|MR\.?|MME\.?|MLLE\.?|DR\.?|PR\.?|ETS\.?|STE\.?)(?=\s|$)/gi, ' ')
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  let base = '';
  if (words.length >= 2) {
    base = words.slice(0, 3).map(w => w[0]).join('').toUpperCase();
  } else if (words.length === 1) {
    base = words[0].slice(0, 3).toUpperCase();
  } else {
    base = 'OP';
  }
  if (!existingUsers || existingUsers.length === 0) return base;

  const taken = new Set(
    existingUsers
      .filter(u => u && (!excludeId || u.id !== excludeId))
      .map(u => normalizeUserAcronym(u.acronym || ''))
      .filter(Boolean)
  );
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}${n}`)) n++;
  return `${base}${n}`.slice(0, 8);
}

function resolveUserAcronym(userOrIdOrName, allUsers = null) {
  const users = Array.isArray(allUsers) ? allUsers : DB.getUsers();
  if (userOrIdOrName && typeof userOrIdOrName === 'object') {
    if (userOrIdOrName.acronym && normalizeUserAcronym(userOrIdOrName.acronym)) {
      return normalizeUserAcronym(userOrIdOrName.acronym);
    }
    const found = users.find(u => u.id === userOrIdOrName.id);
    if (found && found.acronym && normalizeUserAcronym(found.acronym)) {
      return normalizeUserAcronym(found.acronym);
    }
    return computeUserAcronym(userOrIdOrName.name || userOrIdOrName.username || 'OP');
  }
  if (typeof userOrIdOrName === 'string' && userOrIdOrName.trim()) {
    const key = userOrIdOrName.trim();
    const found = users.find(u => u.id === key || (u.name && u.name.trim().toLowerCase() === key.toLowerCase()));
    if (found) {
      return normalizeUserAcronym(found.acronym) || computeUserAcronym(found.name);
    }
    return computeUserAcronym(key);
  }
  return 'OP';
}

function sanitizeUser(u, includePin = false) {
  if (!u) return null;
  const { password, pin, password_reset, ...rest } = u;
  const roles = getUserRoles(u);
  const primaryRole = getPrimaryRole(roles) || '';
  const hasActiveReset = Boolean(password_reset && password_reset.expires_at && new Date(password_reset.expires_at).getTime() > Date.now());
  const out = {
    ...rest,
    email: rest.email || '',
    acronym: normalizeUserAcronym(rest.acronym) || computeUserAcronym(rest.name || rest.username || 'OP'),
    role: primaryRole,
    roles,
    roleLabel: rest.roleLabel || buildRoleLabel(roles),
    guide_state: normalizeGuideState(rest.guide_state),
    session_version: Number(rest.session_version || 1),
    must_change_password: Boolean(rest.must_change_password),
    last_login_at: rest.last_login_at || null,
    password_reset_requested_at: rest.password_reset_requested_at || null,
    has_active_reset_link: hasActiveReset,
    locked_until: (rest.locked_until && new Date(rest.locked_until).getTime() > Date.now()) ? rest.locked_until : null
  };
  return includePin ? { ...out, pin } : out;
}

function isRequestHttps(req) {
  if (req.secure) return true;
  if (req.protocol === 'https') return true;
  const proto = req.headers && (req.headers['x-forwarded-proto'] || req.headers['x-forwarded-protocol']);
  return String(proto || '').toLowerCase() === 'https';
}

function extractSessionToken(req) {
  const cookies = parseCookies(req.headers ? req.headers.cookie : '');
  if (cookies[SESSION_COOKIE_NAME]) return cookies[SESSION_COOKIE_NAME];
  const authHeader = req.headers && req.headers.authorization;
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

function getAuthUser(req) {
  return (req.authSession && req.authSession.activeUser) ? req.authSession.activeUser : null;
}

function getRealAuthUser(req) {
  return (req.authSession && req.authSession.realUser) ? req.authSession.realUser : null;
}

function isPlatformAdmin(user) {
  return userHasRole(user, 'super_admin');
}

function isPartnerOrHigher(user) {
  return userHasAnyRole(user, ['super_admin', 'partenaire']);
}

function isDirectorOrHigher(user) {
  return userHasAnyRole(user, ['super_admin', 'partenaire', 'directeur']);
}

// ==========================================
// MIDDLEWARE GLOBAL DE SESSION SIGNÉE (PRODUCTION-READY)
// - Vérifie uniquement le cookie HttpOnly signé HMAC-SHA256
// - Bloque tout accès anonyme aux routes /api/* protégées
// - Seul un super_admin authentifié peut basculer (impersonate) vers un autre profil
// ==========================================
const PUBLIC_API_ROUTES = new Set([
  'GET:/api/auth/me',
  'POST:/api/auth/login',
  'POST:/api/auth/logout',
  'POST:/api/auth/forgot-password',
  'POST:/api/auth/reset-password/verify',
  'POST:/api/auth/reset-password/complete',
  'GET:/api/company/public'
]);

app.use(async (req, res, next) => {
  const reqPath = (req.path || req.url || '').split('?')[0].replace(/\/+$/, '') || '/';
  if (!reqPath.startsWith('/api/')) {
    return next();
  }

  req.authSession = null;
  const token = extractSessionToken(req);
  if (token) {
    const secret = getSessionSecret();
    const payload = await verifySessionToken(token, secret);
    if (payload && payload.uid) {
      const users = DB.getUsers();
      const realUser = users.find(u => u.id === payload.uid && u.active !== false && getUserRoles(u).length > 0);
      const tokenSv = Number(payload.sv || 1);
      const userSv = Number((realUser && realUser.session_version) || 1);
      if (realUser && tokenSv === userSv) {
        let activeUser = realUser;
        let isImpersonating = false;
        if (payload.act && payload.act !== realUser.id && isPlatformAdmin(realUser)) {
          const target = users.find(u => u.id === payload.act && u.active !== false && getUserRoles(u).length > 0);
          if (target) {
            activeUser = target;
            isImpersonating = true;
          }
        }
        req.authSession = {
          realUser,
          activeUser,
          isImpersonating,
          canSwitchProfile: isPlatformAdmin(realUser),
          rememberMe: payload.rem !== 0
        };

        // Session glissante : prolonger silencieusement le cookie tant que l'utilisateur reste actif
        const nowSec = Math.floor(Date.now() / 1000);
        const ttl = payload.rem === 0 ? SESSION_TTL_SHORT_SECONDS : SESSION_TTL_LONG_SECONDS;
        const slideThreshold = Math.floor(ttl * 0.5);
        if (payload.exp && (payload.exp - nowSec) < slideThreshold) {
          try {
            const refreshedToken = await createSessionToken(
              { uid: realUser.id, act: isImpersonating ? activeUser.id : null, sv: userSv, rem: payload.rem !== 0 },
              secret,
              ttl
            );
            res.setHeader('Set-Cookie', buildSessionCookieHeader(refreshedToken, isRequestHttps(req), ttl));
          } catch (_) {}
        }
      }
    }
  }

  const routeKey = `${String(req.method || 'GET').toUpperCase()}:${reqPath}`;
  if (PUBLIC_API_ROUTES.has(routeKey)) {
    return next();
  }

  if (!req.authSession || !req.authSession.activeUser) {
    return res.status(401).json({
      success: false,
      code: 'AUTH_REQUIRED',
      message: 'Session expirée ou non authentifiée. Veuillez vous connecter.'
    });
  }

  return next();
});

// ==========================================
// 1. AUTH & USERS
// ==========================================
app.get('/api/company/public', (req, res) => {
  const comp = sanitizeCompany(DB.getCompany());
  res.json({
    success: true,
    company: {
      name: comp.name || 'GRUND MATERIALS',
      slogan: comp.slogan || 'Gestion Boutique & Matériaux'
    },
    environment: APP_ENV
  });
});

app.get('/api/auth/me', (req, res) => {
  const comp = sanitizeCompany(DB.getCompany());
  if (!req.authSession || !req.authSession.activeUser) {
    return res.json({
      success: true,
      authenticated: false,
      environment: APP_ENV,
      email_configured: EMAIL_CONFIGURED,
      company: {
        name: comp.name || 'GRUND MATERIALS',
        slogan: comp.slogan || 'Gestion Boutique & Matériaux',
        physical_site: comp.physical_site || '',
        email: comp.email || '',
        phone: comp.phone || ''
      }
    });
  }
  const { realUser, activeUser, isImpersonating, canSwitchProfile } = req.authSession;
  const usersEnsured = ensureUsersHavePromoCodes();
  const freshActive = usersEnsured.find(u => u.id === activeUser.id) || activeUser;
  const freshReal = usersEnsured.find(u => u.id === realUser.id) || realUser;
  res.json({
    success: true,
    authenticated: true,
    environment: APP_ENV,
    email_configured: EMAIL_CONFIGURED,
    user: sanitizeUser(freshActive, true),
    realUser: sanitizeUser(freshReal, true),
    isImpersonating,
    canSwitchProfile,
    company: {
      name: comp.name || 'GRUND MATERIALS',
      slogan: comp.slogan || 'Gestion Boutique & Matériaux',
      physical_site: comp.physical_site || '',
      email: comp.email || '',
      phone: comp.phone || ''
    }
  });
});

app.get('/api/auth/guide-state', (req, res) => {
  const authUser = getAuthUser(req);
  if (!authUser) {
    return res.status(401).json({ success: false, message: "Non authentifié." });
  }
  res.json({ success: true, guide_state: normalizeGuideState(authUser.guide_state) });
});

app.put('/api/auth/guide-state', (req, res) => {
  const authUser = getAuthUser(req);
  if (!authUser) {
    return res.status(401).json({ success: false, message: "Non authentifié." });
  }
  const users = DB.getUsers();
  const idx = users.findIndex(u => u.id === authUser.id);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: "Utilisateur introuvable." });
  }
  const current = normalizeGuideState(users[idx].guide_state);
  const incoming = (req.body && typeof req.body === 'object') ? req.body : {};
  const merged = normalizeGuideState({
    ...current,
    ...incoming,
    updated_at: new Date().toISOString()
  });
  users[idx].guide_state = merged;
  DB.saveUsers(users);
  res.json({ success: true, guide_state: merged });
});

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes

app.post('/api/auth/login', async (req, res) => {
  const { username, password, remember_me } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({
      success: false,
      message: "Veuillez saisir votre identifiant et votre mot de passe."
    });
  }

  const cleanUsername = String(username).trim().toLowerCase();
  const users = DB.getUsers();
  const idx = users.findIndex(u => {
    if (!u || u.active === false) return false;
    const uName = String(u.username || '').trim().toLowerCase();
    const uEmail = String(u.email || '').trim().toLowerCase();
    if (uName === cleanUsername) return true;
    if (uEmail && uEmail === cleanUsername) return true;
    if (u.id === 'usr_platform_admin' && (cleanUsername === 'admin' || cleanUsername === 'superadmin')) return true;
    return false;
  });

  if (idx === -1) {
    return res.status(401).json({ success: false, message: "Identifiant ou mot de passe incorrect." });
  }

  const found = users[idx];
  const nowMs = Date.now();
  if (found.locked_until && new Date(found.locked_until).getTime() > nowMs) {
    const waitSec = Math.max(1, Math.ceil((new Date(found.locked_until).getTime() - nowMs) / 1000));
    const waitMin = Math.ceil(waitSec / 60);
    return res.status(429).json({
      success: false,
      code: 'ACCOUNT_LOCKED',
      message: `Trop de tentatives échouées. Compte temporairement verrouillé — réessayez dans ${waitMin} minute(s) ou utilisez « Mot de passe oublié ».`
    });
  }

  const foundRoles = getUserRoles(found);
  if (foundRoles.length === 0) {
    return res.status(403).json({
      success: false,
      message: "Ce compte ne dispose d'aucun rôle actif autorisant la connexion à la plateforme."
    });
  }
  const check = await verifyPassword(String(password), found.password);
  if (!check.valid) {
    const nextFails = (Number(users[idx].failed_login_attempts) || 0) + 1;
    users[idx].failed_login_attempts = nextFails;
    if (nextFails >= MAX_FAILED_LOGIN_ATTEMPTS) {
      users[idx].locked_until = new Date(nowMs + LOGIN_LOCKOUT_MS).toISOString();
      DB.saveUsers(users);
      DB.logAudit(found, "COMPTE_VERROUILLE_TEMPORAIRE", `Verrouillage 5 min après ${nextFails} tentatives échouées (${found.username})`, "AUTH");
      return res.status(429).json({
        success: false,
        code: 'ACCOUNT_LOCKED',
        message: "Trop de tentatives incorrectes. Compte verrouillé pendant 5 minutes par sécurité."
      });
    }
    DB.saveUsers(users);
    const remaining = MAX_FAILED_LOGIN_ATTEMPTS - nextFails;
    return res.status(401).json({
      success: false,
      message: `Identifiant ou mot de passe incorrect.${remaining <= 2 ? ` (${remaining} tentative(s) restante(s) avant verrouillage temporaire)` : ''}`
    });
  }

  // Connexion réussie : reset tentatives, enregistrer dernière connexion, migrer hash si besoin
  users[idx].failed_login_attempts = 0;
  users[idx].locked_until = null;
  users[idx].last_login_at = new Date(nowMs).toISOString();
  if (!users[idx].session_version) users[idx].session_version = 1;
  if (!users[idx].code_promo || !String(users[idx].code_promo).trim()) {
    users[idx].code_promo = generateUniqueClientPromoCode(users[idx].name || users[idx].username, users);
  }
  if (check.needsRehash) {
    users[idx].password = await hashPassword(String(password));
  }
  DB.saveUsers(users);

  const remember = remember_me !== false;
  const ttl = remember ? SESSION_TTL_LONG_SECONDS : SESSION_TTL_SHORT_SECONDS;
  const secret = getSessionSecret();
  const token = await createSessionToken(
    { uid: found.id, act: null, sv: Number(users[idx].session_version || 1), rem: remember },
    secret,
    ttl
  );
  res.setHeader('Set-Cookie', buildSessionCookieHeader(token, isRequestHttps(req), ttl));

  DB.logAudit(users[idx], "CONNEXION", `Connexion sécurisée réussie (${users[idx].roleLabel || users[idx].role}${remember ? ' • 30j glissant' : ' • 12h'})`, "AUTH");

  res.json({
    success: true,
    user: sanitizeUser(users[idx], true),
    realUser: sanitizeUser(users[idx], true),
    isImpersonating: false,
    canSwitchProfile: isPlatformAdmin(users[idx]),
    must_change_password: Boolean(users[idx].must_change_password)
  });
});

// Changement de mot de passe personnel (normal ou obligatoire à la 1re connexion)
app.post('/api/auth/change-password', async (req, res) => {
  const realUser = getRealAuthUser(req);
  if (!realUser) {
    return res.status(401).json({ success: false, message: "Non authentifié." });
  }
  const { current_password, new_password } = req.body || {};
  const cleanNew = String(new_password || '').trim();
  const policy = validateStrongPassword(cleanNew);
  if (!policy.valid) {
    return res.status(400).json({ success: false, message: policy.message, policy });
  }

  const users = DB.getUsers();
  const idx = users.findIndex(u => u.id === realUser.id);
  if (idx === -1) return res.status(404).json({ success: false, message: "Utilisateur introuvable." });

  const curCheck = await verifyPassword(String(current_password || ''), users[idx].password);
  if (!curCheck.valid) {
    return res.status(400).json({ success: false, message: "Le mot de passe actuel est incorrect." });
  }
  const sameCheck = await verifyPassword(cleanNew, users[idx].password);
  if (sameCheck.valid) {
    return res.status(400).json({ success: false, message: "Le nouveau mot de passe doit être différent de l'ancien." });
  }

  users[idx].password = await hashPassword(cleanNew);
  users[idx].must_change_password = false;
  users[idx].password_changed_at = new Date().toISOString();
  users[idx].password_reset = null;
  users[idx].password_reset_requested_at = null;
  users[idx].failed_login_attempts = 0;
  users[idx].locked_until = null;
  users[idx].session_version = (Number(users[idx].session_version) || 1) + 1;
  DB.saveUsers(users);

  // Réémettre un cookie frais sur cet appareil (et déconnecter tous les autres appareils)
  const remember = req.authSession ? req.authSession.rememberMe !== false : true;
  const ttl = remember ? SESSION_TTL_LONG_SECONDS : SESSION_TTL_SHORT_SECONDS;
  const secret = getSessionSecret();
  const token = await createSessionToken(
    { uid: users[idx].id, act: null, sv: users[idx].session_version, rem: remember },
    secret,
    ttl
  );
  res.setHeader('Set-Cookie', buildSessionCookieHeader(token, isRequestHttps(req), ttl));

  DB.logAudit(users[idx], "CHANGEMENT_MOT_DE_PASSE", `Mot de passe personnel mis à jour (${users[idx].username}) — autres sessions révoquées`, "AUTH");
  res.json({
    success: true,
    user: sanitizeUser(users[idx], true),
    message: "Votre nouveau mot de passe fort est enregistré. Vos autres appareils ont été déconnectés par sécurité."
  });
});

// Demande publique de réinitialisation (« Mot de passe oublié » — Email auto + notification Admin/WhatsApp)
app.post('/api/auth/forgot-password', async (req, res) => {
  const rawIdent = String((req.body && req.body.identifier) || '').trim().toLowerCase();
  if (!rawIdent) {
    return res.status(400).json({ success: false, message: "Veuillez saisir votre identifiant ou votre adresse email." });
  }

  const users = DB.getUsers();
  const idx = users.findIndex(u => {
    if (!u || u.active === false) return false;
    const uName = String(u.username || '').trim().toLowerCase();
    const uEmail = String(u.email || '').trim().toLowerCase();
    if (uName === rawIdent || (uEmail && uEmail === rawIdent)) return true;
    if (u.id === 'usr_platform_admin' && (rawIdent === 'admin' || rawIdent === 'superadmin')) return true;
    return false;
  });

  let emailSent = false;
  let emailAvailable = EMAIL_CONFIGURED;
  let hasUserEmail = false;

  if (idx !== -1) {
    const target = users[idx];
    const nowISO = new Date().toISOString();
    users[idx].password_reset_requested_at = nowISO;
    hasUserEmail = Boolean(target.email && String(target.email).includes('@'));

    if (hasUserEmail && EMAIL_CONFIGURED) {
      const rawToken = generateResetToken();
      const tokenHash = await sha256Hex(rawToken);
      const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS).toISOString();
      users[idx].password_reset = {
        token_hash: tokenHash,
        expires_at: expiresAt,
        created_at: nowISO,
        created_by: 'self_email'
      };
      const comp = sanitizeCompany(DB.getCompany());
      const origin = getRequestPublicOrigin(req);
      const resetUrl = `${origin}/reset-password?token=${encodeURIComponent(rawToken)}`;
      const mail = buildPasswordResetEmailContent({
        compName: comp.name || 'GRUND MATERIALS',
        userName: target.name,
        username: target.username,
        resetUrl,
        expiresMinutes: 15
      });
      const mailRes = await dispatchTransactionalEmail({
        to: target.email,
        subject: mail.subject,
        html: mail.html,
        text: mail.text
      });
      emailSent = Boolean(mailRes && mailRes.sent);
      DB.logAudit(target, "DEMANDE_RESET_MDP", `Demande mot de passe oublié pour ${target.username} (email ${emailSent ? 'envoyé via ' + mailRes.provider : 'non envoyé : ' + (mailRes.reason || 'n/a')})`, "AUTH");
    } else {
      DB.logAudit(target, "DEMANDE_RESET_MDP", `Demande de réinitialisation enregistrée pour ${target.username} (en attente lien Admin / WhatsApp)`, "AUTH");
    }
    DB.saveUsers(users);
  }

  const comp = sanitizeCompany(DB.getCompany());
  const msg = emailSent
    ? "Un email sécurisé contenant votre lien de réinitialisation (valable 15 minutes) vient d'être envoyé depuis no-reply@grundmaterials.com. Vérifiez votre boîte de réception et vos spams."
    : "Votre demande a bien été transmise à l'administrateur. Contactez-le sur WhatsApp pour recevoir immédiatement votre lien sécurisé à usage unique (valable 15 minutes).";

  res.json({
    success: true,
    email_sent: emailSent,
    email_configured: emailAvailable,
    support_phone: comp.phone || '+237 697 69 61 63',
    message: msg
  });
});

// Vérifier un lien de réinitialisation à usage unique
app.post('/api/auth/reset-password/verify', async (req, res) => {
  const rawToken = String((req.body && req.body.token) || '').trim();
  if (!rawToken || rawToken.length < 16) {
    return res.status(400).json({ success: false, message: "Lien de réinitialisation invalide." });
  }
  const tokenHash = await sha256Hex(rawToken);
  const users = DB.getUsers();
  const found = users.find(u =>
    u &&
    u.active !== false &&
    u.password_reset &&
    u.password_reset.token_hash === tokenHash &&
    u.password_reset.expires_at &&
    new Date(u.password_reset.expires_at).getTime() > Date.now()
  );
  if (!found) {
    return res.status(400).json({ success: false, message: "Ce lien de réinitialisation est invalide ou a expiré (durée max : 15 minutes)." });
  }
  res.json({
    success: true,
    user: {
      name: found.name,
      username: found.username,
      roleLabel: found.roleLabel || buildRoleLabel(getUserRoles(found))
    },
    expires_at: found.password_reset.expires_at
  });
});

// Finaliser la réinitialisation du mot de passe via le lien unique
app.post('/api/auth/reset-password/complete', async (req, res) => {
  const rawToken = String((req.body && req.body.token) || '').trim();
  const newPass = String((req.body && req.body.new_password) || '').trim();
  if (!rawToken || rawToken.length < 16) {
    return res.status(400).json({ success: false, message: "Lien de réinitialisation invalide." });
  }
  const policy = validateStrongPassword(newPass);
  if (!policy.valid) {
    return res.status(400).json({ success: false, message: policy.message, policy });
  }

  const tokenHash = await sha256Hex(rawToken);
  const users = DB.getUsers();
  const idx = users.findIndex(u =>
    u &&
    u.active !== false &&
    u.password_reset &&
    u.password_reset.token_hash === tokenHash &&
    u.password_reset.expires_at &&
    new Date(u.password_reset.expires_at).getTime() > Date.now()
  );
  if (idx === -1) {
    return res.status(400).json({ success: false, message: "Ce lien de réinitialisation est invalide ou a expiré." });
  }

  users[idx].password = await hashPassword(newPass);
  users[idx].password_reset = null;
  users[idx].password_reset_requested_at = null;
  users[idx].must_change_password = false;
  users[idx].failed_login_attempts = 0;
  users[idx].locked_until = null;
  users[idx].password_changed_at = new Date().toISOString();
  users[idx].last_login_at = new Date().toISOString();
  users[idx].session_version = (Number(users[idx].session_version) || 1) + 1;
  DB.saveUsers(users);

  const secret = getSessionSecret();
  const token = await createSessionToken(
    { uid: users[idx].id, act: null, sv: users[idx].session_version, rem: true },
    secret,
    SESSION_TTL_LONG_SECONDS
  );
  res.setHeader('Set-Cookie', buildSessionCookieHeader(token, isRequestHttps(req), SESSION_TTL_LONG_SECONDS));

  DB.logAudit(users[idx], "REINITIALISATION_MDP_LIEN", `Mot de passe réinitialisé via lien unique (${users[idx].username})`, "AUTH");
  res.json({
    success: true,
    user: sanitizeUser(users[idx], true),
    realUser: sanitizeUser(users[idx], true),
    isImpersonating: false,
    canSwitchProfile: isPlatformAdmin(users[idx]),
    message: "Votre nouveau mot de passe sécurisé est actif. Vous êtes connecté !"
  });
});

app.post('/api/auth/logout', (req, res) => {
  const realUser = getRealAuthUser(req);
  if (realUser) {
    DB.logAudit(realUser, "DECONNEXION", `Déconnexion de ${realUser.name} (${realUser.username})`, "AUTH");
  }
  res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isRequestHttps(req)));
  res.json({ success: true, message: "Déconnexion effectuée." });
});

// Switch de profil (Impersonation) — EXCLUSIVEMENT RÉSERVÉ AU SUPER ADMIN AUTHENTIFIÉ
app.post('/api/auth/impersonate', async (req, res) => {
  const realUser = getRealAuthUser(req);
  if (!isPlatformAdmin(realUser)) {
    return res.status(403).json({
      success: false,
      message: "Seul l'Administrateur de Plateforme connecté peut basculer vers un autre profil."
    });
  }

  const targetUserId = req.body && req.body.target_user_id ? String(req.body.target_user_id).trim() : '';
  const secret = getSessionSecret();

  // Retour au profil Super Admin d'origine
  const sv = Number(realUser.session_version || 1);
  if (!targetUserId || targetUserId === realUser.id) {
    const token = await createSessionToken({ uid: realUser.id, act: null, sv, rem: true }, secret, SESSION_TTL_LONG_SECONDS);
    res.setHeader('Set-Cookie', buildSessionCookieHeader(token, isRequestHttps(req), SESSION_TTL_LONG_SECONDS));
    DB.logAudit(realUser, "FIN_SWITCH_PROFIL", `Retour au profil Super Admin (${realUser.name})`, "AUTH");
    return res.json({
      success: true,
      user: sanitizeUser(realUser, true),
      realUser: sanitizeUser(realUser, true),
      isImpersonating: false,
      canSwitchProfile: true,
      message: `Retour sur votre profil Administrateur (${realUser.name}).`
    });
  }

  const users = DB.getUsers();
  const target = users.find(u => u.id === targetUserId && u.active !== false);
  if (!target) {
    return res.status(404).json({ success: false, message: "Profil cible introuvable ou désactivé." });
  }

  const token = await createSessionToken({ uid: realUser.id, act: target.id, sv, rem: true }, secret, SESSION_TTL_LONG_SECONDS);
  res.setHeader('Set-Cookie', buildSessionCookieHeader(token, isRequestHttps(req), SESSION_TTL_LONG_SECONDS));
  DB.logAudit(realUser, "SWITCH_PROFIL_ADMIN", `Bascule temporaire vers le profil ${target.name} (${target.role})`, "AUTH");

  res.json({
    success: true,
    user: sanitizeUser(target, true),
    realUser: sanitizeUser(realUser, true),
    isImpersonating: true,
    canSwitchProfile: true,
    message: `Mode Aperçu actif : vous naviguez en tant que ${target.name} (${target.role}).`
  });
});

app.get('/api/users', (req, res) => {
  const realUser = getRealAuthUser(req);
  const activeUser = getAuthUser(req);
  const allUsers = ensureUsersHavePromoCodes();

  // Le Super Admin (même en mode aperçu) et les Partenaires voient la liste des comptes
  if (isPlatformAdmin(realUser) || isPartnerOrHigher(activeUser)) {
    const includePin = isPlatformAdmin(realUser);
    const users = allUsers.map(u => sanitizeUser(u, includePin));
    return res.json({ success: true, users });
  }

  // Le Directeur peut consulter les fiches profils de l'équipe (sans PIN)
  if (isDirectorOrHigher(activeUser)) {
    const users = allUsers.map(u => sanitizeUser(u, false));
    return res.json({ success: true, users });
  }

  // Les autres rôles reçoivent leur propre profil complet + les infos publiques non-sensibles des collègues (nom, acronyme, code promo)
  const selfUser = activeUser ? (allUsers.find(u => u.id === activeUser.id) || activeUser) : null;
  res.json({ success: true, users: selfUser ? [sanitizeUser(selfUser, true)] : [] });
});

app.post('/api/users', async (req, res) => {
  const authUser = getAuthUser(req);
  if (!isPartnerOrHigher(authUser)) {
    return res.status(403).json({
      success: false,
      message: "Action réservée à l'Administrateur de Plateforme ou aux Partenaires."
    });
  }

  const { name, username, email, acronym, password, role, roles, roleLabel, phone, pin, partner_id, must_change_password } = req.body || {};
  const cleanRoles = normalizeUserRoles(roles, role);
  if (!name || !username || cleanRoles.length === 0) {
    return res.status(400).json({ success: false, message: "Le nom, l'identifiant et au moins un rôle valide sont obligatoires." });
  }

  const emailCheck = normalizeOptionalEmail(email);
  if (!emailCheck.valid) {
    return res.status(400).json({ success: false, message: emailCheck.message });
  }

  const cleanPassword = password ? String(password).trim() : '';
  const policy = validateStrongPassword(cleanPassword);
  if (!policy.valid) {
    return res.status(400).json({
      success: false,
      message: policy.message,
      policy
    });
  }

  const primaryRole = getPrimaryRole(cleanRoles);

  // RÈGLE STRICTE DE GOUVERNANCE :
  // - Seul l'Administrateur de Plateforme (super_admin) peut attribuer super_admin ou partenaire
  // - Les Partenaires peuvent créer le Directeur, les Employés et les Commerciaux
  if (!isPlatformAdmin(authUser)) {
    const allowedForPartner = ['directeur', 'employe', 'commercial'];
    if (cleanRoles.some(r => !allowedForPartner.includes(r))) {
      return res.status(403).json({
        success: false,
        message: "Seul l'Administrateur de Plateforme peut attribuer le rôle Actionnaire / Partenaire ou Administrateur. En tant que Partenaire, vous pouvez ajouter le Directeur, les Employés et les Commerciaux."
      });
    }
  }

  const users = DB.getUsers();
  if (users.find(u => u.username && u.username.toLowerCase() === username.trim().toLowerCase())) {
    return res.status(400).json({ success: false, message: "Ce nom d'utilisateur existe déjà." });
  }

  let cleanAcronym = normalizeUserAcronym(acronym);
  if (cleanAcronym) {
    const dupAcr = users.find(u => normalizeUserAcronym(u.acronym || computeUserAcronym(u.name)) === cleanAcronym);
    if (dupAcr) {
      return res.status(400).json({ success: false, message: `L'acronyme / code "${cleanAcronym}" est déjà attribué à ${dupAcr.name}.` });
    }
  } else {
    cleanAcronym = computeUserAcronym(name.trim(), users, null);
  }

  const hashedPassword = await hashPassword(cleanPassword);
  const newUserPromoCode = generateUniqueClientPromoCode(name.trim());
  const newUser = {
    id: "usr_" + Date.now(),
    name: name.trim(),
    username: username.trim().toLowerCase(),
    email: emailCheck.value,
    acronym: cleanAcronym,
    code_promo: newUserPromoCode,
    password: hashedPassword,
    role: primaryRole,
    roles: cleanRoles,
    roleLabel: (roleLabel && roleLabel.trim()) ? roleLabel.trim() : buildRoleLabel(cleanRoles),
    phone: phone ? phone.trim() : "",
    pin: (pin && String(pin).trim()) ? String(pin).trim() : String(Math.floor(1000 + Math.random() * 8999)),
    partner_id: (isPlatformAdmin(authUser) && partner_id) ? String(partner_id).trim() : null,
    active: true,
    session_version: 1,
    must_change_password: must_change_password !== false,
    created_at: new Date().toISOString()
  };

  users.push(newUser);
  DB.saveUsers(users);

  // Si lié à une fiche actionnaire existante, enregistrer le lien bidirectionnel
  if (newUser.partner_id) {
    const company = DB.getCompany();
    if (Array.isArray(company.partners)) {
      const pIdx = company.partners.findIndex(p => p.id === newUser.partner_id);
      if (pIdx !== -1) {
        company.partners[pIdx].user_id = newUser.id;
        DB.saveCompany(company);
      }
    }
  }

  DB.logAudit(authUser, "CREATION_UTILISATEUR", `Création du compte ${newUser.name} (${newUser.username}) avec le rôle ${newUser.role}`, "ADMIN");

  res.json({
    success: true,
    user: sanitizeUser(newUser, isPlatformAdmin(authUser)),
    message: `Compte "${newUser.name}" (${newUser.roleLabel}) créé avec succès.`
  });
});

app.put('/api/users/:id/password', async (req, res) => {
  const authUser = getAuthUser(req);
  if (!isPartnerOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Action réservée à l'Administrateur de Plateforme ou aux Partenaires." });
  }
  const newPass = req.body && req.body.new_password ? String(req.body.new_password).trim() : '';
  const policy = validateStrongPassword(newPass);
  if (!policy.valid) {
    return res.status(400).json({ success: false, message: policy.message, policy });
  }

  const users = DB.getUsers();
  const idx = users.findIndex(u => u.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: "Utilisateur introuvable." });

  const target = users[idx];
  if (!isPlatformAdmin(authUser) && !['directeur', 'employe', 'commercial'].includes(target.role)) {
    return res.status(403).json({
      success: false,
      message: "Seul l'Administrateur de Plateforme peut réinitialiser le mot de passe d'un Partenaire ou Administrateur."
    });
  }

  users[idx].password = await hashPassword(newPass);
  users[idx].must_change_password = req.body.must_change_password !== false;
  users[idx].password_reset = null;
  users[idx].password_reset_requested_at = null;
  users[idx].failed_login_attempts = 0;
  users[idx].locked_until = null;
  users[idx].session_version = (Number(users[idx].session_version) || 1) + 1;
  DB.saveUsers(users);
  DB.logAudit(authUser, "REINITIALISATION_MOT_DE_PASSE", `Réinitialisation du mot de passe de ${target.name} (${target.username}) — sessions révoquées`, "ADMIN");
  res.json({ success: true, message: `Mot de passe de ${target.name} mis à jour (ses anciennes sessions ont été déconnectées).` });
});

// Générer un lien de réinitialisation sécurisé (15 min, usage unique) + envoi Email auto & prêt WhatsApp
app.post('/api/users/:id/reset-link', async (req, res) => {
  const authUser = getAuthUser(req);
  if (!isPartnerOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Action réservée à l'Administrateur de Plateforme ou aux Partenaires." });
  }
  const users = DB.getUsers();
  const idx = users.findIndex(u => u.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: "Utilisateur introuvable." });

  const target = users[idx];
  if (!isPlatformAdmin(authUser) && !['directeur', 'employe', 'commercial'].includes(target.role)) {
    return res.status(403).json({
      success: false,
      message: "Seul l'Administrateur de Plateforme peut réinitialiser ce compte."
    });
  }

  const rawToken = generateResetToken();
  const tokenHash = await sha256Hex(rawToken);
  const nowISO = new Date().toISOString();
  const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS).toISOString();

  users[idx].password_reset = {
    token_hash: tokenHash,
    expires_at: expiresAt,
    created_at: nowISO,
    created_by: authUser.id
  };
  users[idx].failed_login_attempts = 0;
  users[idx].locked_until = null;
  DB.saveUsers(users);

  const comp = sanitizeCompany(DB.getCompany());
  const compName = comp.name || 'GRUND MATERIALS';
  const origin = getRequestPublicOrigin(req);
  const resetUrl = `${origin}/reset-password?token=${encodeURIComponent(rawToken)}`;

  let emailSent = false;
  let emailReason = '';
  const shouldSendEmail = req.body && req.body.send_email !== false;
  if (shouldSendEmail && target.email && String(target.email).includes('@')) {
    const mail = buildPasswordResetEmailContent({
      compName,
      userName: target.name,
      username: target.username,
      resetUrl,
      expiresMinutes: 15
    });
    const mailRes = await dispatchTransactionalEmail({
      to: target.email,
      subject: mail.subject,
      html: mail.html,
      text: mail.text
    });
    emailSent = Boolean(mailRes && mailRes.sent);
    emailReason = mailRes ? (mailRes.reason || '') : '';
  }

  const whatsappText = [
    `Bonjour ${target.name},`,
    `Voici votre lien sécurisé pour définir un nouveau mot de passe sur *${compName}* (identifiant : \`${target.username}\`) :`,
    resetUrl,
    `⚠️ Ce lien est à usage unique et expire dans 15 minutes.`
  ].join('\n\n');

  DB.logAudit(authUser, "GENERATION_LIEN_RESET", `Lien reset 15 min généré pour ${target.name} (${target.username})${emailSent ? ' + email envoyé' : ''}`, "ADMIN");
  res.json({
    success: true,
    reset_url: resetUrl,
    expires_at: expiresAt,
    expires_in_minutes: 15,
    email_sent: emailSent,
    email_configured: EMAIL_CONFIGURED,
    email_reason: emailReason,
    user_name: target.name,
    user_username: target.username,
    user_email: target.email || '',
    user_phone: target.phone || '',
    whatsapp_text: whatsappText
  });
});

// Révoquer instantanément toutes les sessions d'un utilisateur (et déverrouiller si besoin)
app.post('/api/users/:id/revoke-sessions', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isPartnerOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Action réservée à l'Administrateur de Plateforme ou aux Partenaires." });
  }
  const users = DB.getUsers();
  const idx = users.findIndex(u => u.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: "Utilisateur introuvable." });

  const target = users[idx];
  if (!isPlatformAdmin(authUser) && !['directeur', 'employe', 'commercial'].includes(target.role)) {
    return res.status(403).json({ success: false, message: "Droits insuffisants pour révoquer les sessions de ce compte." });
  }

  users[idx].session_version = (Number(users[idx].session_version) || 1) + 1;
  users[idx].failed_login_attempts = 0;
  users[idx].locked_until = null;
  DB.saveUsers(users);
  DB.logAudit(authUser, "REVOCATION_SESSIONS", `Toutes les sessions de ${target.name} (${target.username}) ont été révoquées`, "ADMIN");
  res.json({
    success: true,
    user: sanitizeUser(users[idx], isPlatformAdmin(authUser)),
    message: `Toutes les sessions actives de ${target.name} ont été déconnectées immédiatement.`
  });
});

// Forcer le changement de mot de passe à la prochaine connexion
app.post('/api/users/:id/force-password-change', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isPartnerOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Action réservée à l'Administrateur de Plateforme ou aux Partenaires." });
  }
  const users = DB.getUsers();
  const idx = users.findIndex(u => u.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: "Utilisateur introuvable." });
  const target = users[idx];
  if (!isPlatformAdmin(authUser) && !['directeur', 'employe', 'commercial'].includes(target.role)) {
    return res.status(403).json({ success: false, message: "Droits insuffisants pour modifier ce compte." });
  }
  users[idx].must_change_password = req.body && req.body.required !== undefined ? Boolean(req.body.required) : true;
  DB.saveUsers(users);
  DB.logAudit(authUser, "FORCER_CHANGEMENT_MDP", `Changement de mot de passe ${users[idx].must_change_password ? 'imposé' : 'levé'} pour ${target.name}`, "ADMIN");
  res.json({
    success: true,
    user: sanitizeUser(users[idx], isPlatformAdmin(authUser)),
    message: users[idx].must_change_password
      ? `${target.name} devra choisir un nouveau mot de passe fort à sa prochaine connexion.`
      : `Obligation de changement levée pour ${target.name}.`
  });
});

app.put('/api/users/:id/status', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isPartnerOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Action réservée à l'Administrateur de Plateforme ou aux Partenaires." });
  }
  const users = DB.getUsers();
  const idx = users.findIndex(u => u.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: "Utilisateur introuvable." });

  const target = users[idx];
  if (target.id === authUser.id) {
    return res.status(400).json({ success: false, message: "Vous ne pouvez pas désactiver votre propre compte." });
  }
  if (!isPlatformAdmin(authUser) && !['directeur', 'employe', 'commercial'].includes(target.role)) {
    return res.status(403).json({
      success: false,
      message: "Seul l'Administrateur de Plateforme peut modifier le statut d'un Actionnaire / Partenaire ou d'un Administrateur."
    });
  }

  users[idx].active = Boolean(req.body.active);
  if (!users[idx].active) {
    users[idx].session_version = (Number(users[idx].session_version) || 1) + 1;
  } else {
    users[idx].failed_login_attempts = 0;
    users[idx].locked_until = null;
  }
  DB.saveUsers(users);
  DB.logAudit(authUser, "STATUT_UTILISATEUR", `${users[idx].active ? 'Activation' : 'Désactivation (+ révocation sessions)'} du compte ${target.name} (${target.role})`, "ADMIN");
  res.json({ success: true, user: sanitizeUser(users[idx], isPlatformAdmin(authUser)), message: `Compte ${target.name} ${users[idx].active ? 'activé' : 'désactivé'}.` });
});

app.put('/api/users/profile', async (req, res) => {
  const authUser = getAuthUser(req);
  if (!authUser) {
    return res.status(401).json({ success: false, message: "Non authentifié" });
  }

  const { name, email, phone, pin, current_password, new_password } = req.body || {};
  const users = DB.getUsers();
  const idx = users.findIndex(u => u.id === authUser.id);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: "Utilisateur non trouvé" });
  }

  if (email !== undefined) {
    const emailCheck = normalizeOptionalEmail(email);
    if (!emailCheck.valid) {
      return res.status(400).json({ success: false, message: emailCheck.message });
    }
    users[idx].email = emailCheck.value;
  }

  // Changement de mot de passe personnel optionnel (politique forte + révocation autres appareils)
  if (new_password && String(new_password).trim()) {
    const cleanNew = String(new_password).trim();
    const policy = validateStrongPassword(cleanNew);
    if (!policy.valid) {
      return res.status(400).json({ success: false, message: policy.message, policy });
    }
    const checkCur = await verifyPassword(String(current_password || ''), users[idx].password);
    if (!checkCur.valid) {
      return res.status(400).json({ success: false, message: "Le mot de passe actuel saisi est incorrect." });
    }
    users[idx].password = await hashPassword(cleanNew);
    users[idx].must_change_password = false;
    users[idx].password_changed_at = new Date().toISOString();
    users[idx].session_version = (Number(users[idx].session_version) || 1) + 1;
    const remember = req.authSession ? req.authSession.rememberMe !== false : true;
    const ttl = remember ? SESSION_TTL_LONG_SECONDS : SESSION_TTL_SHORT_SECONDS;
    const secret = getSessionSecret();
    const freshToken = await createSessionToken(
      { uid: users[idx].id, act: null, sv: users[idx].session_version, rem: remember },
      secret,
      ttl
    );
    res.setHeader('Set-Cookie', buildSessionCookieHeader(freshToken, isRequestHttps(req), ttl));
  }

  if (name && name.trim()) users[idx].name = name.trim();
  if (phone !== undefined) users[idx].phone = phone.trim();
  if (pin && String(pin).trim()) users[idx].pin = String(pin).trim();
  users[idx].updated_at = new Date().toISOString();

  DB.saveUsers(users);

  // Synchroniser avec la fiche commercial si le profil est lié à un commercial
  if (users[idx].role === 'commercial' && users[idx].commercial_id) {
    const comms = DB.getCommerciaux();
    const cIdx = comms.findIndex(c => c.id === users[idx].commercial_id);
    if (cIdx !== -1) {
      if (name && name.trim()) comms[cIdx].name = name.trim();
      if (phone !== undefined) comms[cIdx].phone = phone.trim();
      DB.saveCommerciaux(comms);
    }
  }

  DB.logAudit(authUser, "MODIFICATION_PROFIL", `Mise à jour du profil personnel ${users[idx].name}`, "USER");

  res.json({ success: true, user: sanitizeUser(users[idx], true), message: "Profil mis à jour avec succès" });
});

// UPDATE utilisateur (CRUD complet — Super Admin tous rôles, Partenaire : Directeur/Employé/Commercial)
app.put('/api/users/:id', async (req, res) => {
  const authUser = getAuthUser(req);
  if (!isPartnerOrHigher(authUser)) {
    return res.status(403).json({
      success: false,
      message: "Action réservée à l'Administrateur de Plateforme ou aux Partenaires."
    });
  }

  const users = DB.getUsers();
  const idx = users.findIndex(u => u.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: "Utilisateur introuvable." });
  }

  const target = users[idx];
  const targetRoles = getUserRoles(target);
  const isSuperAdmin = isPlatformAdmin(authUser);

  if (!isSuperAdmin && targetRoles.some(r => !['directeur', 'employe', 'commercial'].includes(r))) {
    return res.status(403).json({
      success: false,
      message: "Seul l'Administrateur de Plateforme peut modifier un compte Partenaire ou Administrateur."
    });
  }

  const { name, username, email, acronym, password, role, roles, roleLabel, phone, pin, partner_id } = req.body || {};

  if (name !== undefined && !String(name).trim()) {
    return res.status(400).json({ success: false, message: "Le nom complet ne peut pas être vide." });
  }

  if (acronym !== undefined) {
    const cleanAcr = normalizeUserAcronym(acronym);
    if (cleanAcr) {
      const dupAcr = users.find((u, i) => i !== idx && normalizeUserAcronym(u.acronym || computeUserAcronym(u.name)) === cleanAcr);
      if (dupAcr) {
        return res.status(400).json({ success: false, message: `L'acronyme / code "${cleanAcr}" est déjà attribué à ${dupAcr.name}.` });
      }
      users[idx].acronym = cleanAcr;
    } else {
      users[idx].acronym = computeUserAcronym(name !== undefined ? String(name).trim() : users[idx].name, users, users[idx].id);
    }
  }

  if (email !== undefined) {
    const emailCheck = normalizeOptionalEmail(email);
    if (!emailCheck.valid) {
      return res.status(400).json({ success: false, message: emailCheck.message });
    }
    users[idx].email = emailCheck.value;
  }

  if (username !== undefined) {
    const cleanUsername = String(username).trim().toLowerCase();
    if (!cleanUsername) {
      return res.status(400).json({ success: false, message: "L'identifiant de connexion est obligatoire." });
    }
    const duplicate = users.find((u, i) => i !== idx && u.username && u.username.toLowerCase() === cleanUsername);
    if (duplicate) {
      return res.status(400).json({ success: false, message: `L'identifiant "${cleanUsername}" est déjà utilisé.` });
    }
    users[idx].username = cleanUsername;
  }

  if (roles !== undefined || role !== undefined) {
    const cleanRoles = normalizeUserRoles(roles, role);
    if (cleanRoles.length === 0) {
      return res.status(400).json({ success: false, message: "Veuillez sélectionner au moins un rôle valide (sinon désactivez le compte)." });
    }
    if (!isSuperAdmin && cleanRoles.some(r => !['directeur', 'employe', 'commercial'].includes(r))) {
      return res.status(403).json({
        success: false,
        message: "Seul l'Administrateur de Plateforme peut attribuer le rôle Partenaire ou Administrateur."
      });
    }
    // Empêcher de retirer le rôle super_admin au dernier Super Admin actif
    if (targetRoles.includes('super_admin') && !cleanRoles.includes('super_admin')) {
      const otherActiveAdmins = users.filter((u, i) => i !== idx && userHasRole(u, 'super_admin') && u.active !== false);
      if (otherActiveAdmins.length === 0) {
        return res.status(400).json({
          success: false,
          message: "Impossible de retirer le rôle Administrateur au dernier Super Admin actif."
        });
      }
    }
    users[idx].roles = cleanRoles;
    users[idx].role = getPrimaryRole(cleanRoles);
    users[idx].roleLabel = (roleLabel && String(roleLabel).trim())
      ? String(roleLabel).trim()
      : buildRoleLabel(cleanRoles);
  } else if (roleLabel && String(roleLabel).trim()) {
    users[idx].roleLabel = String(roleLabel).trim();
  }

  if (name !== undefined) users[idx].name = String(name).trim();
  if (phone !== undefined) users[idx].phone = String(phone).trim();
  if (pin !== undefined && String(pin).trim()) users[idx].pin = String(pin).trim();
  users[idx].updated_at = new Date().toISOString();

  if (password && String(password).trim()) {
    const cleanPass = String(password).trim();
    const policy = validateStrongPassword(cleanPass);
    if (!policy.valid) {
      return res.status(400).json({ success: false, message: policy.message, policy });
    }
    users[idx].password = await hashPassword(cleanPass);
    users[idx].session_version = (Number(users[idx].session_version) || 1) + 1;
    users[idx].failed_login_attempts = 0;
    users[idx].locked_until = null;
    if (req.body.must_change_password !== undefined) {
      users[idx].must_change_password = Boolean(req.body.must_change_password);
    }
  }

  // Mise à jour du lien optionnel actionnaire (Super Admin uniquement)
  if (isSuperAdmin && partner_id !== undefined) {
    const newPartnerId = partner_id ? String(partner_id).trim() : null;
    users[idx].partner_id = newPartnerId;
    const company = DB.getCompany();
    if (Array.isArray(company.partners)) {
      company.partners.forEach(p => {
        if (p.user_id === users[idx].id && p.id !== newPartnerId) {
          p.user_id = null;
        }
        if (newPartnerId && p.id === newPartnerId) {
          p.user_id = users[idx].id;
        }
      });
      DB.saveCompany(company);
    }
  }

  DB.saveUsers(users);

  // Synchroniser avec la fiche commercial si applicable
  if (users[idx].role === 'commercial' && users[idx].commercial_id) {
    const comms = DB.getCommerciaux();
    const cIdx = comms.findIndex(c => c.id === users[idx].commercial_id);
    if (cIdx !== -1) {
      comms[cIdx].name = users[idx].name;
      comms[cIdx].phone = users[idx].phone || '';
      DB.saveCommerciaux(comms);
    }
  }

  DB.logAudit(authUser, "MODIFICATION_UTILISATEUR", `Modification du compte ${users[idx].name} (${users[idx].username} — ${users[idx].role})`, "ADMIN");
  res.json({
    success: true,
    user: sanitizeUser(users[idx], isSuperAdmin),
    message: `Compte "${users[idx].name}" mis à jour avec succès.`
  });
});

// DELETE utilisateur (CRUD complet — avec garde-fous sécurité)
app.delete('/api/users/:id', (req, res) => {
  const authUser = getAuthUser(req);
  const realUser = getRealAuthUser(req);
  if (!isPartnerOrHigher(authUser)) {
    return res.status(403).json({
      success: false,
      message: "Action réservée à l'Administrateur de Plateforme ou aux Partenaires."
    });
  }

  const users = DB.getUsers();
  const idx = users.findIndex(u => u.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: "Utilisateur introuvable." });
  }

  const target = users[idx];
  if (target.id === authUser.id || (realUser && target.id === realUser.id)) {
    return res.status(400).json({ success: false, message: "Vous ne pouvez pas supprimer votre propre compte." });
  }

  if (!isPlatformAdmin(authUser) && getUserRoles(target).some(r => !['directeur', 'employe', 'commercial'].includes(r))) {
    return res.status(403).json({
      success: false,
      message: "Seul l'Administrateur de Plateforme peut supprimer un compte Partenaire ou Administrateur."
    });
  }

  if (userHasRole(target, 'super_admin')) {
    const otherActiveAdmins = users.filter((u, i) => i !== idx && userHasRole(u, 'super_admin') && u.active !== false);
    if (otherActiveAdmins.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Impossible de supprimer le dernier Administrateur de Plateforme actif."
      });
    }
  }

  // Détacher proprement de toute fiche actionnaire liée et tout profil commercial lié (zéro orphelin)
  const company = DB.getCompany();
  if (Array.isArray(company.partners)) {
    let changed = false;
    company.partners.forEach(p => {
      if (p.user_id === target.id) {
        p.user_id = null;
        changed = true;
      }
    });
    if (changed) DB.saveCompany(company);
  }
  const commsForUser = DB.getCommerciaux();
  let commsChanged = false;
  commsForUser.forEach(cm => {
    if (cm.user_id === target.id) {
      cm.user_id = null;
      commsChanged = true;
    }
  });
  if (commsChanged) DB.saveCommerciaux(commsForUser);

  users.splice(idx, 1);
  DB.saveUsers(users);
  DB.logAudit(authUser, "SUPPRESSION_UTILISATEUR", `Suppression définitive du compte ${target.name} (${target.username} — ${target.role})`, "ADMIN");

  res.json({
    success: true,
    message: `Compte "${target.name}" (${target.username}) supprimé définitivement.`
  });
});

// ==========================================
// 2. COMPANY & SETTINGS
// ==========================================
app.get('/api/company', (req, res) => {
  res.json({ success: true, company: sanitizeCompany(DB.getCompany()) });
});

app.get('/api/permissions', (req, res) => {
  res.json({
    success: true,
    permissions: getEffectiveRolePermissionsMatrix(),
    defaults: DEFAULT_ROLE_PERMISSIONS
  });
});

app.put('/api/permissions', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isPlatformAdmin(authUser)) {
    return res.status(403).json({
      success: false,
      message: "Seul l'Administrateur de Plateforme (Super Admin) peut modifier la matrice des droits d'accès."
    });
  }

  const incoming = (req.body && req.body.permissions && typeof req.body.permissions === 'object') ? req.body.permissions : null;
  if (!incoming) {
    return res.status(400).json({ success: false, message: "Matrice de permissions invalide." });
  }

  const nextMatrix = {};
  Object.keys(DEFAULT_ROLE_PERMISSIONS).forEach(role => {
    nextMatrix[role] = { ...DEFAULT_ROLE_PERMISSIONS[role] };
    if (incoming[role] && typeof incoming[role] === 'object') {
      Object.keys(DEFAULT_ROLE_PERMISSIONS[role]).forEach(permKey => {
        if (typeof incoming[role][permKey] === 'boolean') {
          nextMatrix[role][permKey] = incoming[role][permKey];
        }
      });
    }
  });

  const current = DB.getCompany() || {};
  const updated = { ...current, role_permissions: nextMatrix };
  DB.saveCompany(updated);
  DB.logAudit(authUser, "MODIFICATION_DROITS_ACCES", "Mise à jour de la matrice configurable des droits d'accès par rôle", "ADMIN");

  res.json({
    success: true,
    permissions: nextMatrix,
    message: "Matrice des droits d'accès par rôle enregistrée et appliquée."
  });
});

app.put('/api/company', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'settings.company')) {
    return res.status(403).json({ success: false, message: "Vous n'avez pas l'autorisation de modifier les paramètres société." });
  }

  const current = DB.getCompany() || {};
  const prevSite = String(current.physical_site || '').trim() || DEFAULT_PHYSICAL_SITE;
  const { _session_secret: _ignore, ...incoming } = req.body || {};
  const updated = { ...current, ...incoming };
  if (current && current._session_secret) {
    updated._session_secret = current._session_secret;
  }

  const nextSite = String(updated.physical_site || '').trim() || DEFAULT_PHYSICAL_SITE;
  updated.physical_site = nextSite;
  updated.depot_principal = nextSite;

  // Synchroniser automatiquement le 1er lieu de stockage avec le site physique configuré
  const currentRefs = getEffectiveReferentiels(updated);
  if (incoming.physical_site !== undefined) {
    const locs = Array.isArray(currentRefs.storage_locations) ? [...currentRefs.storage_locations] : [];
    const idxPrev = locs.findIndex(l => l.value === prevSite || l.label === prevSite);
    if (idxPrev >= 0) {
      locs[idxPrev] = { value: nextSite, label: nextSite };
    } else if (!locs.some(l => l.value === nextSite || l.label === nextSite)) {
      locs.unshift({ value: nextSite, label: nextSite });
    }
    updated.referentiels = { ...currentRefs, storage_locations: locs };
    syncDepotsFromReferentiels(locs);
  } else if (incoming.referentiels && Array.isArray(incoming.referentiels.storage_locations)) {
    syncDepotsFromReferentiels(currentRefs.storage_locations);
  }

  DB.saveCompany(updated);
  DB.logAudit(authUser, "PARAMETRAGE_SOCIETE", `Mise à jour des coordonnées société (Site physique: ${nextSite})`, "CONFIG");

  res.json({ success: true, company: sanitizeCompany(updated) });
});

app.get('/api/referentiels', (req, res) => {
  const comp = DB.getCompany() || {};
  res.json({
    success: true,
    physical_site: getDefaultStorageLocation(comp),
    referentiels: getEffectiveReferentiels(comp),
    defaults: DEFAULT_REFERENTIELS
  });
});

app.put('/api/referentiels', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'settings.company')) {
    return res.status(403).json({ success: false, message: "Vous n'avez pas l'autorisation de modifier les listes et référentiels." });
  }

  const incoming = (req.body && req.body.referentiels && typeof req.body.referentiels === 'object') ? req.body.referentiels : null;
  if (!incoming) {
    return res.status(400).json({ success: false, message: "Format des listes/référentiels invalide." });
  }

  const current = DB.getCompany() || {};
  const existingRefs = getEffectiveReferentiels(current);
  const nextRefs = { ...existingRefs };

  Object.keys(DEFAULT_REFERENTIELS).forEach(key => {
    if (Array.isArray(incoming[key])) {
      const cleaned = incoming[key].map(normalizeReferentielItem).filter(Boolean);
      // Déduplication par value (insensible à la casse)
      const seen = new Set();
      const deduped = [];
      cleaned.forEach(item => {
        const k = item.value.toLowerCase();
        if (!seen.has(k)) {
          seen.add(k);
          deduped.push(item);
        }
      });
      if (deduped.length > 0) {
        nextRefs[key] = deduped;
      }
    }
  });

  const updated = { ...current, referentiels: nextRefs };
  if (nextRefs.storage_locations && nextRefs.storage_locations.length > 0) {
    const primaryLoc = nextRefs.storage_locations[0].label || nextRefs.storage_locations[0].value;
    updated.physical_site = primaryLoc;
    updated.depot_principal = primaryLoc;
    syncDepotsFromReferentiels(nextRefs.storage_locations);
  }

  DB.saveCompany(updated);
  DB.logAudit(authUser, "MODIFICATION_REFERENTIELS", "Mise à jour des listes déroulantes et lieux de stockage configurables", "CONFIG");

  res.json({
    success: true,
    referentiels: nextRefs,
    company: sanitizeCompany(updated),
    message: "Listes déroulantes et référentiels enregistrés et appliqués dans toute l'application."
  });
});

app.get('/api/whatsapp/config', (req, res) => {
  const comp = DB.getCompany() || {};
  res.json({
    success: true,
    whatsapp_config: getEffectiveWhatsappConfig(comp),
    defaults: DEFAULT_WHATSAPP_CONFIG
  });
});

app.put('/api/whatsapp/config', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'settings.company') && !isDirectorOrHigher(authUser)) {
    return res.status(403).json({
      success: false,
      message: "Vous n'avez pas l'autorisation de modifier les messages par défaut WhatsApp."
    });
  }

  const incoming = (req.body && req.body.whatsapp_config && typeof req.body.whatsapp_config === 'object')
    ? req.body.whatsapp_config
    : (req.body && typeof req.body === 'object' ? req.body : null);
  if (!incoming) {
    return res.status(400).json({ success: false, message: "Configuration WhatsApp invalide." });
  }

  const current = DB.getCompany() || {};
  const normalized = getEffectiveWhatsappConfig({ whatsapp_config: incoming });
  const updated = { ...current, whatsapp_config: normalized };
  DB.saveCompany(updated);
  DB.logAudit(
    authUser,
    "MODIFICATION_MODELES_WHATSAPP",
    `Mise à jour des messages par défaut et ${normalized.templates.length} modèle(s) WhatsApp`,
    "CONFIG"
  );

  res.json({
    success: true,
    whatsapp_config: normalized,
    company: sanitizeCompany(updated),
    message: "Messages par défaut et modèles WhatsApp enregistrés avec succès."
  });
});

// ==========================================
// 3. CATEGORIES & PRODUCTS
// ==========================================
app.get('/api/categories', (req, res) => {
  const categories = DB.getCategories();
  const products = DB.getProducts();
  const enhanced = categories.map(c => {
    const count = products.filter(p => p.category_id === c.id).length;
    return { ...c, product_count: count };
  });
  res.json({ success: true, categories: enhanced });
});

app.post('/api/categories', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'categories.manage')) {
    return res.status(403).json({ success: false, message: "Vous n'avez pas l'autorisation de gérer les catégories." });
  }

  const { name, type = 'carreau', description = '' } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, message: "Le nom de la catégorie est obligatoire" });
  }

  const categories = DB.getCategories();
  const slug = name.trim().toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const id = `cat_${slug || Date.now()}`;

  if (categories.find(c => c.id === id || c.name.toLowerCase() === name.trim().toLowerCase())) {
    return res.status(400).json({ success: false, message: "Une catégorie avec ce nom existe déjà" });
  }

  const newCat = {
    id,
    name: name.trim(),
    type: ['carreau', 'tole', 'accessoire', 'autre'].includes(type) ? type : 'carreau',
    description: description ? description.trim() : ""
  };

  categories.push(newCat);
  DB.saveCategories(categories);
  DB.logAudit(authUser, "CREATION_CATEGORIE", `Création de la catégorie de matériaux : ${newCat.name} (${newCat.type})`, "PARAMETRES");

  res.json({ success: true, category: newCat });
});

app.put('/api/categories/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'categories.manage')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à modifier les catégories." });
  }

  const categories = DB.getCategories();
  const cat = categories.find(c => c.id === req.params.id);
  if (!cat) return res.status(404).json({ success: false, message: "Catégorie introuvable" });

  const { name, type, description } = req.body;
  if (name && name.trim()) cat.name = name.trim();
  if (type) cat.type = type;
  if (description !== undefined) cat.description = description.trim();

  DB.saveCategories(categories);
  DB.logAudit(authUser, "MODIFICATION_CATEGORIE", `Mise à jour de la catégorie : ${cat.name}`, "PARAMETRES");

  res.json({ success: true, category: cat });
});

app.delete('/api/categories/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'categories.manage')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à supprimer une catégorie." });
  }

  const categories = DB.getCategories();
  const catIndex = categories.findIndex(c => c.id === req.params.id);
  if (catIndex === -1) return res.status(404).json({ success: false, message: "Catégorie introuvable" });

  const products = DB.getProducts();
  const linkedProducts = products.filter(p => p.category_id === req.params.id);
  if (linkedProducts.length > 0) {
    return res.status(400).json({
      success: false,
      message: `Impossible de supprimer cette catégorie car ${linkedProducts.length} article(s) y sont rattachés. Veuillez d'abord réassigner ou supprimer ces articles.`
    });
  }

  const deleted = categories.splice(catIndex, 1)[0];
  DB.saveCategories(categories);
  DB.logAudit(authUser, "SUPPRESSION_CATEGORIE", `Suppression de la catégorie : ${deleted.name}`, "PARAMETRES");

  res.json({ success: true, message: `Catégorie ${deleted.name} supprimée avec succès` });
});

function normalizeProductSupplierIds(rawIds, legacySingleId = '') {
  const out = [];
  const pushClean = (val) => {
    const clean = String(val || '').trim();
    if (clean && !out.includes(clean)) out.push(clean);
  };
  if (Array.isArray(rawIds)) {
    rawIds.forEach(pushClean);
  } else if (typeof rawIds === 'string' && rawIds.trim()) {
    rawIds.split(',').forEach(pushClean);
  }
  pushClean(legacySingleId);
  return out;
}

function hydrateProductSuppliers(prod) {
  if (!prod || typeof prod !== 'object') return prod;
  const ids = normalizeProductSupplierIds(prod.supplier_ids, prod.fournisseur_id);
  return {
    ...prod,
    supplier_ids: ids,
    fournisseur_id: ids[0] || ''
  };
}

function syncSupplierProductsLinks(supplierId, productIds) {
  const cleanSupId = String(supplierId || '').trim();
  if (!cleanSupId || !Array.isArray(productIds)) return 0;
  const targetSet = new Set(productIds.map(id => String(id || '').trim()).filter(Boolean));
  const products = DB.getProducts();
  let changed = 0;

  products.forEach(p => {
    const curIds = normalizeProductSupplierIds(p.supplier_ids, p.fournisseur_id);
    const hasNow = curIds.includes(cleanSupId);
    const shouldHave = targetSet.has(p.id);
    if (shouldHave && !hasNow) {
      curIds.push(cleanSupId);
      p.supplier_ids = curIds;
      p.fournisseur_id = curIds[0] || '';
      changed++;
    } else if (!shouldHave && hasNow) {
      const next = curIds.filter(id => id !== cleanSupId);
      p.supplier_ids = next;
      p.fournisseur_id = next[0] || '';
      changed++;
    } else if (!Array.isArray(p.supplier_ids)) {
      p.supplier_ids = curIds;
      p.fournisseur_id = curIds[0] || '';
    }
  });

  if (changed > 0) DB.saveProducts(products);
  return changed;
}

app.get('/api/products', (req, res) => {
  let products = DB.getProducts().map(p => ({ ...hydrateProductSuppliers(p), archived: Boolean(p.archived) }));
  if (req.query && req.query.active_only === '1') {
    products = products.filter(p => !p.archived);
  }
  res.json({ success: true, products });
});

app.get('/api/products/by-barcode/:code', (req, res) => {
  const query = (req.params.code || '').trim().toUpperCase();
  if (!query) {
    return res.status(400).json({ success: false, message: "Code-barres vide" });
  }
  const products = DB.getProducts();
  const prod = products.find(p =>
    (p.barcode && String(p.barcode).trim().toUpperCase() === query) ||
    (p.code && String(p.code).trim().toUpperCase() === query)
  );
  if (!prod) {
    return res.status(404).json({ success: false, message: `Aucun article trouvé pour le code-barres "${query}"` });
  }
  if (prod.archived && req.query && req.query.for_sale === '1') {
    return res.status(400).json({ success: false, message: `L'article "${prod.name}" est archivé et n'est plus disponible à la vente.` });
  }
  res.json({ success: true, product: { ...hydrateProductSuppliers(prod), archived: Boolean(prod.archived) } });
});

function generatePermanentBarcode(code, products) {
  const cleanCode = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9\-]/g, '');
  let candidate = cleanCode || ('200' + String(Date.now()).slice(-7));
  if (products.some(p => p.barcode && String(p.barcode).toUpperCase() === candidate)) {
    candidate = '200' + String(Date.now()).slice(-7) + String(Math.floor(Math.random() * 90 + 10));
  }
  return candidate;
}

function findDuplicateProductConflict(products, code, barcode, excludeId = null) {
  const normCode = String(code || '').trim().toUpperCase();
  const normBc = String(barcode || '').trim().toUpperCase();
  const codeMatch = normCode
    ? products.find(p => p.id !== excludeId && String(p.code || '').trim().toUpperCase() === normCode)
    : null;
  const barcodeMatch = normBc
    ? products.find(p => p.id !== excludeId && String(p.barcode || '').trim().toUpperCase() === normBc)
    : null;
  if (!codeMatch && !barcodeMatch) return null;

  const target = codeMatch || barcodeMatch;
  let field = 'code';
  let message = '';
  if (codeMatch && barcodeMatch && codeMatch.id === barcodeMatch.id) {
    field = 'both';
    message = `Un article existe déjà avec la référence "${normCode}" et le code-barres "${normBc}" (${target.name}).`;
  } else if (codeMatch && barcodeMatch) {
    field = 'both';
    message = `Doublon détecté : la référence "${normCode}" appartient à "${codeMatch.name}" et le code-barres "${normBc}" appartient à "${barcodeMatch.name}".`;
  } else if (codeMatch) {
    field = 'code';
    message = `Le code de référence "${normCode}" est déjà attribué à l'article "${codeMatch.name}".`;
  } else {
    field = 'barcode';
    message = `Le code-barres "${normBc}" est déjà attribué à l'article "${barcodeMatch.name}".`;
  }

  return {
    field,
    message,
    existing: {
      id: target.id,
      code: target.code || '',
      barcode: target.barcode || '',
      name: target.name || '',
      category_id: target.category_id || '',
      format: target.format || target.epaisseur || '',
      stock_actuel: Number(target.stock_actuel) || 0,
      unite_stock: target.unite_stock || '',
      prix_vente_detail_ttc: Number(target.prix_vente_detail_ttc || target.prix_vente_ttc) || 0,
      prix_vente_gros_ttc: Number(target.prix_vente_gros_ttc) || 0
    }
  };
}

app.post('/api/products', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'products.create_edit')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à créer des articles." });
  }

  const products = DB.getProducts();
  const rawCode = (req.body.code || '').trim().toUpperCase();
  const rawBarcode = (req.body.barcode || '').trim().toUpperCase();
  const finalCode = rawCode || ("ART-" + (products.length + 1));
  const finalBarcode = rawBarcode || rawCode || generatePermanentBarcode(finalCode, products);

  const dupConflict = findDuplicateProductConflict(products, finalCode, finalBarcode, null);
  if (dupConflict) {
    return res.status(409).json({
      success: false,
      duplicate: true,
      field: dupConflict.field,
      message: dupConflict.message,
      existing: dupConflict.existing
    });
  }

  const rawPhoto = typeof req.body.photo_url === 'string' ? req.body.photo_url.trim() : '';
  if (rawPhoto && (!rawPhoto.startsWith('data:image/') || rawPhoto.length > 180000)) {
    return res.status(400).json({ success: false, message: "Format ou taille de photo non valide (utilisez l'optimiseur intégré)." });
  }
  const tileOrigin = (req.body.tile_origin || '').trim();
  const supplierIds = normalizeProductSupplierIds(req.body.supplier_ids, req.body.fournisseur_id);
  const categoriesAll = DB.getCategories ? DB.getCategories() : [];
  const matchedCat = categoriesAll.find(c => c.id === req.body.category_id);
  const resolvedProductType = req.body.type || (matchedCat && matchedCat.type) || (isTileCategoryBackend(req.body.category_id, categoriesAll) ? "carreau" : "autre");

  const newProduct = {
    id: "ART-" + Date.now(),
    code: finalCode,
    barcode: finalBarcode,
    barcode_locked: true,
    name: req.body.name,
    category_id: req.body.category_id,
    type: resolvedProductType,
    format: req.body.format || "",
    pieces_par_carton: Number(req.body.pieces_par_carton) || 1,
    surface_par_carton_m2: Number(req.body.surface_par_carton_m2) || 1,
    epaisseur: req.body.epaisseur || "",
    longueur_m: Number(req.body.longueur_m) || 0,
    largeur_m: Number(req.body.largeur_m) || 0,
    couleur: req.body.couleur || "",
    profil: req.body.profil || "",
    nuance: req.body.nuance || "",
    tile_origin: tileOrigin,
    origine: (req.body.origine || '').trim() || (tileOrigin ? `Carreaux ${tileOrigin}` : ""),
    supplier_ids: supplierIds,
    fournisseur_id: supplierIds[0] || "",
    photo_url: rawPhoto,
    unite_stock: req.body.unite_stock || "carton",
    unite_vente: req.body.unite_vente || "carton",
    prix_achat_ht: Number(req.body.prix_achat_ht) || 0,
    dernier_prix_achat: Number(req.body.dernier_prix_achat) || Number(req.body.prix_achat_ht) || 0,
    prix_vente_ht: Number(req.body.prix_vente_ht) || Math.round((Number(req.body.prix_vente_detail_ttc || req.body.prix_vente_ttc) || 0) / 1.1925),
    prix_vente_ttc: Number(req.body.prix_vente_detail_ttc || req.body.prix_vente_ttc) || Number(req.body.prix_vente_ht) * 1.1925,
    prix_vente_detail_ttc: Number(req.body.prix_vente_detail_ttc || req.body.prix_vente_ttc) || Number(req.body.prix_vente_ht) * 1.1925,
    prix_vente_gros_ttc: Number(req.body.prix_vente_gros_ttc) || Math.round((Number(req.body.prix_vente_detail_ttc || req.body.prix_vente_ttc || 0) * 0.88) / 25) * 25,
    stock_actuel: Number(req.body.stock_actuel) || 0,
    stock_mini: (req.body.stock_mini !== undefined && req.body.stock_mini !== '') ? Number(req.body.stock_mini) : 0,
    depot_id: resolveStorageLocation(req.body.depot_id),
    source: "MANUEL",
    created_at: new Date().toISOString(),
    created_by: authUser ? authUser.name : "Système"
  };

  products.push(newProduct);
  DB.saveProducts(products);

  // If initial stock > 0, log an initial stock entry
  if (newProduct.stock_actuel > 0) {
    const movements = DB.getStockMovements();
    movements.push({
      id: "MVT-" + Date.now(),
      date: new Date().toISOString(),
      type: "ENTREE_INITIALE",
      product_id: newProduct.id,
      product_name: newProduct.name,
      quantite: newProduct.stock_actuel,
      depot_id: newProduct.depot_id,
      user_name: authUser.name,
      motif: "Création article avec stock initial"
    });
    DB.saveStockMovements(movements);
  }

  DB.logAudit(authUser, "CREATION_ARTICLE", `Création article ${newProduct.name} (${newProduct.code}, Code-barres fixe: ${newProduct.barcode}) - Détail: ${newProduct.prix_vente_detail_ttc} F, Gros: ${newProduct.prix_vente_gros_ttc} F`, "STOCK");
  res.json({ success: true, product: newProduct });
});

app.put('/api/products/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'products.create_edit')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à modifier les articles." });
  }

  const products = DB.getProducts();
  const index = products.findIndex(p => p.id === req.params.id);
  if (index === -1) return res.status(404).json({ success: false, message: "Article introuvable" });

  const existing = products[index];
  const updatedBody = { ...req.body };
  const forceUnlock = Boolean(updatedBody.force_unlock_barcode && isPartnerOrHigher(authUser));
  delete updatedBody.force_unlock_barcode;

  // Normalisation de la référence interne
  const nextCode = updatedBody.code !== undefined
    ? String(updatedBody.code || '').trim().toUpperCase()
    : String(existing.code || '').trim().toUpperCase();
  if (updatedBody.code !== undefined) {
    updatedBody.code = nextCode;
  }

  // Immuabilité stricte du code-barres : une fois défini, il ne change jamais sauf déverrouillage explicite Admin
  if (existing.barcode && String(existing.barcode).trim()) {
    if (forceUnlock && updatedBody.barcode && updatedBody.barcode.trim()) {
      updatedBody.barcode = updatedBody.barcode.trim().toUpperCase();
    } else {
      updatedBody.barcode = existing.barcode;
    }
  } else {
    updatedBody.barcode = (updatedBody.barcode && updatedBody.barcode.trim().toUpperCase())
      || nextCode
      || generatePermanentBarcode(nextCode || existing.code, products);
  }
  updatedBody.barcode_locked = true;

  // Contrôle strict des doublons (référence interne ou code-barres) sur tous les autres articles
  const dupConflict = findDuplicateProductConflict(products, nextCode, updatedBody.barcode, existing.id);
  if (dupConflict) {
    return res.status(409).json({
      success: false,
      duplicate: true,
      field: dupConflict.field,
      message: dupConflict.message,
      existing: dupConflict.existing
    });
  }

  if (updatedBody.photo_url !== undefined) {
    const cleanPhoto = typeof updatedBody.photo_url === 'string' ? updatedBody.photo_url.trim() : '';
    if (cleanPhoto && (!cleanPhoto.startsWith('data:image/') || cleanPhoto.length > 180000)) {
      return res.status(400).json({ success: false, message: "Photo compressée invalide ou trop volumineuse." });
    }
    updatedBody.photo_url = cleanPhoto;
  }
  if (updatedBody.tile_origin !== undefined) {
    updatedBody.tile_origin = String(updatedBody.tile_origin || '').trim();
    if (updatedBody.tile_origin && !updatedBody.origine) {
      updatedBody.origine = `Carreaux ${updatedBody.tile_origin}`;
    }
  }
  if (updatedBody.prix_vente_detail_ttc !== undefined) {
    updatedBody.prix_vente_ttc = Number(updatedBody.prix_vente_detail_ttc) || 0;
  }
  if (updatedBody.prix_vente_gros_ttc !== undefined) {
    updatedBody.prix_vente_gros_ttc = Number(updatedBody.prix_vente_gros_ttc) || 0;
  }
  if (updatedBody.prix_achat_ht !== undefined) {
    updatedBody.prix_achat_ht = Number(updatedBody.prix_achat_ht) || 0;
  }
  if (updatedBody.supplier_ids !== undefined || updatedBody.fournisseur_id !== undefined) {
    const nextSupIds = normalizeProductSupplierIds(
      updatedBody.supplier_ids !== undefined ? updatedBody.supplier_ids : existing.supplier_ids,
      updatedBody.fournisseur_id !== undefined ? updatedBody.fournisseur_id : ''
    );
    updatedBody.supplier_ids = nextSupIds;
    updatedBody.fournisseur_id = nextSupIds[0] || '';
  }

  products[index] = hydrateProductSuppliers({ ...existing, ...updatedBody });
  DB.saveProducts(products);
  DB.logAudit(authUser, "MODIFICATION_ARTICLE", `Modification de l'article ${products[index].name} (Code-barres fixe: ${products[index].barcode}, Détail: ${products[index].prix_vente_detail_ttc || products[index].prix_vente_ttc} F, Gros: ${products[index].prix_vente_gros_ttc} F)`, "STOCK");

  res.json({ success: true, product: products[index] });
});

app.put('/api/products/:id/archive', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isDirectorOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Action réservée au Directeur et aux profils supérieurs." });
  }
  const products = DB.getProducts();
  const idx = products.findIndex(p => p.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: "Article introuvable." });
  }
  const nextArchived = req.body && req.body.archived !== undefined ? Boolean(req.body.archived) : !Boolean(products[idx].archived);
  const nowISO = new Date().toISOString();
  products[idx] = hydrateProductSuppliers({
    ...products[idx],
    archived: nextArchived,
    archived_at: nextArchived ? nowISO : null,
    archived_by: nextArchived ? (authUser ? authUser.name : 'Direction') : null
  });
  DB.saveProducts(products);
  DB.logAudit(
    authUser,
    nextArchived ? "ARCHIVAGE_ARTICLE" : "DESARCHIVAGE_ARTICLE",
    `${nextArchived ? 'Archivage' : 'Restauration'} de l'article ${products[idx].name} (${products[idx].code})`,
    "STOCK"
  );
  res.json({
    success: true,
    product: products[idx],
    message: nextArchived
      ? `Article « ${products[idx].name} » archivé (masqué en vente et stock actif, conservé dans les historiques).`
      : `Article « ${products[idx].name} » restauré dans le stock actif et la vente.`
  });
});

app.delete('/api/products/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'products.delete')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à supprimer des articles." });
  }
  const products = DB.getProducts();
  const idx = products.findIndex(p => p.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: "Article introuvable." });
  }
  const prod = products[idx];
  // Bloquer la suppression si une commande fournisseur en cours (non clôturée) référence cet article
  const activeOrders = getUnifiedSupplierOrders().filter(o =>
    !o.cloture && o.statut !== 'RECU' &&
    (o.articles || []).some(a => a.product_id === prod.id)
  );
  if (activeOrders.length > 0) {
    return res.status(400).json({
      success: false,
      recommend_archive: true,
      message: `Impossible de supprimer « ${prod.name} » : ${activeOrders.length} commande(s) fournisseur(s) en cours y font référence. Utilisez plutôt « Archiver ».`
    });
  }
  const deleted = products.splice(idx, 1)[0];
  DB.saveProducts(products);
  DB.logAudit(authUser, "SUPPRESSION_ARTICLE", `Suppression de l'article ${deleted.name} (${deleted.code})`, "STOCK");
  res.json({ success: true, message: `Article "${deleted.name}" supprimé.` });
});

// ==========================================
// 4. CLIENTS & SUPPLIERS & DEPOTS
// ==========================================
function collectAllUsedPromoCodes(extraLists = []) {
  const used = new Set();
  const addFrom = (arr) => {
    (arr || []).forEach(x => {
      const code = String((x && x.code_promo) || '').trim().toUpperCase();
      if (code) used.add(code);
    });
  };
  addFrom(DB.getClients());
  addFrom(DB.getSuppliers());
  addFrom(DB.getUsers());
  addFrom(DB.getCommerciaux());
  const comp = DB.getCompany();
  if (comp && Array.isArray(comp.partners)) addFrom(comp.partners);
  (extraLists || []).forEach(addFrom);
  return used;
}

function generateUniqueClientPromoCode(entityName, clientsList = [], commerciauxList = []) {
  const cleanWords = String(entityName || 'PARRAIN')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 2 && !['SARL', 'ETS', 'STE', 'M', 'MR', 'MME', 'MLLE', 'INGENIEUR', 'CLIENT', 'CAMEROUN', 'CHANTIER', 'DE', 'DU', 'LA', 'LE', 'DES', 'SA', 'SAS', 'LTD'].includes(w));
  const baseWord = (cleanWords[0] || 'PARRAIN').slice(0, 8);
  const baseCode = `PAR-${baseWord}`;
  const used = collectAllUsedPromoCodes([clientsList, commerciauxList]);
  let candidate = baseCode;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${baseCode}-${suffix}`;
    suffix++;
  }
  return candidate;
}

function ensureClientsHavePromoCodes() {
  const clients = DB.getClients();
  const commerciaux = DB.getCommerciaux();
  let changed = false;

  // Garantir l'existence du client générique par défaut (Client Comptoir / Anonyme) en première position
  let defIdx = clients.findIndex(c => c && (c.is_default || c.id === 'CLI-001'));
  if (defIdx === -1) {
    clients.unshift({
      id: 'CLI-001',
      name: 'Client Comptoir (Anonyme)',
      phone: '',
      city: 'Douala',
      address: 'Comptoir',
      credit_limit: 0,
      solde: 0,
      is_default: true
    });
    changed = true;
  } else {
    const defClient = clients[defIdx];
    if (!defClient.is_default) {
      defClient.is_default = true;
      changed = true;
    }
    if (defIdx > 0) {
      clients.splice(defIdx, 1);
      clients.unshift(defClient);
      changed = true;
    }
  }

  clients.forEach(c => {
    if (!c || c.is_default || c.id === 'CLI-001') return;
    if (!c.code_promo || !String(c.code_promo).trim()) {
      const linkedComm = commerciaux.find(cm => (cm.client_id && cm.client_id === c.id) || (c.commercial_id && cm.id === c.commercial_id));
      c.code_promo = (linkedComm && linkedComm.code_promo)
        ? linkedComm.code_promo
        : generateUniqueClientPromoCode(c.name, clients, commerciaux);
      changed = true;
    }
  });
  if (changed) DB.saveClients(clients);
  return clients;
}

function ensureSuppliersHavePromoCodes() {
  const suppliers = DB.getSuppliers();
  const commerciaux = DB.getCommerciaux();
  let changed = false;
  suppliers.forEach(s => {
    if (!s) return;
    if (!s.code_promo || !String(s.code_promo).trim()) {
      const linkedComm = commerciaux.find(cm => (cm.supplier_id && cm.supplier_id === s.id) || (s.commercial_id && cm.id === s.commercial_id));
      s.code_promo = (linkedComm && linkedComm.code_promo)
        ? linkedComm.code_promo
        : generateUniqueClientPromoCode(s.name, suppliers, commerciaux);
      changed = true;
    }
  });
  if (changed) DB.saveSuppliers(suppliers);
  return suppliers;
}

function ensureUsersHavePromoCodes() {
  const users = DB.getUsers();
  const commerciaux = DB.getCommerciaux();
  let changed = false;
  users.forEach(u => {
    if (!u) return;
    if (!u.code_promo || !String(u.code_promo).trim()) {
      const linkedComm = commerciaux.find(cm => (cm.user_id && cm.user_id === u.id) || (u.commercial_id && cm.id === u.commercial_id));
      u.code_promo = (linkedComm && linkedComm.code_promo)
        ? linkedComm.code_promo
        : generateUniqueClientPromoCode(u.name || u.username, users, commerciaux);
      changed = true;
    }
  });
  if (changed) DB.saveUsers(users);
  return users;
}

function resolveCommercialOrClientByCode(rawCode, autoPromote = false) {
  const codeClean = String(rawCode || '').trim().toUpperCase();
  if (!codeClean) return null;

  const commerciaux = DB.getCommerciaux();
  const comm = commerciaux.find(c => (c.code_promo || '').trim().toUpperCase() === codeClean && c.statut !== 'inactif');
  if (comm) return { commercial: comm, autoPromoted: false };

  // 1. Chercher parmi TOUS les clients (chaque client possède un code promo et peut agir en tant que commercial)
  const clients = ensureClientsHavePromoCodes();
  const cliIdx = clients.findIndex(c =>
    c && !c.is_default && c.id !== 'CLI-001' &&
    String(c.code_promo || '').trim().toUpperCase() === codeClean
  );
  if (cliIdx !== -1) {
    const client = clients[cliIdx];
    const linked = commerciaux.find(c => (c.client_id && c.client_id === client.id) || (client.commercial_id && c.id === client.commercial_id));
    if (linked && linked.statut !== 'inactif') return { commercial: linked, autoPromoted: false };

    const virtualComm = {
      id: "com_cli_" + client.id.replace(/[^A-Za-z0-9]/g, ''),
      client_id: client.id,
      type_apporteur: "CLIENT_PARRAIN",
      name: client.name,
      phone: client.phone || "",
      profession: "Client Parrain / Apporteur",
      code_promo: client.code_promo,
      taux_commission: 0,
      mode_commission: "PAR_ARTICLE",
      statut: "actif",
      notes: "Client actif avec code promo automatique (commission négociée par article).",
      date_creation: new Date().toISOString()
    };

    if (autoPromote) {
      commerciaux.push(virtualComm);
      DB.saveCommerciaux(commerciaux);
      clients[cliIdx].commercial_id = virtualComm.id;
      clients[cliIdx].is_commercial = true;
      DB.saveClients(clients);
    }
    return { commercial: virtualComm, autoPromoted: autoPromote };
  }

  // 2. Chercher parmi TOUS les fournisseurs / usines partenaires
  const suppliers = ensureSuppliersHavePromoCodes();
  const supIdx = suppliers.findIndex(s => s && String(s.code_promo || '').trim().toUpperCase() === codeClean);
  if (supIdx !== -1) {
    const supplier = suppliers[supIdx];
    const linked = commerciaux.find(c => (c.supplier_id && c.supplier_id === supplier.id) || (supplier.commercial_id && c.id === supplier.commercial_id));
    if (linked && linked.statut !== 'inactif') return { commercial: linked, autoPromoted: false };

    const virtualComm = {
      id: "com_sup_" + supplier.id.replace(/[^A-Za-z0-9]/g, ''),
      supplier_id: supplier.id,
      type_apporteur: "FOURNISSEUR_PARRAIN",
      name: supplier.name,
      phone: supplier.phone || "",
      profession: "Fournisseur Partenaire / Apporteur",
      code_promo: supplier.code_promo,
      taux_commission: 0,
      mode_commission: "PAR_ARTICLE",
      statut: "actif",
      notes: "Fournisseur partenaire avec code promo automatique (commission négociée par article).",
      date_creation: new Date().toISOString()
    };

    if (autoPromote) {
      commerciaux.push(virtualComm);
      DB.saveCommerciaux(commerciaux);
      suppliers[supIdx].commercial_id = virtualComm.id;
      DB.saveSuppliers(suppliers);
    }
    return { commercial: virtualComm, autoPromoted: autoPromote };
  }

  // 3. Chercher parmi TOUS les utilisateurs / employés / directeurs / partenaires
  const users = ensureUsersHavePromoCodes();
  const usrIdx = users.findIndex(u => u && u.active !== false && String(u.code_promo || '').trim().toUpperCase() === codeClean);
  if (usrIdx !== -1) {
    const usr = users[usrIdx];
    const linked = commerciaux.find(c => (c.user_id && c.user_id === usr.id) || (usr.commercial_id && c.id === usr.commercial_id));
    if (linked && linked.statut !== 'inactif') return { commercial: linked, autoPromoted: false };

    const virtualComm = {
      id: "com_usr_" + usr.id.replace(/[^A-Za-z0-9]/g, ''),
      user_id: usr.id,
      type_apporteur: "EMPLOYE_PARRAIN",
      name: usr.name,
      phone: usr.phone || "",
      profession: usr.roleLabel || buildRoleLabel(getUserRoles(usr)) || "Équipe / Apporteur",
      code_promo: usr.code_promo,
      taux_commission: 0,
      mode_commission: "PAR_ARTICLE",
      statut: "actif",
      notes: "Membre de l'équipe / utilisateur avec code promo automatique (commission négociée par article).",
      date_creation: new Date().toISOString()
    };

    if (autoPromote) {
      commerciaux.push(virtualComm);
      DB.saveCommerciaux(commerciaux);
      users[usrIdx].commercial_id = virtualComm.id;
      DB.saveUsers(users);
    }
    return { commercial: virtualComm, autoPromoted: autoPromote };
  }

  return null;
}

app.get('/api/clients', (req, res) => {
  const authUser = getAuthUser(req);
  if (authUser && authUser.role === 'commercial') {
    return res.status(403).json({ success: false, message: "Accès non autorisé au répertoire des clients" });
  }
  const clients = ensureClientsHavePromoCodes();
  res.json({ success: true, clients });
});

// ==========================================
// HELPERS : DÉTECTION DE DOUBLONS & PROMOTION AUTO CLIENT
// ==========================================
function normalizeContactName(val) {
  return String(val || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeContactPhone(val) {
  const digits = String(val || '').replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : digits;
}

function generateUniqueRecordId(prefix, existingList) {
  const ids = new Set((existingList || []).map(x => String(x.id || '')));
  let candidate = `${prefix}${Date.now()}`;
  let salt = 1;
  while (ids.has(candidate)) {
    candidate = `${prefix}${Date.now()}-${salt++}`;
  }
  return candidate;
}

function findContactDuplicates({ entityType, excludeId = null, linkedIds = null, name = '', phone = '', niu = '', contribuable = '' }) {
  const targetName = normalizeContactName(name);
  const targetPhone = normalizeContactPhone(phone);
  const targetTax = normalizeContactName(niu || contribuable);
  if (!targetName && !targetPhone && !targetTax) return [];
  const matches = [];

  const scan = (list, typeLabel, typeKey) => {
    (list || []).forEach(item => {
      if (typeKey === entityType && excludeId && item.id === excludeId) return;
      if (linkedIds && linkedIds[typeKey] && item.id === linkedIds[typeKey]) return;
      // Exclure également la fiche liée de la même personne dans un autre répertoire
      if (excludeId) {
        if (entityType === 'client' && typeKey === 'commercial' && item.client_id === excludeId) return;
        if (entityType === 'supplier' && typeKey === 'client' && item.linked_supplier_id === excludeId) return;
        if (entityType === 'commercial' && typeKey === 'client' && item.linked_commercial_id === excludeId) return;
      }
      if (typeKey === 'client' && (item.is_default || item.id === 'CLI-001')) return;
      const reasons = [];
      if (targetName && targetName.length >= 2 && normalizeContactName(item.name) === targetName) {
        reasons.push('même nom');
      }
      const itemPhone = normalizeContactPhone(item.phone);
      if (targetPhone && targetPhone.length >= 6 && itemPhone && itemPhone === targetPhone) {
        reasons.push('même numéro de téléphone');
      }
      const itemTax = normalizeContactName(item.niu || item.contribuable);
      if (targetTax && targetTax.length >= 4 && itemTax && itemTax === targetTax) {
        reasons.push('même NIU / Contribuable');
      }
      if (reasons.length > 0) {
        matches.push({
          type: typeLabel,
          id: item.id,
          name: item.name,
          phone: item.phone || '',
          city: item.city || '',
          reasons
        });
      }
    });
  };

  scan(DB.getClients(), 'Client', 'client');
  scan(DB.getSuppliers(), 'Fournisseur', 'supplier');
  scan(DB.getCommerciaux(), 'Commercial', 'commercial');
  return matches;
}

function resolveOrAutoPromoteBuyerClient(rawClient, authUser) {
  if (!rawClient) {
    return { client: { id: 'CLI-001', name: 'Client Comptoir Particulier' }, autoCreated: null };
  }
  const rawId = String(rawClient.id || '');
  const isSupplierBuyer = rawClient.buyer_source_type === 'supplier' || rawId.startsWith('SUP:');
  const isCommercialBuyer = rawClient.buyer_source_type === 'commercial' || rawId.startsWith('COM:');
  if (!isSupplierBuyer && !isCommercialBuyer) {
    return { client: rawClient, autoCreated: null };
  }

  const clients = DB.getClients();
  let sourceRecord = null;
  let originLabel = '';
  let linkField = '';

  if (isSupplierBuyer) {
    const supId = rawClient.source_entity_id || rawId.replace(/^SUP:/, '');
    sourceRecord = DB.getSuppliers().find(s => s.id === supId) || rawClient;
    originLabel = 'Fournisseur';
    linkField = 'linked_supplier_id';
  } else {
    const commId = rawClient.source_entity_id || rawId.replace(/^COM:/, '');
    sourceRecord = DB.getCommerciaux().find(c => c.id === commId) || rawClient;
    originLabel = 'Commercial';
    linkField = 'linked_commercial_id';
  }

  const srcId = sourceRecord.id || (rawClient.source_entity_id || '');
  const srcNameKey = normalizeContactName(sourceRecord.name || rawClient.name);
  const srcPhoneKey = normalizeContactPhone(sourceRecord.phone || rawClient.phone);

  // Vérifier si cette personne existe déjà dans la liste des clients
  const existing = clients.find(c => {
    if (c.is_default || c.id === 'CLI-001') return false;
    if (srcId && c[linkField] === srcId) return true;
    if (isCommercialBuyer && sourceRecord.client_id && c.id === sourceRecord.client_id) return true;
    const sameName = srcNameKey && normalizeContactName(c.name) === srcNameKey;
    const samePhone = srcPhoneKey && srcPhoneKey.length >= 6 && normalizeContactPhone(c.phone) === srcPhoneKey;
    return sameName && (!srcPhoneKey || samePhone);
  });

  if (existing) {
    return { client: existing, autoCreated: null };
  }

  const commsAuto = DB.getCommerciaux();
  const newClient = {
    id: generateUniqueRecordId("CLI-", clients),
    name: (sourceRecord.name || rawClient.name || 'Client').trim(),
    phone: (sourceRecord.phone || rawClient.phone || '').trim(),
    niu: (sourceRecord.contribuable || sourceRecord.niu || rawClient.niu || '').trim(),
    city: (sourceRecord.city || rawClient.city || 'Douala').trim(),
    address: (sourceRecord.address || rawClient.address || '').trim(),
    code_promo: sourceRecord.code_promo || generateUniqueClientPromoCode(sourceRecord.name || rawClient.name || 'Client', clients, commsAuto),
    credit_limit: 0,
    solde: 0,
    source_origin: isSupplierBuyer ? 'FOURNISSEUR' : 'COMMERCIAL',
    [linkField]: srcId,
    created_at: new Date().toISOString()
  };

  clients.push(newClient);
  DB.saveClients(clients);
  DB.logAudit(
    authUser,
    "CREATION_CLIENT",
    `Ajout automatique en client lors d'une vente : ${newClient.name} (issu du répertoire ${originLabel}${newClient.phone ? ' — ' + newClient.phone : ''})`,
    "CLIENTS"
  );

  return { client: newClient, autoCreated: newClient };
}

app.post('/api/clients', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'clients.manage')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à créer un client." });
  }
  const clients = DB.getClients();
  const name = (req.body.name || '').trim();
  if (!name) {
    return res.status(400).json({ success: false, message: "Le nom du client est obligatoire." });
  }
  const phone = (req.body.phone || '').trim();
  const email = (req.body.email || '').trim().toLowerCase();
  const niu = (req.body.niu || '').trim();

  if (!req.body.force_duplicate) {
    const duplicates = findContactDuplicates({ entityType: 'client', name, phone, niu });
    if (duplicates.length > 0) {
      return res.status(409).json({
        success: false,
        duplicate_warning: true,
        duplicates,
        message: "Un contact similaire existe déjà dans la plateforme."
      });
    }
  }

  const commerciauxForCode = DB.getCommerciaux();
  const newClient = {
    id: generateUniqueRecordId("CLI-", clients),
    name: name,
    phone: phone,
    email: email,
    niu: niu,
    city: (req.body.city || 'Douala').trim(),
    address: (req.body.address || '').trim(),
    code_promo: generateUniqueClientPromoCode(name, clients, commerciauxForCode),
    credit_limit: Number(req.body.credit_limit) || 0,
    solde: 0,
    created_at: new Date().toISOString()
  };
  clients.push(newClient);
  DB.saveClients(clients);
  DB.logAudit(authUser, "CREATION_CLIENT", `Ajout du client ${newClient.name}${newClient.phone ? ' (' + newClient.phone + ')' : ''} — ${newClient.city}`, "CLIENTS");
  res.json({ success: true, client: newClient, message: "Client enregistré avec succès." });
});

app.put('/api/clients/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'clients.manage')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à modifier les fiches clients." });
  }
  const clients = DB.getClients();
  const idx = clients.findIndex(c => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: "Client introuvable." });

  const { name, phone, email, niu, city, address, credit_limit, force_duplicate } = req.body || {};
  if (name !== undefined && !String(name).trim()) {
    return res.status(400).json({ success: false, message: "Le nom du client est obligatoire." });
  }

  const nextName = name !== undefined ? String(name).trim() : clients[idx].name;
  const nextPhone = phone !== undefined ? String(phone).trim() : (clients[idx].phone || '');
  const nextEmail = email !== undefined ? String(email).trim().toLowerCase() : (clients[idx].email || '');
  const nextNiu = niu !== undefined ? String(niu).trim() : (clients[idx].niu || '');

  if (!force_duplicate) {
    const prev = clients[idx];
    const nameChanged = normalizeContactName(nextName) !== normalizeContactName(prev.name);
    const phoneChanged = normalizeContactPhone(nextPhone) !== normalizeContactPhone(prev.phone);
    const niuChanged = normalizeContactName(nextNiu) !== normalizeContactName(prev.niu);
    if (nameChanged || phoneChanged || niuChanged) {
      const duplicates = findContactDuplicates({
        entityType: 'client',
        excludeId: prev.id,
        linkedIds: {
          supplier: prev.linked_supplier_id || null,
          commercial: prev.linked_commercial_id || null
        },
        name: nameChanged ? nextName : '',
        phone: phoneChanged ? nextPhone : '',
        niu: niuChanged ? nextNiu : ''
      });
      if (duplicates.length > 0) {
        return res.status(409).json({
          success: false,
          duplicate_warning: true,
          is_update: true,
          record_id: prev.id,
          duplicates,
          message: "Les informations modifiées correspondent aussi à une autre fiche existante."
        });
      }
    }
  }

  clients[idx].name = nextName;
  clients[idx].phone = nextPhone;
  clients[idx].email = nextEmail;
  clients[idx].niu = nextNiu;
  if (city !== undefined) clients[idx].city = String(city).trim();
  if (address !== undefined) clients[idx].address = String(address).trim();
  if (credit_limit !== undefined) clients[idx].credit_limit = Number(credit_limit) || 0;

  DB.saveClients(clients);
  DB.logAudit(authUser, "MODIFICATION_CLIENT", `Mise à jour de la fiche client ${clients[idx].name}`, "CLIENTS");
  res.json({ success: true, client: clients[idx], message: `Client "${clients[idx].name}" mis à jour.` });
});

app.delete('/api/clients/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'clients.delete')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à supprimer un client." });
  }
  const clients = DB.getClients();
  const idx = clients.findIndex(c => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: "Client introuvable." });
  const targetClient = clients[idx];
  if (targetClient.is_default || targetClient.id === 'CLI-001') {
    return res.status(400).json({ success: false, message: "Le client générique par défaut ne peut pas être supprimé." });
  }
  const unpaidSales = (DB.getSales() || []).filter(s =>
    ((s.client_id && s.client_id === targetClient.id) || (s.client && s.client.id === targetClient.id)) &&
    Math.max(0, Math.round((Number(s.total_ttc) || 0) - (Number(s.reglement && s.reglement.montant_paye) || 0))) > 0
  );
  const unpaidCredits = (DB.getClientCredits() || []).filter(cr =>
    cr.client_id === targetClient.id && Number(cr.solde_restant_du || cr.reste_a_payer || 0) > 0
  );
  if (unpaidSales.length > 0 || unpaidCredits.length > 0) {
    return res.status(400).json({
      success: false,
      message: `Impossible de supprimer « ${targetClient.name} » : ce client a encore ${Math.max(unpaidSales.length, unpaidCredits.length)} vente(s)/crédit(s) non soldé(s).`
    });
  }
  const deleted = clients.splice(idx, 1)[0];
  DB.saveClients(clients);
  // Nettoyer proprement les dossiers crédits soldés & détacher la fiche commercial liée (sans briser les ventes passées qui gardent le nom)
  const allCredits = DB.getClientCredits() || [];
  const keptCredits = allCredits.filter(cr => cr.client_id !== deleted.id);
  if (keptCredits.length !== allCredits.length) DB.saveClientCredits(keptCredits);
  const comms = DB.getCommerciaux() || [];
  let commChanged = false;
  comms.forEach(cm => {
    if (cm.client_id === deleted.id) { cm.client_id = null; commChanged = true; }
  });
  if (commChanged) DB.saveCommerciaux(comms);

  DB.logAudit(authUser, "SUPPRESSION_CLIENT", `Suppression du client ${deleted.name} (${deleted.id})`, "CLIENTS");
  res.json({ success: true, message: `Client "${deleted.name}" supprimé proprement.` });
});

// Activer l'Espace Commercial (compte PIN + suivi) d'un client existant (commissions par article en FCFA)
app.post('/api/clients/:id/promote-commercial', (req, res) => {
  const authUser = getAuthUser(req);
  if (authUser && authUser.role === 'commercial') {
    return res.status(403).json({ success: false, message: "Action réservée à la direction et aux employés." });
  }

  const clients = DB.getClients();
  const clientIdx = clients.findIndex(c => c.id === req.params.id);
  if (clientIdx === -1) {
    return res.status(404).json({ success: false, message: "Client introuvable." });
  }
  const client = clients[clientIdx];
  if (client.is_default || client.id === 'CLI-001') {
    return res.status(400).json({ success: false, message: "Le client générique 'Client Comptoir Particulier' ne peut pas devenir commercial. Veuillez sélectionner un client nominatif." });
  }

  const commerciaux = DB.getCommerciaux();
  const existingComm = commerciaux.find(c =>
    (c.client_id && c.client_id === client.id) ||
    (client.commercial_id && c.id === client.commercial_id)
  );
  if (existingComm) {
    if (!client.commercial_id) {
      clients[clientIdx].commercial_id = existingComm.id;
      clients[clientIdx].code_promo = existingComm.code_promo;
      clients[clientIdx].is_commercial = true;
      DB.saveClients(clients);
    }
    return res.json({
      success: true,
      already_exists: true,
      commercial: existingComm,
      client: clients[clientIdx],
      message: `${client.name} est déjà enregistré comme Commercial Parrain (Code : ${existingComm.code_promo}).`
    });
  }

  // Générer un code promo propre et unique (ex: PAR-TCHOUPO ou personnalisé)
  let requestedCode = (req.body.code_promo || '').trim().toUpperCase().replace(/[^A-Z0-9\-]/g, '');
  if (!requestedCode) {
    const cleanName = (client.name || 'CLIENT')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9 ]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 2 && !['SARL', 'ETS', 'M', 'MR', 'MME', 'INGENIEUR', 'CLIENT', 'CAMEROUN', 'DE', 'DU', 'LA', 'LE'].includes(w));
    const baseWord = (cleanName[0] || 'CLIENT').slice(0, 8);
    requestedCode = `PAR-${baseWord}`;
  }
  let finalCode = requestedCode;
  let suffix = 2;
  while (commerciaux.some(c => (c.code_promo || '').toUpperCase() === finalCode)) {
    finalCode = `${requestedCode}-${suffix}`;
    suffix++;
  }

  const taux = (req.body.taux_commission !== undefined && req.body.taux_commission !== '')
    ? Math.max(0, Number(req.body.taux_commission) || 0)
    : 0; // Commission négociée par article (FCFA / unité)

  const newComm = {
    id: "com_cli_" + Date.now(),
    client_id: client.id,
    type_apporteur: "CLIENT_PARRAIN",
    name: client.name,
    phone: client.phone || "",
    profession: req.body.profession ? req.body.profession.trim() : "Client Parrain (Ambassadeur)",
    code_promo: finalCode,
    taux_commission: taux,
    mode_commission: "PAR_ARTICLE",
    statut: "actif",
    notes: req.body.notes ? req.body.notes.trim() : `Client fidèle activé en Espace Commercial / Parrain (commission négociée par article en FCFA/unité).`,
    date_creation: new Date().toISOString()
  };

  commerciaux.push(newComm);
  DB.saveCommerciaux(commerciaux);

  // Mettre à jour la fiche client avec le lien commercial
  clients[clientIdx].commercial_id = newComm.id;
  clients[clientIdx].code_promo = newComm.code_promo;
  clients[clientIdx].is_commercial = true;
  DB.saveClients(clients);

  // Créer automatiquement son compte utilisateur Commercial isolé dans users.json
  const users = DB.getUsers();
  let linkedUser = users.find(u => u.commercial_id === newComm.id);
  if (!linkedUser) {
    const cleanUsername = finalCode.toLowerCase().replace(/[^a-z0-9]/g, '.');
    const pinCode = String(Math.floor(4000 + Math.random() * 5000));
    linkedUser = {
      id: "usr_comm_" + Date.now(),
      name: client.name,
      username: cleanUsername,
      password: "123",
      role: "commercial",
      roleLabel: "Client Parrain / Commercial",
      phone: client.phone || "",
      commercial_id: newComm.id,
      client_id: client.id,
      code_promo: newComm.code_promo,
      pin: pinCode,
      active: true
    };
    users.push(linkedUser);
    DB.saveUsers(users);
  }

  DB.logAudit(
    authUser,
    "PROMOTION_CLIENT_COMMERCIAL",
    `Client ${client.name} (${client.id}) activé comme Client Parrain / Commercial (Code: ${newComm.code_promo}, Commission par article FCFA/u)`,
    "PARAMETRES"
  );

  res.json({
    success: true,
    commercial: newComm,
    client: clients[clientIdx],
    user: { id: linkedUser.id, username: linkedUser.username, pin: linkedUser.pin, code_promo: linkedUser.code_promo },
    message: `${client.name} est désormais activé en Espace Commercial avec le code promo ${newComm.code_promo} (commission par article en FCFA) !`
  });
});

app.get('/api/suppliers', (req, res) => {
  res.json({ success: true, suppliers: ensureSuppliersHavePromoCodes() });
});

app.post('/api/suppliers', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'clients.manage')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à créer un fournisseur." });
  }
  const suppliers = DB.getSuppliers();
  const name = (req.body.name || '').trim();
  if (!name) {
    return res.status(400).json({ success: false, message: "Le nom du fournisseur est obligatoire." });
  }
  const phone = (req.body.phone || '').trim();
  const contribuable = (req.body.contribuable || '').trim();

  if (!req.body.force_duplicate) {
    const duplicates = findContactDuplicates({ entityType: 'supplier', name, phone, contribuable });
    if (duplicates.length > 0) {
      return res.status(409).json({
        success: false,
        duplicate_warning: true,
        duplicates,
        message: "Un contact similaire existe déjà dans la plateforme."
      });
    }
  }

  const newSupplier = {
    id: generateUniqueRecordId("FOURN-", suppliers),
    name: name,
    phone: phone,
    city: (req.body.city || 'Douala').trim(),
    category: (req.body.category || 'Matériaux de construction').trim(),
    contribuable: contribuable,
    code_promo: generateUniqueClientPromoCode(name, suppliers),
    created_at: new Date().toISOString(),
    created_by: authUser ? authUser.name : "Système"
  };
  suppliers.push(newSupplier);
  DB.saveSuppliers(suppliers);
  if (Array.isArray(req.body.product_ids) && req.body.product_ids.length > 0) {
    syncSupplierProductsLinks(newSupplier.id, req.body.product_ids);
  }
  DB.logAudit(authUser, "CREATION_FOURNISSEUR", `Ajout du fournisseur ${newSupplier.name} (${newSupplier.category} — ${newSupplier.city})`, "FOURNISSEURS");
  res.json({ success: true, supplier: newSupplier, message: "Fournisseur enregistré avec succès." });
});

app.put('/api/suppliers/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'clients.manage')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à modifier les fournisseurs." });
  }
  const suppliers = DB.getSuppliers();
  const idx = suppliers.findIndex(s => s.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: "Fournisseur introuvable." });

  const { name, phone, city, category, contribuable, force_duplicate } = req.body || {};
  if (name !== undefined && !String(name).trim()) {
    return res.status(400).json({ success: false, message: "Le nom du fournisseur est obligatoire." });
  }

  const nextName = name !== undefined ? String(name).trim() : suppliers[idx].name;
  const nextPhone = phone !== undefined ? String(phone).trim() : (suppliers[idx].phone || '');
  const nextTax = contribuable !== undefined ? String(contribuable).trim() : (suppliers[idx].contribuable || '');

  if (!force_duplicate) {
    const prev = suppliers[idx];
    const nameChanged = normalizeContactName(nextName) !== normalizeContactName(prev.name);
    const phoneChanged = normalizeContactPhone(nextPhone) !== normalizeContactPhone(prev.phone);
    const taxChanged = normalizeContactName(nextTax) !== normalizeContactName(prev.contribuable);
    if (nameChanged || phoneChanged || taxChanged) {
      const duplicates = findContactDuplicates({
        entityType: 'supplier',
        excludeId: prev.id,
        name: nameChanged ? nextName : '',
        phone: phoneChanged ? nextPhone : '',
        contribuable: taxChanged ? nextTax : ''
      });
      if (duplicates.length > 0) {
        return res.status(409).json({
          success: false,
          duplicate_warning: true,
          is_update: true,
          record_id: prev.id,
          duplicates,
          message: "Les informations modifiées correspondent aussi à une autre fiche existante."
        });
      }
    }
  }

  suppliers[idx].name = nextName;
  suppliers[idx].phone = nextPhone;
  suppliers[idx].contribuable = nextTax;
  if (city !== undefined) suppliers[idx].city = String(city).trim();
  if (category !== undefined) suppliers[idx].category = String(category).trim();

  DB.saveSuppliers(suppliers);
  if (Array.isArray(req.body && req.body.product_ids)) {
    syncSupplierProductsLinks(suppliers[idx].id, req.body.product_ids);
  }
  DB.logAudit(authUser, "MODIFICATION_FOURNISSEUR", `Mise à jour du fournisseur ${suppliers[idx].name}`, "FOURNISSEURS");
  res.json({ success: true, supplier: suppliers[idx], message: `Fournisseur "${suppliers[idx].name}" mis à jour.` });
});

app.put('/api/suppliers/:id/products', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'products.create_edit') && !userHasPermission(authUser, 'clients.manage')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à modifier les liaisons articles/fournisseurs." });
  }
  const suppliers = DB.getSuppliers();
  const sup = suppliers.find(s => s.id === req.params.id);
  if (!sup) return res.status(404).json({ success: false, message: "Fournisseur introuvable." });

  const productIds = Array.isArray(req.body && req.body.product_ids) ? req.body.product_ids : [];
  syncSupplierProductsLinks(sup.id, productIds);
  DB.logAudit(authUser, "LIAISON_ARTICLES_FOURNISSEUR", `Association de ${productIds.length} article(s) au fournisseur ${sup.name}`, "FOURNISSEURS");
  res.json({
    success: true,
    supplier_id: sup.id,
    product_ids: productIds,
    message: `${productIds.length} article(s) lié(s) à ${sup.name}.`
  });
});

app.put('/api/products/:id/suppliers', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'products.create_edit') && !userHasPermission(authUser, 'clients.manage')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à modifier les fournisseurs d'un article." });
  }
  const products = DB.getProducts();
  const idx = products.findIndex(p => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: "Article introuvable." });

  const supplierIds = normalizeProductSupplierIds(req.body && req.body.supplier_ids, '');
  products[idx] = hydrateProductSuppliers({
    ...products[idx],
    supplier_ids: supplierIds,
    fournisseur_id: supplierIds[0] || ''
  });
  DB.saveProducts(products);
  DB.logAudit(authUser, "LIAISON_FOURNISSEURS_ARTICLE", `Association de ${supplierIds.length} fournisseur(s) à l'article ${products[idx].name}`, "STOCK");
  res.json({
    success: true,
    product: products[idx],
    message: `${supplierIds.length} fournisseur(s) lié(s) à « ${products[idx].name} ».`
  });
});

app.delete('/api/suppliers/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'clients.delete')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à supprimer un fournisseur." });
  }
  const suppliers = DB.getSuppliers();
  const idx = suppliers.findIndex(s => s.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: "Fournisseur introuvable." });
  const targetSup = suppliers[idx];
  const openOrders = getUnifiedSupplierOrders().filter(o =>
    o.supplier_id === targetSup.id && !o.cloture && o.statut !== 'RECU'
  );
  if (openOrders.length > 0) {
    return res.status(400).json({
      success: false,
      message: `Impossible de supprimer « ${targetSup.name} » : ${openOrders.length} commande(s) fournisseur(s) en cours y sont rattachées.`
    });
  }
  const deleted = suppliers.splice(idx, 1)[0];
  DB.saveSuppliers(suppliers);
  // Retirer proprement ce fournisseur des articles associés et détacher le lien commercial
  syncSupplierProductsLinks(deleted.id, []);
  const comms = DB.getCommerciaux() || [];
  let commChanged = false;
  comms.forEach(cm => {
    if (cm.supplier_id === deleted.id) { cm.supplier_id = null; commChanged = true; }
  });
  if (commChanged) DB.saveCommerciaux(comms);

  DB.logAudit(authUser, "SUPPRESSION_FOURNISSEUR", `Suppression du fournisseur ${deleted.name}`, "FOURNISSEURS");
  res.json({ success: true, message: `Fournisseur "${deleted.name}" supprimé proprement.` });
});

app.get('/api/depots', (req, res) => {
  res.json({ success: true, depots: DB.getDepots() });
});

// ==========================================
// 5. SALES WORKFLOW (VENDEUR -> CAISSIER)
// ==========================================

// Vendeur: "Envoyer en caisse" (Crée un panier en attente d'encaissement, comme GESCOM)
app.post('/api/sales/send-to-cashier', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'pos.sell')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à enregistrer une vente." });
  }
  const { client, items, remise_globale_fcfa, observations, depot_id } = req.body;

  if (!items || !items.length) {
    return res.status(400).json({ success: false, message: "Le panier est vide" });
  }

  const pendingSales = DB.getPendingSales();
  const company = DB.getCompany();

  // Compute totals
  let total_ht = 0;
  items.forEach(it => {
    const lineTotal = (Number(it.prix_unitaire_ht) * Number(it.quantite));
    total_ht += lineTotal;
  });

  const remise = Number(remise_globale_fcfa) || 0;
  const net_ht = Math.max(0, total_ht - remise);
  const tva_montant = company.tva_active ? Math.round(net_ht * (company.tva_rate / 100)) : 0;
  const total_ttc = net_ht + tva_montant;

  const pending = {
    id: "PND-" + Date.now(),
    numero_ticket_attente: "ATT-" + (pendingSales.length + 1),
    date: new Date().toISOString(),
    vendeur_id: authUser ? authUser.id : "usr_vendeur_1",
    vendeur_name: authUser ? authUser.name : "Vendeur Comptoir",
    vendeur_code: resolveUserAcronym(authUser),
    client: client || { name: "Client Comptoir Particulier" },
    depot_id: resolveStorageLocation(depot_id),
    items: items,
    total_ht: total_ht,
    remise_fcfa: remise,
    motif_remise: req.body.motif_remise || "",
    net_ht: net_ht,
    tva_montant: tva_montant,
    total_ttc: total_ttc,
    observations: observations || ""
  };

  pendingSales.push(pending);
  DB.savePendingSales(pendingSales);

  DB.logAudit(authUser, "ENVOI_CAISSE", `Panier envoyé en caisse par ${pending.vendeur_name} - ${total_ttc.toLocaleString()} FCFA pour ${pending.client.name}`, "VENTE");

  res.json({ success: true, pendingSale: pending });
});

app.get('/api/sales/pending', (req, res) => {
  const pending = DB.getPendingSales();
  res.json({ success: true, pendingSales: pending });
});

app.delete('/api/sales/pending/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'pos.sell') && !isDirectorOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Action non autorisée." });
  }
  let pending = DB.getPendingSales();
  const item = pending.find(p => p.id === req.params.id);
  if (!item) return res.status(404).json({ success: false, message: "Panier introuvable" });

  pending = pending.filter(p => p.id !== req.params.id);
  DB.savePendingSales(pending);

  DB.logAudit(authUser, "ANNULATION_PANIER", `Annulation du panier d'attente ${item.numero_ticket_attente}`, "VENTE");
  res.json({ success: true, message: "Panier supprimé" });
});

// Caissier: "Encaisser & Facturer" (Génère la Facture + Le Bon de Sortie Dépôt sécurisé)
app.post('/api/sales/checkout', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'pos.sell')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à encaisser une vente." });
  }
  const {
    pending_id,
    mode_reglement, // "especes", "momo", "orange_money", "virement", "cheque", "credit"
    montant_recu,
    momo_phone,
    transaction_ref,
    banque_nom,
    cheque_numero
  } = req.body;

  let pendingSales = DB.getPendingSales();
  const pending = pendingSales.find(p => p.id === pending_id);
  if (!pending) {
    return res.status(404).json({ success: false, message: "Panier en attente introuvable ou déjà encaissé" });
  }

  const sales = DB.getSales();
  const company = DB.getCompany();
  const products = DB.getProducts();
  const exitOrders = DB.getExitOrders();

  const total_ttc = pending.total_ttc;
  const montantRecu = Number(montant_recu) || total_ttc;
  const reliquat_monnaie = (mode_reglement === 'especes' && montantRecu > total_ttc) ? (montantRecu - total_ttc) : 0;

  // Invoice numbering
  const year = new Date().getFullYear();
  const invoiceNumber = generateUniqueInvoiceNumber(sales);
  const exitNumber = `BS-${year}-${String(exitOrders.length + 1).padStart(4, '0')}`;
  
  // Security code for warehouse pickup (anti-fraud: 6 digits)
  const pickupSecurityCode = Math.floor(100000 + Math.random() * 900000).toString();

  const nowISO = new Date().toISOString();

  // Create Sale record
  const sale = {
    id: "SALE-" + Date.now(),
    invoice_number: invoiceNumber,
    date: nowISO,
    vendeur_id: pending.vendeur_id,
    vendeur_name: pending.vendeur_name,
    vendeur_code: pending.vendeur_code || resolveUserAcronym(pending.vendeur_id || pending.vendeur_name),
    caissier_id: authUser ? authUser.id : "usr_caissier_1",
    caissier_name: authUser ? authUser.name : "Caissière Principale",
    caissier_code: resolveUserAcronym(authUser),
    client: pending.client,
    depot_id: pending.depot_id,
    items: pending.items,
    total_ht: pending.total_ht,
    remise_fcfa: pending.remise_fcfa,
    net_ht: pending.net_ht,
    tva_montant: pending.tva_montant,
    total_ttc: total_ttc,
    total_eur: Math.round((total_ttc / company.eur_rate) * 100) / 100,
    reglement: {
      mode: mode_reglement,
      montant_paye: total_ttc,
      montant_recu: montantRecu,
      reliquat_monnaie: reliquat_monnaie,
      momo_phone: momo_phone || "",
      transaction_ref: transaction_ref || "",
      banque_nom: banque_nom || "",
      cheque_numero: cheque_numero || ""
    },
    statut_paiement: "PAYE",
    bon_sortie_id: exitNumber,
    pickup_code: pickupSecurityCode
  };

  // Create Exit Order (Bon de Sortie / Enlèvement)
  const exitLines = pending.items.map(it => ({
    product_id: it.product_id,
    code: it.code,
    name: it.name,
    format: it.format || "",
    quantite_commandee: Number(it.quantite),
    quantite_deja_sortie: 0,
    quantite_restante: Number(it.quantite),
    unite: it.unite_vente || "carton"
  }));

  const exitOrder = {
    id: "EXIT-" + Date.now(),
    exit_number: exitNumber,
    invoice_id: sale.id,
    invoice_number: invoiceNumber,
    date_creation: nowISO,
    client: pending.client,
    depot_id: pending.depot_id,
    statut: "AUTORISE", // "AUTORISE", "SORTIE_PARTIELLE", "SOLDE"
    security_pickup_code: pickupSecurityCode,
    items: exitLines,
    passages_sorties: []
  };

  // Remove from pending
  pendingSales = pendingSales.filter(p => p.id !== pending_id);
  DB.savePendingSales(pendingSales);

  // Save Sale and Exit Order
  sales.push(sale);
  DB.saveSales(sales);

  exitOrders.push(exitOrder);
  DB.saveExitOrders(exitOrders);

  // Log in active cash session if available
  const cashSessions = DB.getCashSessions();
  const activeSession = cashSessions.find(s => s.statut === 'OUVERTE');
  if (activeSession) {
    if (!activeSession.encaissements_par_mode[mode_reglement]) {
      activeSession.encaissements_par_mode[mode_reglement] = 0;
    }
    activeSession.encaissements_par_mode[mode_reglement] += total_ttc;
    activeSession.total_encaissements += total_ttc;
    DB.saveCashSessions(cashSessions);
  }

  DB.logAudit(authUser, "ENCAISSEMENT_VENTE", `Facture ${invoiceNumber} encaissée (${mode_reglement.toUpperCase()}) : ${total_ttc.toLocaleString()} FCFA. Bon de sortie généré : ${exitNumber}`, "FINANCE");

  res.json({
    success: true,
    sale: sale,
    exitOrder: exitOrder,
    invoiceNumber: invoiceNumber,
    exitNumber: exitNumber,
    pickupCode: pickupSecurityCode
  });
});

// Vente Directe en Boutique (Quand le stock est disponible sur place)
app.post('/api/sales/direct', (req, res) => {
  const authUser = getAuthUser(req);
  const {
    client: rawClient,
    items,
    remise_globale_fcfa,
    mode_reglement,
    montant_recu,
    montant_paye_immediat,
    is_credit_sale,
    date_echeance,
    commercial_code,
    momo_phone,
    transaction_ref,
    observations,
    date_operation
  } = req.body;

  if (!items || !items.length) {
    return res.status(400).json({ success: false, message: "Le panier est vide" });
  }

  // Si l'acheteur est un Fournisseur ou un Commercial, l'ajouter automatiquement dans la liste des clients
  const { client, autoCreated: autoCreatedClient } = resolveOrAutoPromoteBuyerClient(rawClient, authUser);

  const products = DB.getProducts();
  const stockMovements = DB.getStockMovements();
  const sales = DB.getSales();
  const exitOrders = DB.getExitOrders();
  const company = DB.getCompany();
  const realNow = new Date();
  const todayUtcYmd = realNow.toISOString().slice(0, 10);
  const todayWatYmd = new Date(realNow.getTime() + 3600 * 1000).toISOString().slice(0, 10);
  const rawDateOp = typeof date_operation === 'string' ? date_operation.trim() : '';
  const hasValidDateOp = /^\d{4}-\d{2}-\d{2}$/.test(rawDateOp);
  const isBackdatedSale = hasValidDateOp && rawDateOp !== todayUtcYmd && rawDateOp !== todayWatYmd;
  const nowISO = isBackdatedSale
    ? new Date(`${rawDateOp}T12:00:00.000Z`).toISOString()
    : realNow.toISOString();

  // 1. Check articles existence, validate manual negotiated unit prices, and calculate stock split
  const tvaRatePct = company.tva_active ? (Number(company.tva_rate) || 19.25) : 0;
  const tvaFactor = 1 + (tvaRatePct / 100);
  let total_dispo_boutique = 0;
  let total_a_commander = 0;
  let gross_ttc = 0;
  const splitItems = [];

  // 1. RÈGLE MÉTIER PAR ARTICLE :
  // - Si stock boutique >= quantité demandée : tout l'article est servi du stock boutique.
  // - Si stock boutique < quantité demandée : on ne subdivise PAS cet article (pas de moitié stock / moitié usine),
  //   on commande 100% de la quantité demandée de cet article chez le fournisseur en laissant son stock boutique intact.
  for (const it of items) {
    const isService = Boolean(it.is_prestation || String(it.product_id || '').startsWith('SRV-'));
    const requestedQty = Number(it.quantite) || 0;
    if (requestedQty <= 0) {
      return res.status(400).json({ success: false, message: `Quantité invalide pour ${it.name || 'un article'}.` });
    }

    const rawUnitTtc = (it.prix_unitaire_ttc !== undefined && it.prix_unitaire_ttc !== '' && it.prix_unitaire_ttc !== null)
      ? Number(it.prix_unitaire_ttc)
      : (Number(it.prix_unitaire_ht) || 0) * tvaFactor;
    if (!rawUnitTtc || rawUnitTtc <= 0) {
      return res.status(400).json({ success: false, message: `Veuillez saisir un prix de vente final négocié (> 0 FCFA) pour « ${it.name || 'cet article'} ».` });
    }
    const unitTtc = Math.round(rawUnitTtc);
    const unitHt = company.tva_active ? Math.round(unitTtc / tvaFactor) : unitTtc;

    let dispo = requestedQty;
    let manquant = 0;
    if (!isService) {
      const prod = products.find(p => p.id === it.product_id);
      if (!prod) {
        return res.status(400).json({ success: false, message: `Article ${it.name} introuvable.` });
      }
      const currentStock = Math.max(0, Number(prod.stock_actuel) || 0);
      if (requestedQty > currentStock) {
        // Pas assez en stock pour cet article -> on commande toute sa quantité chez le fournisseur (stock boutique intact)
        dispo = 0;
        manquant = requestedQty;
      } else {
        dispo = requestedQty;
        manquant = 0;
      }
      total_dispo_boutique += dispo;
      total_a_commander += manquant;
    }

    const prodObj = isService ? null : products.find(p => p.id === it.product_id);
    const categoriesForSale = DB.getCategories ? DB.getCategories() : [];
    const isTileM2 = !isService && (
      it.is_tile_m2 === true ||
      (it.is_tile_m2 !== false && prodObj && isTileProductBackend(prodObj, categoriesForSale))
    );
    const m2PerCarton = isTileM2
      ? (Number(it.surface_par_carton_m2) > 0 ? Number(it.surface_par_carton_m2) : getProductM2PerCartonBackend(prodObj, categoriesForSale))
      : 1;
    const surfaceTotaleM2 = isTileM2 ? Math.round(requestedQty * m2PerCarton * 100) / 100 : null;
    const lineTotalTtc = Math.round(unitTtc * requestedQty * m2PerCarton);
    const lineTotalHt = Math.round(unitHt * requestedQty * m2PerCarton);
    gross_ttc += lineTotalTtc;

    const unitPurchase = isService ? 0 : (Number(it.prix_achat_unitaire) || Number(it.prix_achat_ht) || (prodObj ? (Number(prodObj.prix_achat_ht) || Number(prodObj.pump) || Number(prodObj.dernier_prix_achat) || 0) : 0));
    const defaultSupId = prodObj ? (prodObj.fournisseur_id || (Array.isArray(prodObj.supplier_ids) && prodObj.supplier_ids[0]) || '') : '';
    const itemDeliveryStatus = isService
      ? 'LIVRE'
      : (manquant > 0 ? 'COMMANDE' : 'LIVRE');

    const unitComm = Math.max(0, Math.round(Number(it.commission_unitaire_fcfa) || 0));
    const lineComm = Math.round(unitComm * requestedQty);

    const pcsPerCarton = isTileM2 ? (Number(it.pieces_par_carton) || Number(prodObj && prodObj.pieces_par_carton) || 0) : 0;
    const sellMode = (isTileM2 && it.sell_mode === 'piece' && pcsPerCarton > 1) ? 'piece' : 'carton';
    const qtyPieces = sellMode === 'piece' ? (Number(it.quantite_pieces) || Math.round(requestedQty * pcsPerCarton)) : null;

    splitItems.push({
      ...it,
      is_prestation: isService,
      is_tile_m2: isTileM2,
      pricing_unit: isTileM2 ? 'm2' : (it.unite_vente || (prodObj ? prodObj.unite_vente : 'unité')),
      surface_par_carton_m2: isTileM2 ? m2PerCarton : 1,
      pieces_par_carton: pcsPerCarton || undefined,
      sell_mode: isTileM2 ? sellMode : undefined,
      quantite_pieces: qtyPieces,
      surface_totale_m2: surfaceTotaleM2,
      prix_achat_unitaire: unitPurchase,
      cout_achat_total: Math.round(unitPurchase * requestedQty * m2PerCarton),
      prix_unitaire_ttc: unitTtc,
      prix_unitaire_ht: unitHt,
      total_ttc: lineTotalTtc,
      total_ht: lineTotalHt,
      commission_unitaire_fcfa: unitComm,
      commission_ligne_fcfa: lineComm,
      quantite_demandee: requestedQty,
      quantite_dispo: dispo,
      quantite_a_commander: manquant,
      statut_livraison: itemDeliveryStatus,
      supplier_id: defaultSupId,
      supplier_name: '',
      supplier_order_id: null,
      supplier_order_number: null,
      date_livraison: itemDeliveryStatus === 'LIVRE' ? nowISO : null
    });
  }

  // 2. Compute exact TTC-first totals (préserve au franc près le prix final négocié avec le client)
  const remise = Math.max(0, Math.round(Number(remise_globale_fcfa) || 0));
  const total_ttc = Math.max(0, Math.round(gross_ttc - remise));
  const net_ht = company.tva_active ? Math.round(total_ttc / tvaFactor) : total_ttc;
  const tva_montant = total_ttc - net_ht;
  const total_ht = company.tva_active ? Math.round(gross_ttc / tvaFactor) : Math.round(gross_ttc);

  // 3. Credit / Payment split logic
  const isCredit = Boolean(is_credit_sale || (montant_paye_immediat !== undefined && Number(montant_paye_immediat) < total_ttc));
  const montantPayeImmediat = isCredit 
    ? Math.min(total_ttc, Math.max(0, Number(montant_paye_immediat !== undefined ? montant_paye_immediat : montant_recu) || 0))
    : total_ttc;
  const montantCredit = isCredit ? Math.max(0, total_ttc - montantPayeImmediat) : 0;

  const montantRecu = Number(montant_recu) || montantPayeImmediat;
  const reliquat_monnaie = (mode_reglement === 'especes' && montantRecu > montantPayeImmediat) 
    ? (montantRecu - montantPayeImmediat) 
    : 0;

  // 4. Commercial / Apporteur / Client Parrain code lookup + Commission par article & quantité + Anti-Auto-Parrainage
  let commercialData = null;
  if (commercial_code && commercial_code.trim()) {
    const resolvedComm = resolveCommercialOrClientByCode(commercial_code, true);
    const comm = resolvedComm ? resolvedComm.commercial : null;
    if (comm && comm.statut !== 'inactif') {
      // Vérification stricte anti-auto-parrainage : un client-parrain ne peut pas utiliser son propre code sur son achat
      const buyerId = client && client.id ? String(client.id) : '';
      const buyerPhone = client && client.phone ? String(client.phone).replace(/\D/g, '') : '';
      const commPhone = comm.phone ? String(comm.phone).replace(/\D/g, '') : '';
      const sameClientId = Boolean(comm.client_id && buyerId && comm.client_id === buyerId);
      const samePhone = Boolean(comm.client_id && buyerPhone && buyerPhone.length >= 8 && buyerPhone === commPhone);
      if (sameClientId || samePhone) {
        return res.status(400).json({
          success: false,
          message: `Auto-parrainage interdit : "${comm.name}" ne peut pas utiliser son propre code promo (${comm.code_promo}) sur sa propre facture.`
        });
      }

      const commissionsParArticle = splitItems.map((si, idx) => ({
        item_index: idx,
        product_id: si.product_id || '',
        name: si.name || 'Article',
        quantite: Number(si.quantite) || 0,
        unite_vente: si.unite_vente || '',
        commission_unitaire_fcfa: Number(si.commission_unitaire_fcfa) || 0,
        commission_ligne_fcfa: Number(si.commission_ligne_fcfa) || 0
      }));
      const totalCommissionParArticle = commissionsParArticle.reduce((s, c) => s + (Number(c.commission_ligne_fcfa) || 0), 0);

      commercialData = {
        commercial_id: comm.id,
        commercial_code: comm.code_promo,
        commercial_name: comm.name,
        commercial_phone: comm.phone || '',
        commercial_client_id: comm.client_id || null,
        type_apporteur: comm.type_apporteur || 'ARTISAN_PRO',
        mode_calcul: 'PAR_ARTICLE',
        taux_commission: Number(comm.taux_commission) || 0,
        commissions_par_article: commissionsParArticle,
        montant_commission_fcfa: totalCommissionParArticle,
        statut_commission: 'A_PAYER'
      };
    }
  }

  // 5. Deduct stock for available items & generate movements
  const exitLines = [];
  const besoinsFournisseur = [];

  splitItems.forEach(it => {
    if (it.is_prestation) return;
    const prod = products.find(p => p.id === it.product_id);
    if (!prod) return;
    const dispo = it.quantite_dispo;
    const manquant = it.quantite_a_commander;

    if (dispo > 0) {
      prod.stock_actuel = Math.round(Math.max(0, (Number(prod.stock_actuel) || 0) - dispo) * 10000) / 10000;
      stockMovements.push({
        id: "MVT-VENTE-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
        date: nowISO,
        type: "SORTIE_VENTE_BOUTIQUE",
        product_id: prod.id,
        product_name: prod.name,
        quantite: -dispo,
        depot_id: resolveStorageLocation(req.body.depot_id, prod.depot_id),
        user_name: authUser ? authUser.name : "Employée Boutique",
        reference_document: "VENTE-DIRECTE",
        motif: `Vente directe boutique à ${client ? client.name : 'Client Comptoir'} (${dispo} servi(s))`
      });
    }

    if (manquant > 0) {
      besoinsFournisseur.push({
        product_id: prod.id,
        product_name: prod.name,
        quantite_manquante: manquant,
        unite: it.unite_vente || "pièce",
        client_nom: client ? client.name : "Client Comptoir",
        client_telephone: client ? client.phone : "",
        statut: "EN_ATTENTE_COMMANDE_FOURNISSEUR"
      });
    }

    exitLines.push({
      product_id: it.product_id,
      code: it.code,
      name: it.name,
      format: it.format || "",
      quantite_commandee: it.quantite_demandee,
      quantite_deja_sortie: dispo,
      quantite_restante: manquant,
      unite: it.unite_vente || "carton"
    });
  });

  // 6. Generate invoice & exit order
  const year = new Date(nowISO).getFullYear();
  const invoiceNumber = generateUniqueInvoiceNumber(sales);
  const exitNumber = `BS-${year}-${String(exitOrders.length + 1).padStart(4, '0')}`;
  const pickupSecurityCode = Math.floor(100000 + Math.random() * 900000).toString();

  const sale = {
    id: "SALE-" + Date.now(),
    invoice_number: invoiceNumber,
    date: nowISO,
    vendeur_id: authUser ? authUser.id : null,
    vendeur_name: authUser ? authUser.name : "Boutique",
    vendeur_code: resolveUserAcronym(authUser),
    caissier_id: authUser ? authUser.id : null,
    caissier_name: authUser ? authUser.name : "Boutique",
    caissier_code: resolveUserAcronym(authUser),
    client: client || { name: "Client Comptoir Particulier" },
    depot_id: resolveStorageLocation(req.body.depot_id),
    items: splitItems,
    total_ht: total_ht,
    remise_fcfa: remise,
    motif_remise: req.body.motif_remise || "",
    net_ht: net_ht,
    tva_montant: tva_montant,
    total_ttc: total_ttc,
    total_eur: Math.round((total_ttc / company.eur_rate) * 100) / 100,
    reglement: {
      mode: mode_reglement || "especes",
      montant_paye: montantPayeImmediat,
      montant_credit: montantCredit,
      date_echeance: date_echeance || "",
      montant_recu: montantRecu,
      reliquat_monnaie: reliquat_monnaie,
      momo_phone: momo_phone || "",
      transaction_ref: transaction_ref || ""
    },
    is_credit: isCredit,
    statut_paiement: isCredit ? (montantPayeImmediat > 0 ? "PARTIEL" : "NON_PAYE") : "PAYE",
    paiements_client: montantPayeImmediat > 0 ? [
      {
        numero: 1,
        date: nowISO,
        montant: montantPayeImmediat,
        mode: mode_reglement || "especes",
        reference_piece: transaction_ref || "",
        motif: isCredit ? "Avance initiale client" : "Règlement intégral",
        user_id: authUser ? authUser.id : null,
        user_name: authUser ? authUser.name : "Boutique",
        user_code: resolveUserAcronym(authUser)
      }
    ] : [],
    has_backorder: total_a_commander > 0,
    statut_livraison_global: total_a_commander > 0 ? "COMMANDE" : "LIVRE",
    total_dispo_boutique: total_dispo_boutique,
    total_a_commander: total_a_commander,
    besoins_fournisseur: besoinsFournisseur,
    supplier_orders: [],
    commercial: commercialData,
    bon_sortie_id: exitNumber,
    pickup_code: pickupSecurityCode,
    type_vente: isCredit ? "VENTE_CREDIT" : (total_a_commander > 0 ? "VENTE_MIXTE_STOCK_COMMANDE" : "VENTE_DIRECTE_COMPTOIR")
  };

  // Règle métier : dès qu'il manque du stock à la vente, les articles sont immédiatement considérés COMMANDÉS
  // et rattachés à la vente (source de vérité unique, zéro duplication d'articles).
  if (total_a_commander > 0) {
    initializeSaleSupplierOrdersOnCreate(sale, authUser, nowISO);
  }

  const exitOrder = {
    id: "EXIT-" + Date.now(),
    exit_number: exitNumber,
    invoice_id: sale.id,
    invoice_number: invoiceNumber,
    date_creation: nowISO,
    client: sale.client,
    depot_id: resolveStorageLocation(req.body.depot_id),
    statut: total_a_commander > 0 ? "PARTIEL" : "SOLDE",
    security_pickup_code: pickupSecurityCode,
    items: exitLines,
    passages_sorties: [
      {
        passage_numero: 1,
        date: nowISO,
        magasinier_name: authUser ? authUser.name : "Employée Boutique",
        chauffeur_nom: "Client en direct",
        vehicule_immatriculation: "Emporté sur place",
        type_engin: "Comptoir",
        observations: total_a_commander > 0 
          ? `Partiellement servi en boutique (${total_dispo_boutique} dispo). Reliquat (${total_a_commander}) à livrer à réception fournisseur.`
          : (observations || "Servi directement en boutique"),
        items: exitLines.map(l => ({ product_id: l.product_id, name: l.name, quantite: l.quantite_deja_sortie, unite: l.unite }))
      }
    ]
  };

  sales.push(sale);
  exitOrders.push(exitOrder);

  // If credit sale: save into client_credits and update client record
  if (isCredit && montantCredit > 0) {
    const clientCredits = DB.getClientCredits();
    const newCredit = {
      id: "CRED-" + Date.now(),
      type: "CREDIT_VENTE",
      sale_id: sale.id,
      invoice_number: invoiceNumber,
      client_id: client ? client.id : "cli_comptoir",
      client_name: client ? client.name : "Client Comptoir",
      client_phone: client ? client.phone : "",
      date_vente: nowISO,
      total_ttc: total_ttc,
      montant_avance: montantPayeImmediat,
      montant_credit_initial: montantCredit,
      montant_solde: 0,
      solde_restant_du: montantCredit,
      date_echeance: date_echeance || "",
      statut: "EN_COURS",
      observations: observations || "Vente à crédit accordée au comptoir",
      versements: montantPayeImmediat > 0 ? [
        {
          numero: 1,
          date: nowISO,
          montant: montantPayeImmediat,
          mode: mode_reglement || "especes",
          motif: "Acompte initial au comptoir"
        }
      ] : []
    };
    clientCredits.unshift(newCredit);
    DB.saveClientCredits(clientCredits);

    // Update client balance in clients.json
    if (client && client.id) {
      const clients = DB.getClients();
      const cli = clients.find(c => c.id === client.id);
      if (cli) {
        cli.encours_credit_fcfa = (Number(cli.encours_credit_fcfa) || 0) + montantCredit;
        cli.total_achats_fcfa = (Number(cli.total_achats_fcfa) || 0) + total_ttc;
        DB.saveClients(clients);
      }
    }
  }

  DB.saveProducts(products);
  DB.saveStockMovements(stockMovements);
  DB.saveSales(sales);
  DB.saveExitOrders(exitOrders);

  // Cash session tracking (only for immediately collected funds of TODAY — never pollute today's cash register with backdated sales)
  if (montantPayeImmediat > 0 && !isBackdatedSale) {
    const cashSessions = DB.getCashSessions();
    const activeSession = cashSessions.find(s => s.statut === 'OUVERTE');
    if (activeSession) {
      if (!activeSession.encaissements_par_mode[mode_reglement]) {
        activeSession.encaissements_par_mode[mode_reglement] = 0;
      }
      activeSession.encaissements_par_mode[mode_reglement] += montantPayeImmediat;
      activeSession.total_encaissements += montantPayeImmediat;
      DB.saveCashSessions(cashSessions);
    }
  }

  DB.logAudit(
    authUser,
    isCredit ? "VENTE_CREDIT_BOUTIQUE" : "VENTE_DIRECTE_BOUTIQUE",
    `Vente ${invoiceNumber} (${sale.type_vente})${isBackdatedSale ? ` [Date opération: ${rawDateOp}]` : ''} : Total ${total_ttc.toLocaleString()} FCFA (Encaissé: ${montantPayeImmediat.toLocaleString()} F, Crédit: ${montantCredit.toLocaleString()} F). ` +
    (total_a_commander > 0 ? `[Articles à commander: ${total_a_commander}]. ` : '') +
    (commercialData ? `[Apporteur: ${commercialData.commercial_name} - Commission: ${commercialData.montant_commission_fcfa.toLocaleString()} F]. ` : '') +
    `Client: ${sale.client.name}`,
    "VENTE"
  );

  res.json({
    success: true,
    sale: sale,
    exitOrder: exitOrder,
    invoiceNumber: invoiceNumber,
    exitNumber: exitNumber,
    is_credit: isCredit,
    has_backorder: total_a_commander > 0,
    commercial: commercialData,
    auto_created_client: autoCreatedClient || null
  });
});

// ==========================================
// 5.B COMMANDES AVEC ACOMPTE & APPROVISIONNEMENT FOURNISSEUR
// ==========================================
app.get('/api/orders', (req, res) => {
  const orders = DB.getCustomerOrders().reverse();
  res.json({ success: true, orders });
});

// Création d'une commande client avec acompte (fournisseur réappro)
app.post('/api/orders', (req, res) => {
  const authUser = getAuthUser(req);
  const {
    client,
    client_id,
    items,
    acompte_verse,
    acompte_mode,
    acompte_ref,
    momo_phone,
    supplier_id,
    delai_jours,
    observations,
    remise_globale_fcfa,
    motif_remise,
    type_commande = "COMMANDE_APPRO_FOURNISSEUR",
    commentaire
  } = req.body;

  if (!items || !items.length) {
    return res.status(400).json({ success: false, message: "La commande ne contient aucun article" });
  }

  const orders = DB.getCustomerOrders();
  const company = DB.getCompany();
  const suppliers = DB.getSuppliers();
  const clients = DB.getClients();
  const resolvedClient = client || clients.find(c => c.id === client_id) || { name: "Client Particulier", phone: momo_phone || "" };
  const nowISO = new Date().toISOString();

  let total_ht = 0;
  items.forEach(it => {
    total_ht += (Number(it.prix_unitaire_ht) * Number(it.quantite));
  });

  const remise = Number(remise_globale_fcfa) || 0;
  const net_ht = Math.max(0, total_ht - remise);
  const tva_montant = company.tva_active ? Math.round(net_ht * (company.tva_rate / 100)) : 0;
  const total_ttc = net_ht + tva_montant;

  const acompte = Number(acompte_verse) || 0;
  if (acompte <= 0) {
    return res.status(400).json({ success: false, message: "Un montant d'acompte initial doit être versé par le client." });
  }

  const solde_restant = Math.max(0, total_ttc - acompte);

  const year = new Date().getFullYear();
  const orderNumber = `CMD-${year}-${String(orders.length + 1).padStart(4, '0')}`;
  const suppObj = suppliers.find(s => s.id === supplier_id) || { name: "Fournisseur Partenaire" };

  const premierVersement = {
    id: "VERS-" + Date.now(),
    date: nowISO,
    numero_tranche: 1,
    montant: acompte,
    mode: acompte_mode || "especes",
    ref: acompte_ref || "",
    phone: momo_phone || "",
    encaisse_par: authUser ? authUser.name : "Employée Boutique",
    motif: type_commande === "PLAN_EPARGNE_MENSUALITES" ? "Acompte initial (Plan Mensualités)" : "Acompte commande fournisseur"
  };

  const newOrder = {
    id: "ORD-" + Date.now(),
    order_number: orderNumber,
    type_commande: type_commande, // "COMMANDE_APPRO_FOURNISSEUR" ou "PLAN_EPARGNE_MENSUALITES"
    date_commande: nowISO,
    delai_estime_jours: Number(delai_jours) || 3,
    client: resolvedClient,
    items: items,
    total_ht: total_ht,
    remise_globale_fcfa: remise,
    motif_remise: req.body.motif_remise || "",
    net_ht: net_ht,
    tva_montant: tva_montant,
    total_ttc: total_ttc,
    acompte_verse: acompte,
    cumul_versements: acompte,
    solde_restant: solde_restant,
    versements: [premierVersement],
    acompte_reglement: premierVersement,
    supplier: {
      id: supplier_id || "",
      name: suppObj.name
    },
    statut: type_commande === "PLAN_EPARGNE_MENSUALITES" 
      ? (solde_restant === 0 ? "SOLDE_COMPLET_PRET_A_ENLEVER" : "EN_COURS_DE_PAIEMENT_MENSUALITES")
      : "EN_ATTENTE_FOURNISSEUR",
    created_by: authUser ? authUser.name : "Employée Boutique",
    observations: observations || "",
    stock_comptabilise: false
  };

  orders.push(newOrder);
  DB.saveCustomerOrders(orders);

  // Record deposit into cash session
  const cashSessions = DB.getCashSessions();
  const activeSession = cashSessions.find(s => s.statut === 'OUVERTE');
  if (activeSession) {
    const m = acompte_mode || 'especes';
    if (!activeSession.encaissements_par_mode[m]) {
      activeSession.encaissements_par_mode[m] = 0;
    }
    activeSession.encaissements_par_mode[m] += acompte;
    activeSession.total_encaissements += acompte;
    DB.saveCashSessions(cashSessions);
  }

  DB.logAudit(
    authUser,
    "CREATION_COMMANDE_ACOMPTE",
    `Commande ${orderNumber} enregistrée : Acompte perçu de ${acompte.toLocaleString()} FCFA (${(acompte_mode || 'especes').toUpperCase()}) pour ${newOrder.client.name}. Solde dû : ${solde_restant.toLocaleString()} FCFA. Fournisseur : ${suppObj.name}`,
    "COMMANDE"
  );

  res.json({ success: true, order: newOrder });
});

// Enregistrement d'une nouvelle avance / mensualité pour un client (Plan d'épargne matériaux)
app.post('/api/orders/:id/add-installment', (req, res) => {
  const authUser = getAuthUser(req);
  const { montant, mode, ref, phone, observations } = req.body;

  const orders = DB.getCustomerOrders();
  const order = orders.find(o => o.id === req.params.id || o.order_number === req.params.id);
  if (!order) return res.status(404).json({ success: false, message: "Commande introuvable" });

  if (order.statut === 'LIVRE_ET_SOLDE') {
    return res.status(400).json({ success: false, message: "Cette commande est déjà intégralement payée et enlevée." });
  }

  const montantPaye = Number(montant) || 0;
  if (montantPaye <= 0) {
    return res.status(400).json({ success: false, message: "Veuillez renseigner un montant de versement valide." });
  }

  if (montantPaye > order.solde_restant) {
    return res.status(400).json({
      success: false,
      message: `Le versement (${montantPaye.toLocaleString()} F) dépasse le solde restant dû (${order.solde_restant.toLocaleString()} F).`
    });
  }

  const nowISO = new Date().toISOString();
  if (!order.versements) order.versements = [];

  const versement = {
    id: "VERS-" + Date.now(),
    date: nowISO,
    numero_tranche: order.versements.length + 1,
    montant: montantPaye,
    mode: mode || "especes",
    ref: ref || "",
    phone: phone || "",
    encaisse_par: authUser ? authUser.name : "Employée Boutique",
    motif: observations || `Mensualité / Avance tranche N°${order.versements.length + 1}`
  };

  order.versements.push(versement);
  order.cumul_versements = (order.cumul_versements || order.acompte_verse || 0) + montantPaye;
  order.solde_restant = Math.max(0, order.total_ttc - order.cumul_versements);

  // If fully paid, change status to READY FOR PICKUP!
  if (order.solde_restant === 0) {
    order.statut = "SOLDE_COMPLET_PRET_A_ENLEVER";
  }

  DB.saveCustomerOrders(orders);

  // Add to cash session
  const cashSessions = DB.getCashSessions();
  const activeSession = cashSessions.find(s => s.statut === 'OUVERTE');
  if (activeSession) {
    const m = mode || 'especes';
    if (!activeSession.encaissements_par_mode[m]) {
      activeSession.encaissements_par_mode[m] = 0;
    }
    activeSession.encaissements_par_mode[m] += montantPaye;
    activeSession.total_encaissements += montantPaye;
    DB.saveCashSessions(cashSessions);
  }

  DB.logAudit(
    authUser,
    "VERSEMENT_MENSUALITE",
    `Avance de ${montantPaye.toLocaleString()} FCFA (${(mode || 'especes').toUpperCase()}) enregistrée pour ${order.order_number} (${order.client.name}). Nouveau solde restant : ${order.solde_restant.toLocaleString()} FCFA.`,
    "FINANCE"
  );

  res.json({
    success: true,
    order: order,
    versement: versement,
    isFullySettled: order.solde_restant === 0
  });
});

// Étape 2 : Le fournisseur livre le stock à la boutique (Comptabilisation en stock chez nous)
app.post('/api/orders/:id/receive-supplier', (req, res) => {
  const authUser = getAuthUser(req);
  const { bl_fournisseur_ref, observations } = req.body;

  const orders = DB.getCustomerOrders();
  const order = orders.find(o => o.id === req.params.id || o.order_number === req.params.id);
  if (!order) return res.status(404).json({ success: false, message: "Commande introuvable" });

  if (order.stock_comptabilise) {
    return res.status(400).json({ success: false, message: "Cette commande a déjà été réceptionnée du fournisseur." });
  }

  if (order.statut !== 'EN_ATTENTE_FOURNISSEUR' && order.type_commande !== 'PLAN_EPARGNE_MENSUALITES') {
    return res.status(400).json({ success: false, message: "Cette commande n'est pas en attente fournisseur." });
  }

  const products = DB.getProducts();
  const stockMovements = DB.getStockMovements();
  const nowISO = new Date().toISOString();

  // Add stock to boutique
  order.items.forEach(it => {
    const prod = products.find(p => p.id === it.product_id);
    const qty = Number(it.quantite);
    if (prod) {
      prod.stock_actuel += qty;
    }

    stockMovements.push({
      id: "MVT-APPRO-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
      date: nowISO,
      type: "ENTREE_APPRO_COMMANDE_FOURNISSEUR",
      product_id: it.product_id,
      product_name: it.name,
      quantite: qty,
      depot_id: resolveStorageLocation(req.body.depot_id, prod ? prod.depot_id : ''),
      user_name: authUser ? authUser.name : "Employée Boutique",
      reference_document: order.order_number,
      motif: `Réception livraison fournisseur (${order.supplier.name}) pour commande ${order.order_number}. BL Fourn: ${bl_fournisseur_ref || 'N/A'}`
    });
  });

  if (order.type_commande === 'PLAN_EPARGNE_MENSUALITES') {
    order.statut = order.solde_restant === 0 ? "SOLDE_COMPLET_PRET_A_ENLEVER" : "RECU_EN_BOUTIQUE_ATTENTE_SOLDE";
  } else {
    order.statut = "RECU_EN_BOUTIQUE";
  }
  order.stock_comptabilise = true;
  order.date_reception_boutique = nowISO;
  order.bl_fournisseur_ref = bl_fournisseur_ref || "";
  order.reception_par = authUser ? authUser.name : "Employée Boutique";

  DB.saveCustomerOrders(orders);
  DB.saveProducts(products);
  DB.saveStockMovements(stockMovements);

  DB.logAudit(
    authUser,
    "RECEPTION_FOURNISSEUR_BOUTIQUE",
    `Stock reçu du fournisseur (${order.supplier.name}) et comptabilisé en boutique pour ${order.order_number} (${order.client.name}). Prêt pour livraison client.`,
    "STOCK"
  );

  res.json({ success: true, order });
});

// Étape 3 : Livraison finale au client & Encaissement du Solde
app.post('/api/orders/:id/deliver-client', (req, res) => {
  const authUser = getAuthUser(req);
  const { mode_reglement_solde, solde_ref, observations } = req.body;

  const orders = DB.getCustomerOrders();
  const order = orders.find(o => o.id === req.params.id || o.order_number === req.params.id);
  if (!order) return res.status(404).json({ success: false, message: "Commande introuvable" });

  const isLayaway = order.type_commande === 'PLAN_EPARGNE_MENSUALITES';
  if (isLayaway) {
    // Si solde restant > 0, vérifier si le client paie le reliquat tout de suite
    if (order.solde_restant > 0) {
      const montantPayeSolde = Number(req.body.montant_solde_recu) || 0;
      if (montantPayeSolde < order.solde_restant && !req.body.solde_regle_complet) {
        return res.status(400).json({
          success: false,
          message: `SORTIE REFUSÉE ! Cette commande est en plan d'avances échelonnées (mensualités). Le client doit solder l'intégralité (${order.solde_restant.toLocaleString()} FCFA) avant de pouvoir récupérer sa marchandise.`
        });
      }
    }
  } else {
    if (order.statut !== 'RECU_EN_BOUTIQUE') {
      return res.status(400).json({ success: false, message: "La marchandise n'est pas encore réceptionnée du fournisseur à la boutique !" });
    }
  }

  const products = DB.getProducts();
  const stockMovements = DB.getStockMovements();
  const sales = DB.getSales();
  const exitOrders = DB.getExitOrders();
  const company = DB.getCompany();
  const nowISO = new Date().toISOString();

  // Deduct stock for final delivery
  order.items.forEach(it => {
    const prod = products.find(p => p.id === it.product_id);
    const qty = Number(it.quantite);
    if (prod) {
      prod.stock_actuel = Math.max(0, prod.stock_actuel - qty);
    }

    stockMovements.push({
      id: "MVT-LIVR-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
      date: nowISO,
      type: "SORTIE_LIVRAISON_CLIENT",
      product_id: it.product_id,
      product_name: it.name,
      quantite: -qty,
      depot_id: resolveStorageLocation(req.body.depot_id, prod ? prod.depot_id : ''),
      user_name: authUser ? authUser.name : "Employée Boutique",
      reference_document: order.order_number,
      motif: `Livraison définitive commande ${order.order_number} à ${order.client.name}`
    });
  });

  const year = new Date().getFullYear();
  const invoiceNumber = generateUniqueInvoiceNumber(sales);
  const exitNumber = `BS-${year}-${String(exitOrders.length + 1).padStart(4, '0')}`;

  // Record Sale
  const finalSale = {
    id: "SALE-ORD-" + Date.now(),
    invoice_number: invoiceNumber,
    commande_id: order.order_number,
    date: nowISO,
    vendeur_name: order.created_by,
    vendeur_code: order.vendeur_code || resolveUserAcronym(order.created_by || authUser),
    caissier_id: authUser ? authUser.id : null,
    caissier_name: authUser ? authUser.name : "Boutique",
    caissier_code: resolveUserAcronym(authUser),
    client: order.client,
    depot_id: resolveStorageLocation(req.body.depot_id),
    items: order.items,
    total_ht: order.total_ht,
    tva_montant: order.tva_montant,
    total_ttc: order.total_ttc,
    total_eur: Math.round((order.total_ttc / company.eur_rate) * 100) / 100,
    acompte_deja_paye: order.acompte_verse,
    solde_paye: order.solde_restant,
    reglement: {
      mode: mode_reglement_solde || "especes",
      transaction_ref: solde_ref || ""
    },
    statut_paiement: "SOLDE_INTEGRAL",
    bon_sortie_id: exitNumber,
    type_vente: "COMMANDE_SUR_APPROVISIONNEMENT"
  };
  sales.push(finalSale);

  // Record Exit Order
  const exitOrder = {
    id: "EXIT-ORD-" + Date.now(),
    exit_number: exitNumber,
    invoice_number: invoiceNumber,
    commande_number: order.order_number,
    date_creation: nowISO,
    client: order.client,
    depot_id: resolveStorageLocation(req.body.depot_id),
    statut: "SOLDE",
    security_pickup_code: "LIVRE",
    items: order.items.map(it => ({
      product_id: it.product_id,
      code: it.code || "",
      name: it.name,
      quantite_commandee: it.quantite,
      quantite_deja_sortie: it.quantite,
      quantite_restante: 0,
      unite: it.unite_vente || "carton"
    })),
    passages_sorties: [
      {
        passage_numero: 1,
        date: nowISO,
        magasinier_name: authUser ? authUser.name : "Employée Boutique",
        chauffeur_nom: "Client / Livré",
        vehicule_immatriculation: "Remis au client",
        items: order.items.map(it => ({ name: it.name, quantite: it.quantite, unite: it.unite_vente || "carton" }))
      }
    ]
  };
  exitOrders.push(exitOrder);

  // Record balance payment in cash session
  if (order.solde_restant > 0) {
    const cashSessions = DB.getCashSessions();
    const activeSession = cashSessions.find(s => s.statut === 'OUVERTE');
    if (activeSession) {
      const m = mode_reglement_solde || 'especes';
      if (!activeSession.encaissements_par_mode[m]) {
        activeSession.encaissements_par_mode[m] = 0;
      }
      activeSession.encaissements_par_mode[m] += order.solde_restant;
      activeSession.total_encaissements += order.solde_restant;
      DB.saveCashSessions(cashSessions);
    }

    if (!order.versements) order.versements = [];
    order.versements.push({
      id: "VERS-" + Date.now(),
      date: nowISO,
      numero_tranche: order.versements.length + 1,
      montant: order.solde_restant,
      mode: mode_reglement_solde || "especes",
      ref: solde_ref || "",
      encaisse_par: authUser ? authUser.name : "Employée Boutique",
      motif: "Règlement solde final à l'enlèvement"
    });
    order.cumul_versements = (order.cumul_versements || 0) + order.solde_restant;
    order.solde_restant = 0;
  }

  // Update order
  order.statut = "LIVRE_ET_SOLDE";
  order.date_livraison_client = nowISO;
  order.facture_numero = invoiceNumber;
  order.bon_sortie_numero = exitNumber;
  order.solde_reglement = {
    mode: mode_reglement_solde || "especes",
    ref: solde_ref || "",
    date: nowISO
  };

  DB.saveCustomerOrders(orders);
  DB.saveProducts(products);
  DB.saveStockMovements(stockMovements);
  DB.saveSales(sales);
  DB.saveExitOrders(exitOrders);

  DB.logAudit(
    authUser,
    "LIVRAISON_COMMANDE_CLIENT",
    `Commande ${order.order_number} livrée au client ${order.client.name}. Solde de ${order.solde_restant.toLocaleString()} FCFA encaissé. Facture ${invoiceNumber} et Bon de Sortie ${exitNumber} édités.`,
    "VENTE"
  );

  res.json({
    success: true,
    order,
    invoiceNumber,
    exitNumber
  });
});

// ============================================================================
// SOURCE DE VÉRITÉ UNIQUE : COMMANDES FOURNISSEURS RATTACHÉES À LA VENTE
// Les quantités, prix d'achat unitaires et statuts vivent UNIQUEMENT dans sale.items[].
// sale.supplier_orders[] ne stocke que les pointeurs (item_indices) + fournisseur + transport + avances.
// ============================================================================
function materializeSaleSupplierOrders(sale) {
  if (!sale || !Array.isArray(sale.supplier_orders) || sale.supplier_orders.length === 0) return [];
  const items = Array.isArray(sale.items) ? sale.items : [];
  return sale.supplier_orders.map((ord) => {
    const indices = Array.isArray(ord.item_indices)
      ? ord.item_indices.map(Number).filter(i => !isNaN(i) && i >= 0 && i < items.length)
      : [];
    const articles = indices.map((i) => {
      const it = items[i];
      const qty = Number(it.quantite) || Number(it.quantite_demandee) || 0;
      const isTileM2 = it.is_tile_m2 === true;
      const m2F = isTileM2 ? (Number(it.surface_par_carton_m2) > 0 ? Number(it.surface_par_carton_m2) : getStoredItemM2FactorBackend(it)) : 1;
      const unitBuy = Math.max(0, Number(it.prix_achat_unitaire) || Number(it.prix_achat_ht) || 0);
      const lineTotal = Math.round(qty * m2F * unitBuy);
      return {
        item_index: i,
        product_id: it.product_id || '',
        name: it.name || 'Article',
        code: it.code || '',
        format: it.format || '',
        unite: it.unite_vente || '',
        is_tile_m2: isTileM2,
        surface_par_carton_m2: m2F,
        surface_totale_m2: isTileM2 ? Math.round(qty * m2F * 100) / 100 : null,
        quantite: qty,
        prix_achat_unitaire: unitBuy,
        prix_vente_unitaire: Number(it.prix_unitaire_ttc) || 0,
        total_achat: lineTotal
      };
    });
    const totalHt = articles.reduce((sum, a) => sum + (Number(a.total_achat) || 0), 0);
    const fraisTransport = Math.max(0, Math.round(Number(ord.frais_transport) || 0));
    const pays = Array.isArray(ord.paiements_fournisseur) ? ord.paiements_fournisseur : [];
    const advancePaid = pays.length > 0
      ? pays.reduce((sum, p) => sum + Math.round(Number(p.montant) || 0), 0)
      : Math.max(0, Math.round(Number(ord.montant_avance_verse) || 0));
    const allDelivered = indices.length > 0 && indices.every(i => String(items[i].statut_livraison || '').toUpperCase() === 'LIVRE');
    const isSaleDelivered = String(sale.statut_livraison_global || '').toUpperCase() === 'LIVRE';
    const closed = allDelivered || isSaleDelivered;

    return {
      id: ord.id,
      order_number: ord.order_number || ord.id,
      embedded_in_sale: true,
      sale_id: sale.id,
      invoice_number: sale.invoice_number || sale.id,
      client_id: sale.client ? (sale.client.id || '') : '',
      client_name: sale.client ? (sale.client.name || 'Client') : 'Client',
      client_phone: sale.client ? (sale.client.phone || '') : '',
      supplier_id: ord.supplier_id || '',
      supplier_name: ord.supplier_name || 'Fournisseur à préciser',
      item_indices: indices,
      date_commande: ord.date_commande || sale.date,
      statut: closed ? 'RECU' : 'COMMANDE',
      statut_livraison_client: closed ? 'LIVRE_CLOTURE' : 'EN_ATTENTE',
      cloture: closed,
      motif: ord.motif || `Commande client ${sale.client ? sale.client.name : ''} (${sale.invoice_number || sale.id})`,
      articles,
      total_ht: totalHt,
      frais_transport: fraisTransport,
      total_cout_avec_transport: totalHt + fraisTransport,
      montant_avance_verse: advancePaid,
      paiements_fournisseur: pays,
      livraison_prevue: ord.livraison_prevue || '',
      cree_par: ord.cree_par || sale.vendeur_name || 'Boutique',
      cree_par_id: ord.cree_par_id || sale.vendeur_id || null,
      cree_par_code: ord.cree_par_code || sale.vendeur_code || ''
    };
  });
}

function getUnifiedSupplierOrders(salesOverride = null) {
  const sales = Array.isArray(salesOverride) ? salesOverride : (DB.getSales() || []);
  const legacyOrders = DB.getSupplierOrders ? (DB.getSupplierOrders() || []) : [];
  const salesById = new Map(sales.map(s => [s.id, s]));
  const salesWithEmbedded = new Set();
  const embeddedOrderIds = new Set();
  const result = [];

  sales.forEach(s => {
    if (Array.isArray(s.supplier_orders) && s.supplier_orders.length > 0) {
      salesWithEmbedded.add(s.id);
      materializeSaleSupplierOrders(s).forEach(mo => {
        embeddedOrderIds.add(mo.id);
        result.push(mo);
      });
    }
  });

  legacyOrders.forEach(o => {
    if (!o || o.statut === 'ANNULE' || o.linked_sale_cancelled) return;
    if (embeddedOrderIds.has(o.id)) return;
    if (o.sale_id && salesWithEmbedded.has(o.sale_id)) return;
    if (o.sale_id && !salesById.has(o.sale_id)) return; // Ne jamais exposer une commande orpheline de vente supprimée
    result.push(o);
  });

  return result;
}

function initializeSaleSupplierOrdersOnCreate(sale, authUser, nowISO) {
  const items = Array.isArray(sale.items) ? sale.items : [];
  const suppliers = DB.getSuppliers ? (DB.getSuppliers() || []) : [];
  const grouped = new Map();

  items.forEach((it, idx) => {
    if (it.is_prestation || Number(it.quantite_a_commander || 0) <= 0) return;
    it.statut_livraison = 'COMMANDE';
    const supId = String(it.supplier_id || '').trim() || 'UNASSIGNED';
    const supRec = suppliers.find(s => s.id === supId);
    const supName = (it.supplier_name && String(it.supplier_name).trim()) || (supRec ? supRec.name : 'Fournisseur à préciser');
    if (!grouped.has(supId)) {
      grouped.set(supId, {
        supplier_id: supId === 'UNASSIGNED' ? '' : supId,
        supplier_name: supName,
        item_indices: []
      });
    }
    grouped.get(supId).item_indices.push(idx);
  });

  if (grouped.size === 0) return;

  const existingCount = getUnifiedSupplierOrders().length;
  const dt = new Date(nowISO || Date.now());
  const year = dt.getFullYear();
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const embedded = [];
  let seq = 0;

  grouped.forEach((g) => {
    seq++;
    const orderId = `SF-${Date.now()}-${seq}`;
    const orderNum = `CMD-FOURN-${year}${month}-${String(existingCount + seq).padStart(3, '0')}`;
    embedded.push({
      id: orderId,
      order_number: orderNum,
      supplier_id: g.supplier_id,
      supplier_name: g.supplier_name,
      item_indices: g.item_indices,
      date_commande: nowISO,
      frais_transport: 0,
      montant_avance_verse: 0,
      paiements_fournisseur: [],
      livraison_prevue: '',
      motif: `Commande client ${sale.client ? sale.client.name : ''} (${sale.invoice_number})`,
      cree_par: authUser ? authUser.name : 'Boutique',
      cree_par_id: authUser ? authUser.id : null,
      cree_par_code: resolveUserAcronym(authUser)
    });
    g.item_indices.forEach(i => {
      items[i].supplier_id = g.supplier_id;
      items[i].supplier_name = g.supplier_name;
      items[i].supplier_order_id = orderId;
      items[i].supplier_order_number = orderNum;
      items[i].statut_livraison = 'COMMANDE';
    });
  });

  sale.supplier_orders = embedded;
  if (Array.isArray(sale.besoins_fournisseur)) {
    sale.besoins_fournisseur.forEach(b => {
      const matched = embedded.find(o => o.item_indices.some(i => items[i] && items[i].product_id === b.product_id));
      b.statut = 'COMMANDE_CHEZ_FOURNISSEUR';
      if (matched) {
        b.supplier_order_id = matched.id;
        b.fournisseur_cmd_id = matched.order_number;
        b.supplier_name = matched.supplier_name;
      }
    });
  }
}

function recomputeSaleDeliveryState(sale) {
  if (!sale || !Array.isArray(sale.items)) return sale;
  let delivered = 0;
  let ordered = 0;
  sale.items.forEach(it => {
    if (!it.statut_livraison) {
      it.statut_livraison = (it.is_prestation || Number(it.quantite_a_commander || 0) === 0) ? 'LIVRE' : 'COMMANDE';
    }
    const st = String(it.statut_livraison).toUpperCase();
    if (st === 'LIVRE') {
      delivered++;
    } else {
      // Tout article non encore livré est unifié sous le statut unique COMMANDÉ
      if (st === 'A_COMMANDER') it.statut_livraison = 'COMMANDE';
      ordered++;
    }
  });
  const total = sale.items.length;
  if (total === 0 || delivered === total) {
    sale.statut_livraison_global = 'LIVRE';
    sale.has_backorder = false;
  } else {
    sale.statut_livraison_global = 'COMMANDE';
    sale.has_backorder = true;
  }
  return sale;
}

app.get('/api/sales', (req, res) => {
  const authUser = getAuthUser(req);
  if (authUser && authUser.role === 'commercial') {
    return res.status(403).json({ success: false, message: "Accès non autorisé aux ventes globales" });
  }
  const sales = DB.getSales().reverse();
  res.json({ success: true, sales });
});

app.get('/api/sales/:id', (req, res) => {
  const sales = DB.getSales();
  const sale = sales.find(s => s.id === req.params.id || s.invoice_number === req.params.id);
  if (!sale) return res.status(404).json({ success: false, message: "Facture introuvable" });
  const supplierOrders = getUnifiedSupplierOrders(sales).filter(o => o.sale_id === sale.id || o.invoice_number === sale.invoice_number);
  res.json({ success: true, sale, linked_supplier_orders: supplierOrders });
});

// Enregistrement / mise à jour des infos fournisseur (fournisseur, transport, avance, date prévue, notes)
// directement sur la Vente (source de vérité unique — ne modifie PAS le prix d'achat côté employé)
app.post('/api/sales/:id/dispatch-supplier-orders', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'orders.manage') && !userHasPermission(authUser, 'pos.sell')) {
    return res.status(403).json({ success: false, message: "Accès non autorisé pour enregistrer une commande fournisseur." });
  }
  const sales = DB.getSales();
  const saleIdx = sales.findIndex(s => s.id === req.params.id || s.invoice_number === req.params.id);
  if (saleIdx === -1) return res.status(404).json({ success: false, message: "Vente introuvable." });

  const sale = sales[saleIdx];
  const assignments = Array.isArray(req.body && req.body.assignments) ? req.body.assignments : [];
  const supplierAdvances = (req.body && req.body.supplier_advances && typeof req.body.supplier_advances === 'object')
    ? req.body.supplier_advances
    : {};
  const supplierTransports = (req.body && req.body.supplier_transports && typeof req.body.supplier_transports === 'object')
    ? req.body.supplier_transports
    : {};
  const globalTransport = Math.max(0, Math.round(Number(req.body && req.body.frais_transport) || 0));
  const livraisonPrevue = (req.body && req.body.livraison_prevue) ? String(req.body.livraison_prevue).trim() : '';
  const globalNotes = (req.body && req.body.notes) ? String(req.body.notes).trim() : '';

  if (assignments.length === 0) {
    return res.status(400).json({ success: false, message: "Veuillez sélectionner au moins un article à commander." });
  }

  const suppliers = DB.getSuppliers();
  const existingEmbedded = Array.isArray(sale.supplier_orders) ? sale.supplier_orders : [];
  const baseOrderCount = getUnifiedSupplierOrders(sales).length;
  const nowISO = new Date().toISOString();
  const year = new Date().getFullYear();
  const month = String(new Date().getMonth() + 1).padStart(2, '0');

  // Regrouper les indices d'articles par fournisseur choisi (sans dupliquer ni modifier prix_achat_unitaire)
  const grouped = new Map();
  const assignedIndices = new Set();

  assignments.forEach((a) => {
    let idx = Number(a.item_index);
    if (isNaN(idx) || !sale.items || !sale.items[idx]) {
      idx = (sale.items || []).findIndex(it => it.product_id === a.product_id);
    }
    if (idx < 0 || !sale.items || !sale.items[idx]) return;
    assignedIndices.add(idx);

    const supId = String(a.supplier_id || '').trim() || 'UNASSIGNED';
    const supRec = suppliers.find(s => s.id === supId);
    const supName = (a.supplier_name && String(a.supplier_name).trim()) || (supRec ? supRec.name : 'Fournisseur Usine');
    if (!grouped.has(supId)) {
      grouped.set(supId, { supplier_id: supId === 'UNASSIGNED' ? '' : supId, supplier_name: supName, key: supId, item_indices: [] });
    }
    if (!grouped.get(supId).item_indices.includes(idx)) {
      grouped.get(supId).item_indices.push(idx);
    }
  });

  if (grouped.size === 0) {
    return res.status(400).json({ success: false, message: "Aucun article valide trouvé dans la vente." });
  }

  // Conserver les commandes embarquées existantes dont aucun article n'est réassigné
  const keptEmbedded = existingEmbedded
    .map(ord => ({
      ...ord,
      item_indices: (ord.item_indices || []).filter(i => !assignedIndices.has(Number(i)))
    }))
    .filter(ord => ord.item_indices.length > 0);

  let seqOffset = 0;
  const updatedOrders = [];

  grouped.forEach((group) => {
    seqOffset++;
    // Réutiliser un n° de commande existant de cette vente si disponible
    const reusable = existingEmbedded.find(o =>
      (o.supplier_id && o.supplier_id === group.supplier_id) ||
      (o.item_indices || []).some(i => group.item_indices.includes(Number(i)))
    );
    const orderId = (reusable && !keptEmbedded.some(k => k.id === reusable.id))
      ? reusable.id
      : `SF-${Date.now()}-${seqOffset}`;
    const numCmd = (reusable && !keptEmbedded.some(k => k.id === reusable.id) && reusable.order_number)
      ? reusable.order_number
      : `CMD-FOURN-${year}${month}-${String(baseOrderCount + seqOffset).padStart(3, '0')}`;

    const rawAdvance = supplierAdvances[group.key] !== undefined
      ? Number(supplierAdvances[group.key])
      : (supplierAdvances[group.supplier_id] !== undefined ? Number(supplierAdvances[group.supplier_id]) : 0);
    const advancePaid = Math.max(0, Math.round(isNaN(rawAdvance) ? 0 : rawAdvance));

    const rawTransport = supplierTransports[group.key] !== undefined
      ? Number(supplierTransports[group.key])
      : (supplierTransports[group.supplier_id] !== undefined
        ? Number(supplierTransports[group.supplier_id])
        : (seqOffset === 1 ? globalTransport : 0));
    const fraisTransport = Math.max(0, Math.round(isNaN(rawTransport) ? 0 : rawTransport));

    const orderEntry = {
      id: orderId,
      order_number: numCmd,
      supplier_id: group.supplier_id,
      supplier_name: group.supplier_name,
      item_indices: group.item_indices,
      date_commande: (reusable && reusable.date_commande) || sale.date || nowISO,
      frais_transport: fraisTransport,
      montant_avance_verse: advancePaid,
      paiements_fournisseur: advancePaid > 0 ? [{
        numero: 1,
        date: nowISO,
        montant: advancePaid,
        mode: (sale.reglement && sale.reglement.mode) || 'especes',
        motif: `Avance reversée au fournisseur (${sale.invoice_number})`,
        user_id: authUser ? authUser.id : null,
        user_name: authUser ? authUser.name : 'Boutique'
      }] : [],
      livraison_prevue: livraisonPrevue,
      motif: globalNotes || `Commande client ${sale.client ? sale.client.name : ''} (${sale.invoice_number})`,
      cree_par: authUser ? authUser.name : 'Boutique',
      cree_par_id: authUser ? authUser.id : null,
      cree_par_code: resolveUserAcronym(authUser)
    };

    keptEmbedded.push(orderEntry);
    updatedOrders.push(orderEntry);

    group.item_indices.forEach((i) => {
      const targetItem = sale.items[i];
      if (!targetItem) return;
      targetItem.statut_livraison = 'COMMANDE';
      targetItem.supplier_id = group.supplier_id;
      targetItem.supplier_name = group.supplier_name;
      targetItem.supplier_order_id = orderId;
      targetItem.supplier_order_number = numCmd;
      if (Array.isArray(sale.besoins_fournisseur)) {
        sale.besoins_fournisseur.forEach(b => {
          if (b.product_id === targetItem.product_id) {
            b.statut = 'COMMANDE_CHEZ_FOURNISSEUR';
            b.fournisseur_cmd_id = numCmd;
            b.supplier_order_id = orderId;
            b.supplier_name = group.supplier_name;
          }
        });
      }
    });
  });

  sale.supplier_orders = keptEmbedded;
  recomputeSaleDeliveryState(sale);
  sales[saleIdx] = sale;
  DB.saveSales(sales);

  // Nettoyer toute ancienne commande legacy liée à cette vente pour garantir zéro doublon
  const legacyOrders = DB.getSupplierOrders ? (DB.getSupplierOrders() || []) : [];
  const cleanedLegacy = legacyOrders.filter(o => o.sale_id !== sale.id);
  if (cleanedLegacy.length !== legacyOrders.length) {
    DB.saveSupplierOrders(cleanedLegacy);
  }

  const materialized = materializeSaleSupplierOrders(sale);
  DB.logAudit(
    authUser,
    'COMMANDE_FOURNISSEUR_VENTE',
    `Commande(s) rattachée(s) à ${sale.invoice_number} (${sale.client ? sale.client.name : ''}) : ${materialized.map(o => `${o.order_number} ${o.supplier_name} [Transport: ${o.frais_transport.toLocaleString()} F, Avance: ${o.montant_avance_verse.toLocaleString()} F]`).join(' ; ')}`,
    'VENTE'
  );

  res.json({
    success: true,
    created_orders: materialized,
    sale,
    message: `Commande fournisseur enregistrée — Vente ${sale.invoice_number} en statut COMMANDÉ.`
  });
});

// Mise à jour livraison par article (individuel, sélection multiple ou clôture complète)
app.put('/api/sales/:id/delivery', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'orders.manage') && !userHasPermission(authUser, 'pos.sell')) {
    return res.status(403).json({ success: false, message: "Accès non autorisé pour mettre à jour la livraison." });
  }
  const sales = DB.getSales();
  const saleIdx = sales.findIndex(s => s.id === req.params.id || s.invoice_number === req.params.id);
  if (saleIdx === -1) return res.status(404).json({ success: false, message: "Vente introuvable." });

  const sale = sales[saleIdx];
  const { item_indices = 'all', statut = 'LIVRE' } = req.body || {};
  const allowed = ['A_COMMANDER', 'COMMANDE', 'PRET_A_LIVRER', 'LIVRE'];
  const nextStatus = String(statut || 'LIVRE').toUpperCase();
  if (!allowed.includes(nextStatus)) {
    return res.status(400).json({ success: false, message: "Statut de livraison invalide." });
  }

  const nowISO = new Date().toISOString();
  const targetIndices = item_indices === 'all'
    ? (sale.items || []).map((_, i) => i)
    : (Array.isArray(item_indices) ? item_indices.map(Number).filter(n => !isNaN(n)) : []);

  if (targetIndices.length === 0) {
    return res.status(400).json({ success: false, message: "Aucun article sélectionné." });
  }

  const touchedProductIds = new Set();
  const touchedOrderIds = new Set();

  targetIndices.forEach((i) => {
    const it = sale.items && sale.items[i];
    if (!it) return;
    it.statut_livraison = nextStatus;
    if (nextStatus === 'LIVRE') {
      it.date_livraison = nowISO;
      it.livre_par = authUser ? authUser.name : 'Boutique';
      it.quantite_dispo = Number(it.quantite) || Number(it.quantite_demandee) || 0;
      it.quantite_a_commander = 0;
    } else if (nextStatus === 'PRET_A_LIVRER') {
      it.date_pret = nowISO;
    }
    if (it.product_id) touchedProductIds.add(it.product_id);
    if (it.supplier_order_id) touchedOrderIds.add(it.supplier_order_id);
  });

  if (Array.isArray(sale.besoins_fournisseur)) {
    sale.besoins_fournisseur.forEach(b => {
      if (touchedProductIds.has(b.product_id)) {
        if (nextStatus === 'LIVRE') b.statut = 'LIVRE';
        else if (nextStatus === 'PRET_A_LIVRER') b.statut = 'PRET_POUR_LIVRAISON';
        else if (nextStatus === 'COMMANDE') b.statut = 'COMMANDE_CHEZ_FOURNISSEUR';
      }
    });
  }

  recomputeSaleDeliveryState(sale);
  sales[saleIdx] = sale;
  DB.saveSales(sales);

  // Auto-clôture des commandes fournisseurs liées dont tous les articles sont désormais livrés
  let closedOrdersCount = 0;
  const supplierOrders = DB.getSupplierOrders();
  let ordersDirty = false;
  supplierOrders.forEach(o => {
    if (o.sale_id !== sale.id && !touchedOrderIds.has(o.id)) return;
    const linkedItems = (sale.items || []).filter(it =>
      it.supplier_order_id === o.id || (o.sale_id === sale.id && (o.articles || []).some(a => a.product_id === it.product_id))
    );
    if (linkedItems.length > 0 && linkedItems.every(it => it.statut_livraison === 'LIVRE')) {
      o.statut_livraison_client = 'LIVRE_CLOTURE';
      o.date_livraison_client = nowISO;
      o.cloture = true;
      o.cloture_par = authUser ? authUser.name : 'Boutique';
      ordersDirty = true;
      closedOrdersCount++;
    } else if (nextStatus === 'PRET_A_LIVRER' && o.statut !== 'RECU') {
      o.statut = 'RECU';
      o.date_reception = o.date_reception || nowISO;
      ordersDirty = true;
    }
  });
  if (ordersDirty) DB.saveSupplierOrders(supplierOrders);

  DB.logAudit(
    authUser,
    'LIVRAISON_VENTE',
    `Mise à jour livraison ${sale.invoice_number} (${targetIndices.length} article(s) -> ${nextStatus})${closedOrdersCount ? ` • ${closedOrdersCount} commande(s) clôturée(s)` : ''}`,
    'VENTE'
  );

  res.json({
    success: true,
    sale,
    closed_orders_count: closedOrdersCount,
    message: nextStatus === 'LIVRE'
      ? `${targetIndices.length} article(s) marqué(s) livré(s)${closedOrdersCount ? ` et ${closedOrdersCount} commande(s) clôturée(s)` : ''}.`
      : `Statut mis à jour (${nextStatus}) sur ${targetIndices.length} article(s).`
  });
});

// Règlement groupé EXACT de plusieurs ventes sélectionnées (subdivisé automatiquement en 1 paiement exact par vente — AUCUN paiement partiel autorisé en mode groupé)
app.post('/api/sales/batch-settle', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'credits.collect') && !userHasPermission(authUser, 'pos.sell')) {
    return res.status(403).json({ success: false, message: "Accès non autorisé pour encaisser un règlement client." });
  }
  const { sale_ids, montant_total, mode_reglement = 'especes', reference_piece = '', motif = '' } = req.body || {};
  const uniqueIds = Array.isArray(sale_ids) ? [...new Set(sale_ids.map(x => String(x || '').trim()).filter(Boolean))] : [];
  if (uniqueIds.length === 0) {
    return res.status(400).json({ success: false, message: "Veuillez sélectionner au moins une vente à solder." });
  }

  const sales = DB.getSales();
  const targetSales = [];
  for (const sid of uniqueIds) {
    const idx = sales.findIndex(s => s.id === sid);
    if (idx === -1) {
      return res.status(404).json({ success: false, message: `Vente introuvable (${sid}).` });
    }
    const s = sales[idx];
    const totalTtc = Math.round(Number(s.total_ttc) || 0);
    const prevPaid = Math.round(Number(s.reglement && s.reglement.montant_paye !== undefined ? s.reglement.montant_paye : totalTtc) || 0);
    const rem = Math.max(0, totalTtc - prevPaid);
    if (rem <= 0) {
      return res.status(400).json({ success: false, message: `La vente ${s.invoice_number || s.id} est déjà soldée.` });
    }
    targetSales.push({ idx, sale: s, totalTtc, prevPaid, remaining: rem });
  }

  const requiredExactTotal = targetSales.reduce((sum, x) => sum + x.remaining, 0);
  const submittedTotal = Math.round(Number(montant_total) || 0);
  if (submittedTotal !== requiredExactTotal) {
    return res.status(400).json({
      success: false,
      message: `En règlement groupé, le montant doit solder exactement le total dû des ventes sélectionnées (${requiredExactTotal.toLocaleString()} FCFA). Pour un paiement partiel, encaissez individuellement sur la vente concernée.`
    });
  }

  const nowISO = new Date().toISOString();
  const batchRef = `LOT-${Date.now()}`;
  const cleanRef = String(reference_piece || '').trim();
  const cleanMotif = String(motif || '').trim();
  const credits = DB.getClientCredits();
  const clients = DB.getClients();
  let creditsChanged = false;
  let clientsChanged = false;
  const createdPayments = [];

  targetSales.forEach(({ idx, sale, totalTtc, prevPaid, remaining }) => {
    sale.reglement = sale.reglement || { mode: mode_reglement, montant_paye: prevPaid, montant_credit: remaining };
    sale.reglement.montant_paye = totalTtc;
    sale.reglement.montant_credit = 0;
    sale.statut_paiement = 'PAYE';
    sale.date_solde = nowISO;

    sale.paiements_client = Array.isArray(sale.paiements_client) ? sale.paiements_client : [];
    if (sale.paiements_client.length === 0 && prevPaid > 0) {
      sale.paiements_client.push({
        numero: 1,
        date: sale.date || nowISO,
        montant: prevPaid,
        mode: sale.reglement.mode || 'especes',
        motif: 'Avance initiale client',
        user_id: sale.vendeur_id || null,
        user_name: sale.vendeur_name || 'Boutique',
        user_code: sale.vendeur_code || resolveUserAcronym(sale.vendeur_name)
      });
    }

    const payEntry = {
      numero: sale.paiements_client.length + 1,
      date: nowISO,
      montant: remaining,
      mode: mode_reglement,
      reference_piece: cleanRef,
      batch_ref: batchRef,
      motif: cleanMotif || `Solde groupé (${targetSales.length} ventes) — ${sale.invoice_number || sale.id}`,
      user_id: authUser ? authUser.id : null,
      user_name: authUser ? authUser.name : 'Boutique',
      user_code: resolveUserAcronym(authUser)
    };
    sale.paiements_client.push(payEntry);
    sales[idx] = sale;

    createdPayments.push({
      sale_id: sale.id,
      invoice_number: sale.invoice_number || sale.id,
      montant: remaining,
      batch_ref: batchRef
    });

    // Synchroniser client_credits STRICTEMENT par sale_id en priorité
    const credit = credits.find(c => c.sale_id && c.sale_id === sale.id)
      || credits.find(c => !c.sale_id && c.invoice_number === sale.invoice_number && (!sale.client || !c.client_id || c.client_id === sale.client.id));
    if (credit) {
      credit.sale_id = sale.id;
      credit.versements = credit.versements || [];
      credit.versements.push({
        numero: credit.versements.length + 1,
        date: nowISO,
        montant: remaining,
        mode: mode_reglement,
        motif: payEntry.motif,
        reference_piece: cleanRef,
        batch_ref: batchRef
      });
      credit.montant_solde = totalTtc;
      credit.solde_restant_du = 0;
      credit.statut = 'SOLDE';
      credit.date_solde = nowISO;
      creditsChanged = true;
    }

    if (sale.client && sale.client.id) {
      const cli = clients.find(c => c.id === sale.client.id);
      if (cli && Number(cli.encours_credit_fcfa) > 0) {
        cli.encours_credit_fcfa = Math.max(0, Number(cli.encours_credit_fcfa) - remaining);
        clientsChanged = true;
      }
    }
  });

  DB.saveSales(sales);
  if (creditsChanged) DB.saveClientCredits(credits);
  if (clientsChanged) DB.saveClients(clients);

  const cashSessions = DB.getCashSessions();
  const activeSession = cashSessions.find(s => s.statut === 'OUVERTE');
  if (activeSession) {
    if (!activeSession.encaissements_par_mode[mode_reglement]) {
      activeSession.encaissements_par_mode[mode_reglement] = 0;
    }
    activeSession.encaissements_par_mode[mode_reglement] += requiredExactTotal;
    DB.saveCashSessions(cashSessions);
  }

  const invListTxt = targetSales.map(x => `${x.sale.invoice_number || x.sale.id} (${x.remaining.toLocaleString()} F)`).join(', ');
  const clientLabel = (targetSales[0].sale.client && targetSales[0].sale.client.name) || 'Client';
  DB.logAudit(
    authUser,
    "SOLDE_GROUPE_VENTES",
    `Solde groupé ${batchRef} de ${requiredExactTotal.toLocaleString()} FCFA (${mode_reglement}) pour ${clientLabel} réparti sur ${targetSales.length} vente(s) : ${invListTxt}`,
    "CAISSE"
  );

  res.json({
    success: true,
    batch_ref: batchRef,
    settled_count: targetSales.length,
    total_settled: requiredExactTotal,
    payments: createdPayments,
    message: `${targetSales.length} vente(s) soldée(s) intégralement (${requiredExactTotal.toLocaleString()} FCFA subdivisés en ${targetSales.length} paiement(s)).`
  });
});

// Enregistrer un complément / versement client directement sur une vente (synchronisé avec client_credits & caisse)
app.post('/api/sales/:id/payment', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'credits.collect') && !userHasPermission(authUser, 'pos.sell')) {
    return res.status(403).json({ success: false, message: "Accès non autorisé pour encaisser un règlement client." });
  }
  const sales = DB.getSales();
  let saleIdx = sales.findIndex(s => s.id === req.params.id);
  if (saleIdx === -1) {
    const invMatches = sales.map((s, idx) => (s.invoice_number === req.params.id ? idx : -1)).filter(idx => idx !== -1);
    if (invMatches.length === 1) saleIdx = invMatches[0];
  }
  if (saleIdx === -1) return res.status(404).json({ success: false, message: "Vente introuvable." });

  const sale = sales[saleIdx];
  const { montant, mode_reglement = 'especes', reference_piece = '', motif = '' } = req.body || {};
  const amount = Math.round(Number(montant) || 0);
  if (amount <= 0) {
    return res.status(400).json({ success: false, message: "Le montant du versement doit être supérieur à 0 FCFA." });
  }

  const nowISO = new Date().toISOString();
  sale.reglement = sale.reglement || { mode: mode_reglement, montant_paye: 0, montant_credit: Number(sale.total_ttc) || 0 };
  const totalTtc = Math.round(Number(sale.total_ttc) || 0);
  const prevPaid = Math.round(Number(sale.reglement.montant_paye) || 0);
  const currentRemaining = Math.max(0, totalTtc - prevPaid);
  if (currentRemaining <= 0) {
    return res.status(400).json({ success: false, message: `La vente ${sale.invoice_number || sale.id} est déjà intégralement soldée.` });
  }
  if (amount > currentRemaining) {
    return res.status(400).json({
      success: false,
      message: `Le montant saisi (${amount.toLocaleString()} FCFA) dépasse le reste à payer sur cette vente (${currentRemaining.toLocaleString()} FCFA).`
    });
  }

  const nextPaid = Math.min(totalTtc, prevPaid + amount);
  const actualApplied = Math.max(0, nextPaid - prevPaid);
  const nextRemaining = Math.max(0, totalTtc - nextPaid);

  sale.reglement.montant_paye = nextPaid;
  sale.reglement.montant_credit = nextRemaining;
  sale.statut_paiement = nextRemaining === 0 ? 'PAYE' : 'PARTIEL';
  if (nextRemaining === 0) sale.date_solde = nowISO;

  sale.paiements_client = Array.isArray(sale.paiements_client) ? sale.paiements_client : [];
  if (sale.paiements_client.length === 0 && prevPaid > 0) {
    sale.paiements_client.push({
      numero: 1,
      date: sale.date || nowISO,
      montant: prevPaid,
      mode: sale.reglement.mode || 'especes',
      motif: 'Avance initiale client',
      user_id: sale.vendeur_id || null,
      user_name: sale.vendeur_name || 'Boutique',
      user_code: sale.vendeur_code || resolveUserAcronym(sale.vendeur_name)
    });
  }
  sale.paiements_client.push({
    numero: sale.paiements_client.length + 1,
    date: nowISO,
    montant: actualApplied,
    mode: mode_reglement,
    reference_piece: String(reference_piece || '').trim(),
    motif: String(motif || '').trim() || (nextRemaining === 0 ? `Solde final ${sale.invoice_number || ''}`.trim() : `Versement complémentaire ${sale.invoice_number || ''}`.trim()),
    user_id: authUser ? authUser.id : null,
    user_name: authUser ? authUser.name : 'Boutique',
    user_code: resolveUserAcronym(authUser)
  });

  sales[saleIdx] = sale;
  DB.saveSales(sales);

  // Synchroniser le dossier crédit client correspondant STRICTEMENT par sale_id en priorité
  const credits = DB.getClientCredits();
  const credit = credits.find(c => c.sale_id && c.sale_id === sale.id)
    || credits.find(c => !c.sale_id && c.invoice_number === sale.invoice_number && (!sale.client || !c.client_id || c.client_id === sale.client.id));
  if (credit) {
    credit.sale_id = sale.id;
    credit.versements = credit.versements || [];
    credit.versements.push({
      numero: credit.versements.length + 1,
      date: nowISO,
      montant: actualApplied,
      mode: mode_reglement,
      motif: String(motif || '').trim() || 'Complément règlement vente',
      reference_piece: String(reference_piece || '').trim()
    });
    credit.montant_solde = Math.min(totalTtc, (Number(credit.montant_solde) || 0) + actualApplied);
    credit.solde_restant_du = nextRemaining;
    if (nextRemaining === 0) {
      credit.statut = 'SOLDE';
      credit.date_solde = nowISO;
    }
    DB.saveClientCredits(credits);
  }

  if (sale.client && sale.client.id) {
    const clients = DB.getClients();
    const cli = clients.find(c => c.id === sale.client.id);
    if (cli && Number(cli.encours_credit_fcfa) > 0) {
      cli.encours_credit_fcfa = Math.max(0, Number(cli.encours_credit_fcfa) - (actualApplied || amount));
      DB.saveClients(clients);
    }
  }

  const cashSessions = DB.getCashSessions();
  const activeSession = cashSessions.find(s => s.statut === 'OUVERTE');
  if (activeSession) {
    if (!activeSession.encaissements_par_mode[mode_reglement]) {
      activeSession.encaissements_par_mode[mode_reglement] = 0;
    }
    activeSession.encaissements_par_mode[mode_reglement] += (actualApplied || amount);
    activeSession.total_encaissements += (actualApplied || amount);
    DB.saveCashSessions(cashSessions);
  }

  DB.logAudit(
    authUser,
    'VERSEMENT_VENTE_CLIENT',
    `Versement client sur ${sale.invoice_number} (${sale.client ? sale.client.name : ''}) : +${(actualApplied || amount).toLocaleString()} FCFA (${mode_reglement}). Reste à payer : ${nextRemaining.toLocaleString()} FCFA`,
    'FINANCE'
  );

  res.json({
    success: true,
    sale,
    message: nextRemaining === 0
      ? `Facture ${sale.invoice_number} intégralement soldée !`
      : `Versement de ${(actualApplied || amount).toLocaleString()} FCFA enregistré. Reste à payer : ${nextRemaining.toLocaleString()} FCFA.`
  });
});

// Helper interne : recalculer les totaux de paiement d'une vente + synchroniser son dossier crédit lié
function syncSalePaymentsAndCredit(sale, authUser) {
  const totalTtc = Math.round(Number(sale.total_ttc) || 0);
  sale.paiements_client = (Array.isArray(sale.paiements_client) ? sale.paiements_client : [])
    .filter(p => p && Math.round(Number(p.montant) || 0) > 0)
    .map((p, idx) => ({ ...p, numero: idx + 1, montant: Math.round(Number(p.montant) || 0) }));
  const totalPaid = Math.min(totalTtc, sale.paiements_client.reduce((acc, p) => acc + p.montant, 0));
  const remaining = Math.max(0, totalTtc - totalPaid);

  sale.reglement = sale.reglement || { mode: 'especes', montant_paye: 0, montant_credit: totalTtc };
  sale.reglement.montant_paye = totalPaid;
  sale.reglement.montant_credit = remaining;
  if (sale.paiements_client.length > 0 && sale.paiements_client[0].mode) {
    sale.reglement.mode = sale.paiements_client[0].mode;
  }
  sale.statut_paiement = remaining === 0 ? 'PAYE' : (totalPaid > 0 ? 'PARTIEL' : 'IMPAYE');
  if (remaining === 0) {
    sale.date_solde = sale.date_solde || new Date().toISOString();
  } else {
    sale.date_solde = null;
  }

  // Synchroniser strictement le dossier client_credits lié par sale_id
  const credits = DB.getClientCredits() || [];
  const creditIdx = credits.findIndex(c => c.sale_id && c.sale_id === sale.id);
  if (creditIdx !== -1) {
    const cr = credits[creditIdx];
    cr.montant_total = totalTtc;
    cr.montant_solde = totalPaid;
    cr.solde_restant_du = remaining;
    cr.statut = remaining === 0 ? 'SOLDE' : 'EN_COURS';
    cr.date_solde = remaining === 0 ? (cr.date_solde || new Date().toISOString()) : null;
    cr.versements = sale.paiements_client.map((p, i) => ({
      numero: i + 1,
      date: p.date || sale.date,
      montant: p.montant,
      mode: p.mode || 'especes',
      motif: p.motif || 'Règlement client',
      reference_piece: p.reference_piece || ''
    }));
    DB.saveClientCredits(credits);
  }
  return { totalTtc, totalPaid, remaining };
}

function hydrateSalePaymentsIfNeeded(sale) {
  sale.paiements_client = Array.isArray(sale.paiements_client) ? sale.paiements_client : [];
  const prevPaid = Math.round(Number(sale.reglement && sale.reglement.montant_paye) || 0);
  if (sale.paiements_client.length === 0 && prevPaid > 0) {
    sale.paiements_client.push({
      numero: 1,
      date: sale.date || new Date().toISOString(),
      montant: prevPaid,
      mode: (sale.reglement && sale.reglement.mode) || 'especes',
      motif: Number(sale.reglement && sale.reglement.montant_credit) > 0 ? 'Avance initiale client' : 'Règlement intégral',
      user_id: sale.vendeur_id || null,
      user_name: sale.vendeur_name || 'Boutique',
      user_code: sale.vendeur_code || resolveUserAcronym(sale.vendeur_name)
    });
  }
}

// Modifier un paiement client existant sur une vente (Réservé Directeur et au-dessus)
app.put('/api/sales/:id/payments/:paymentIdx', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isDirectorOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Modification d'un paiement réservée au Directeur et aux profils supérieurs." });
  }
  const sales = DB.getSales();
  const saleIdx = sales.findIndex(s => s.id === req.params.id);
  if (saleIdx === -1) return res.status(404).json({ success: false, message: "Vente introuvable." });

  const sale = sales[saleIdx];
  hydrateSalePaymentsIfNeeded(sale);
  const pIdx = parseInt(req.params.paymentIdx, 10);
  if (Number.isNaN(pIdx) || pIdx < 0 || pIdx >= sale.paiements_client.length) {
    return res.status(404).json({ success: false, message: "Versement introuvable sur cette vente." });
  }

  const { montant, mode_reglement, motif, reference_piece } = req.body || {};
  const newAmt = Math.round(Number(montant) || 0);
  if (newAmt <= 0) {
    return res.status(400).json({ success: false, message: "Le montant du versement doit être strictement supérieur à 0 FCFA." });
  }
  const totalTtc = Math.round(Number(sale.total_ttc) || 0);
  const otherSum = sale.paiements_client.reduce((acc, p, idx) => idx === pIdx ? acc : acc + Math.round(Number(p.montant) || 0), 0);
  if (otherSum + newAmt > totalTtc) {
    return res.status(400).json({
      success: false,
      message: `Total des versements (${(otherSum + newAmt).toLocaleString()} F) supérieur au total de la facture (${totalTtc.toLocaleString()} F).`
    });
  }

  const prev = { ...sale.paiements_client[pIdx] };
  sale.paiements_client[pIdx] = {
    ...prev,
    montant: newAmt,
    mode: mode_reglement ? String(mode_reglement).trim() : (prev.mode || 'especes'),
    motif: motif !== undefined ? String(motif).trim() : (prev.motif || 'Règlement client'),
    reference_piece: reference_piece !== undefined ? String(reference_piece).trim() : (prev.reference_piece || ''),
    updated_at: new Date().toISOString(),
    updated_by: authUser ? authUser.name : 'Direction'
  };

  const totals = syncSalePaymentsAndCredit(sale, authUser);
  sales[saleIdx] = sale;
  DB.saveSales(sales);

  DB.logAudit(
    authUser,
    'MODIFICATION_PAIEMENT_CLIENT',
    `Modification versement #${pIdx + 1} sur ${sale.invoice_number} : ${Number(prev.montant || 0).toLocaleString()} F -> ${newAmt.toLocaleString()} F (${sale.paiements_client[pIdx].mode}). Nouveau reste : ${totals.remaining.toLocaleString()} F`,
    'FINANCE'
  );
  res.json({ success: true, sale, message: `Versement #${pIdx + 1} modifié. Nouveau reste dû : ${totals.remaining.toLocaleString()} FCFA.` });
});

// Supprimer un paiement client erroné sur une vente (Réservé Directeur et au-dessus)
app.delete('/api/sales/:id/payments/:paymentIdx', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isDirectorOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Suppression d'un paiement réservée au Directeur et aux profils supérieurs." });
  }
  const sales = DB.getSales();
  const saleIdx = sales.findIndex(s => s.id === req.params.id);
  if (saleIdx === -1) return res.status(404).json({ success: false, message: "Vente introuvable." });

  const sale = sales[saleIdx];
  hydrateSalePaymentsIfNeeded(sale);
  const pIdx = parseInt(req.params.paymentIdx, 10);
  if (Number.isNaN(pIdx) || pIdx < 0 || pIdx >= sale.paiements_client.length) {
    return res.status(404).json({ success: false, message: "Versement introuvable sur cette vente." });
  }

  const removed = sale.paiements_client.splice(pIdx, 1)[0];
  const totals = syncSalePaymentsAndCredit(sale, authUser);
  sales[saleIdx] = sale;
  DB.saveSales(sales);

  DB.logAudit(
    authUser,
    'SUPPRESSION_PAIEMENT_CLIENT',
    `Suppression versement #${pIdx + 1} (${Number(removed.montant || 0).toLocaleString()} F, ${removed.mode || 'especes'}) sur ${sale.invoice_number}. Nouveau reste dû : ${totals.remaining.toLocaleString()} F`,
    'FINANCE'
  );
  res.json({ success: true, sale, message: `Versement de ${Number(removed.montant || 0).toLocaleString()} FCFA supprimé. Nouveau reste dû : ${totals.remaining.toLocaleString()} FCFA.` });
});

// Modifier une vente existante (Réservé Directeur et au-dessus)
app.put('/api/sales/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isDirectorOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Modification d'une vente réservée au Directeur et aux profils supérieurs." });
  }

  const sales = DB.getSales();
  const saleIdx = sales.findIndex(s => s.id === req.params.id || s.invoice_number === req.params.id);
  if (saleIdx === -1) return res.status(404).json({ success: false, message: "Vente introuvable." });

  const sale = sales[saleIdx];
  const oldTotal = Number(sale.total_ttc) || 0;
  const company = DB.getCompany();
  const tvaFactor = company.tva_active ? (1 + (Number(company.tva_rate) || 19.25) / 100) : 1;
  const nowISO = new Date().toISOString();

  const {
    client_id,
    mode_reglement,
    remise_globale_fcfa,
    motif_remise,
    date_echeance,
    observations,
    statut_livraison,
    sync_catalog_purchase_price = true,
    items: updatedItems,
    supplier_orders: updatedSupplierOrders
  } = req.body || {};

  if (client_id && String(client_id).trim()) {
    const clients = DB.getClients();
    const foundCli = clients.find(c => c.id === client_id);
    if (foundCli) {
      sale.client = {
        id: foundCli.id,
        name: foundCli.name,
        phone: foundCli.phone || '',
        city: foundCli.city || '',
        address: foundCli.address || ''
      };
    }
  }

  const products = DB.getProducts();
  const stockMovements = DB.getStockMovements();
  let stockChanged = false;
  let catalogPriceChanged = false;
  let updatedCatalogPriceCount = 0;
  const oldIndexToNewIndex = new Map();

  if (Array.isArray(updatedItems) && updatedItems.length > 0) {
    const oldByProd = new Map();
    (sale.items || []).forEach(it => {
      if (!it || it.is_prestation || !it.product_id) return;
      const wasFromStock = !it.supplier_order_id && Number(it.quantite_a_commander || 0) === 0;
      if (wasFromStock) {
        oldByProd.set(it.product_id, (oldByProd.get(it.product_id) || 0) + (Number(it.quantite) || 0));
      }
    });

    const nextItems = [];
    const newByProd = new Map();

    for (const row of updatedItems) {
      const qty = Math.max(0.01, Number(row.quantite) || 0);
      const unitTtc = Math.max(0, Math.round(Number(row.prix_unitaire_ttc) || 0));
      const unitHt = company.tva_active ? Math.round(unitTtc / tvaFactor) : unitTtc;
      let origIdx = -1;
      if (row.item_index !== undefined && !isNaN(Number(row.item_index)) && sale.items && sale.items[Number(row.item_index)]) {
        origIdx = Number(row.item_index);
      } else if (Array.isArray(sale.items)) {
        origIdx = sale.items.findIndex(x => row.product_id && x.product_id === row.product_id && x.name === row.name);
      }
      const orig = (origIdx >= 0 && sale.items && sale.items[origIdx]) ? sale.items[origIdx] : {};
      const prodObj = !orig.is_prestation && (row.product_id || orig.product_id)
        ? products.find(p => p.id === (row.product_id || orig.product_id))
        : null;
      const isService = Boolean(row.is_prestation !== undefined ? row.is_prestation : orig.is_prestation);
      const isTileM2 = !isService && Boolean(
        row.is_tile_m2 !== undefined ? row.is_tile_m2 : orig.is_tile_m2
      );
      const m2Factor = isTileM2
        ? (Number(row.surface_par_carton_m2) || Number(orig.surface_par_carton_m2) || getProductM2PerCartonBackend(prodObj) || 1)
        : 1;
      const prevUnitBuy = Math.max(0, Number(orig.prix_achat_unitaire || orig.prix_achat_ht || (prodObj ? (prodObj.prix_achat_ht || prodObj.pump || 0) : 0)) || 0);
      const unitBuy = isService
        ? 0
        : Math.max(0, Number(row.prix_achat_unitaire !== undefined ? row.prix_achat_unitaire : prevUnitBuy) || 0);

      // Si le prix d'achat unitaire a été modifié dans Modifier la Vente -> synchroniser aussi le prix d'achat global de l'article
      if (!isService && prodObj && sync_catalog_purchase_price !== false && unitBuy > 0 && unitBuy !== prevUnitBuy) {
        prodObj.prix_achat_ht = unitBuy;
        prodObj.dernier_prix_achat = unitBuy;
        catalogPriceChanged = true;
        updatedCatalogPriceCount++;
      }

      const mergedItem = {
        ...orig,
        product_id: row.product_id || orig.product_id || '',
        name: String(row.name || orig.name || (prodObj ? prodObj.name : 'Article')).trim(),
        code: orig.code || (prodObj ? prodObj.code : ''),
        format: orig.format || (prodObj ? prodObj.format : ''),
        unite_vente: orig.unite_vente || (prodObj ? prodObj.unite_vente : ''),
        is_prestation: isService,
        is_tile_m2: isTileM2,
        surface_par_carton_m2: isTileM2 ? m2Factor : 1,
        surface_totale_m2: isTileM2 ? Math.round(qty * m2Factor * 100) / 100 : null,
        quantite: qty,
        quantite_demandee: qty,
        prix_unitaire_ttc: unitTtc,
        prix_unitaire_ht: unitHt,
        prix_achat_unitaire: unitBuy,
        prix_achat_ht: unitBuy,
        cout_achat_total: Math.round(unitBuy * qty * m2Factor),
        total_ttc: Math.round(unitTtc * qty * m2Factor),
        total_ht: Math.round(unitHt * qty * m2Factor)
      };

      const isFromStock = !isService && !mergedItem.supplier_order_id && Number(mergedItem.quantite_a_commander || 0) === 0;
      if (isFromStock && mergedItem.product_id) {
        mergedItem.quantite_dispo = qty;
        newByProd.set(mergedItem.product_id, (newByProd.get(mergedItem.product_id) || 0) + qty);
      } else if (!isService && Number(mergedItem.quantite_a_commander || 0) > 0) {
        mergedItem.quantite_a_commander = qty;
      }
      if (origIdx >= 0) oldIndexToNewIndex.set(origIdx, nextItems.length);
      nextItems.push(mergedItem);
    }

    const allProdIds = new Set([...oldByProd.keys(), ...newByProd.keys()]);
    allProdIds.forEach(pid => {
      const delta = (newByProd.get(pid) || 0) - (oldByProd.get(pid) || 0);
      if (Math.abs(delta) > 0.0001) {
        const prod = products.find(p => p.id === pid);
        if (prod) {
          prod.stock_actuel = Math.max(0, (Number(prod.stock_actuel) || 0) - delta);
          stockChanged = true;
          stockMovements.push({
            id: "MVT-EDITSALE-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
            date: nowISO,
            type: delta > 0 ? "SORTIE_AJUSTEMENT_VENTE" : "RETOUR_AJUSTEMENT_VENTE",
            product_id: prod.id,
            product_name: prod.name,
            quantite: -delta,
            depot_id: sale.depot_id || resolveStorageLocation(''),
            user_name: authUser ? authUser.name : 'Direction',
            reference_document: sale.invoice_number,
            motif: `Modification vente ${sale.invoice_number} par ${authUser ? authUser.name : 'Direction'}`
          });
        }
      }
    });

    sale.items = nextItems;

    // Remapper les item_indices des commandes embarquées si des lignes ont été retirées
    if (Array.isArray(sale.supplier_orders)) {
      sale.supplier_orders = sale.supplier_orders
        .map(ord => ({
          ...ord,
          item_indices: (ord.item_indices || [])
            .map(oldI => oldIndexToNewIndex.get(Number(oldI)))
            .filter(newI => newI !== undefined)
        }))
        .filter(ord => ord.item_indices.length > 0);
    }
  }

  // Migrer d'éventuelles anciennes commandes legacy de cette vente dans sale.supplier_orders[] (source unique)
  const legacyOrdersAll = DB.getSupplierOrders ? (DB.getSupplierOrders() || []) : [];
  const legacyForThisSale = legacyOrdersAll.filter(o => o && o.sale_id === sale.id && !o.linked_sale_cancelled);
  if ((!Array.isArray(sale.supplier_orders) || sale.supplier_orders.length === 0) && legacyForThisSale.length > 0) {
    sale.supplier_orders = legacyForThisSale.map(lo => {
      const indices = [];
      (sale.items || []).forEach((it, idx) => {
        if (it.supplier_order_id === lo.id || (lo.articles || []).some(a => a.product_id === it.product_id)) {
          indices.push(idx);
        }
      });
      return {
        id: lo.id,
        order_number: lo.order_number || lo.id,
        supplier_id: lo.supplier_id || '',
        supplier_name: lo.supplier_name || 'Fournisseur',
        item_indices: indices,
        date_commande: lo.date_commande || sale.date,
        frais_transport: Math.max(0, Math.round(Number(lo.frais_transport) || 0)),
        montant_avance_verse: Math.max(0, Math.round(Number(lo.montant_avance_verse) || 0)),
        paiements_fournisseur: Array.isArray(lo.paiements_fournisseur) ? lo.paiements_fournisseur : [],
        livraison_prevue: lo.livraison_prevue || '',
        motif: lo.motif || '',
        cree_par: lo.cree_par || sale.vendeur_name || 'Boutique',
        cree_par_id: lo.cree_par_id || sale.vendeur_id || null,
        cree_par_code: lo.cree_par_code || sale.vendeur_code || ''
      };
    }).filter(o => o.item_indices.length > 0);
  }
  if (legacyForThisSale.length > 0 && Array.isArray(sale.supplier_orders) && sale.supplier_orders.length > 0) {
    DB.saveSupplierOrders(legacyOrdersAll.filter(o => o.sale_id !== sale.id));
  }

  // Appliquer les modifications de commandes fournisseurs liées (fournisseur, transport, avance, date prévue, notes)
  if (Array.isArray(updatedSupplierOrders) && Array.isArray(sale.supplier_orders)) {
    const suppliers = DB.getSuppliers ? (DB.getSuppliers() || []) : [];
    updatedSupplierOrders.forEach(upd => {
      if (!upd || !upd.id) return;
      const target = sale.supplier_orders.find(o => o.id === upd.id);
      if (!target) return;
      if (upd.supplier_id !== undefined) {
        const supRec = suppliers.find(s => s.id === upd.supplier_id);
        target.supplier_id = String(upd.supplier_id || '').trim();
        target.supplier_name = supRec ? supRec.name : (String(upd.supplier_name || '').trim() || target.supplier_name || 'Fournisseur à préciser');
        (target.item_indices || []).forEach(i => {
          if (sale.items && sale.items[i]) {
            sale.items[i].supplier_id = target.supplier_id;
            sale.items[i].supplier_name = target.supplier_name;
          }
        });
      }
      if (upd.frais_transport !== undefined) {
        target.frais_transport = Math.max(0, Math.round(Number(upd.frais_transport) || 0));
      }
      if (upd.livraison_prevue !== undefined) {
        target.livraison_prevue = String(upd.livraison_prevue || '').trim();
      }
      if (upd.motif !== undefined) {
        target.motif = String(upd.motif || '').trim();
      }
      if (upd.montant_avance_verse !== undefined) {
        const nextAdv = Math.max(0, Math.round(Number(upd.montant_avance_verse) || 0));
        const prevAdv = Math.max(0, Math.round(Number(target.montant_avance_verse) || 0));
        target.montant_avance_verse = nextAdv;
        if (nextAdv !== prevAdv) {
          target.paiements_fournisseur = nextAdv > 0 ? [{
            numero: 1,
            date: nowISO,
            montant: nextAdv,
            mode: upd.mode_reglement || (sale.reglement && sale.reglement.mode) || 'especes',
            motif: `Règlement fournisseur mis à jour (${sale.invoice_number})`,
            user_id: authUser ? authUser.id : null,
            user_name: authUser ? authUser.name : 'Direction'
          }] : [];
        }
      }
    });
  }

  // Statut livraison global unifié (COMMANDE / LIVRE) si transmis depuis Modifier la Vente
  if (statut_livraison && ['COMMANDE', 'LIVRE'].includes(String(statut_livraison).toUpperCase())) {
    const nextDeliv = String(statut_livraison).toUpperCase();
    (sale.items || []).forEach(it => {
      if (nextDeliv === 'LIVRE') {
        it.statut_livraison = 'LIVRE';
        it.date_livraison = it.date_livraison || nowISO;
      } else if (!it.is_prestation && (it.supplier_order_id || Number(it.quantite_a_commander || 0) > 0)) {
        it.statut_livraison = 'COMMANDE';
        it.date_livraison = null;
      }
    });
  }

  const grossTtc = (sale.items || []).reduce((sum, it) => sum + (Number(it.total_ttc) || Math.round((Number(it.prix_unitaire_ttc) || 0) * (Number(it.quantite) || 0))), 0);
  const remise = remise_globale_fcfa !== undefined ? Math.max(0, Math.round(Number(remise_globale_fcfa) || 0)) : (Number(sale.remise_fcfa) || 0);
  const totalTtc = Math.max(0, Math.round(grossTtc - remise));
  const netHt = company.tva_active ? Math.round(totalTtc / tvaFactor) : totalTtc;

  sale.remise_fcfa = remise;
  if (motif_remise !== undefined) sale.motif_remise = String(motif_remise || '').trim();
  if (observations !== undefined) sale.observations = String(observations || '').trim();
  sale.total_ht = company.tva_active ? Math.round(grossTtc / tvaFactor) : grossTtc;
  sale.net_ht = netHt;
  sale.tva_montant = totalTtc - netHt;
  sale.total_ttc = totalTtc;

  sale.reglement = sale.reglement || {};
  if (mode_reglement) sale.reglement.mode = String(mode_reglement).trim().toLowerCase();
  if (date_echeance !== undefined) sale.reglement.date_echeance = String(date_echeance || '').trim();

  const alreadyPaid = sale.reglement.montant_paye !== undefined ? Number(sale.reglement.montant_paye) : oldTotal;
  const nextPaid = Math.min(totalTtc, Math.max(0, alreadyPaid));
  const nextCredit = Math.max(0, totalTtc - nextPaid);
  sale.reglement.montant_paye = nextPaid;
  sale.reglement.montant_credit = nextCredit;
  sale.is_credit = nextCredit > 0;
  sale.statut_paiement = nextCredit === 0 ? 'PAYE' : (nextPaid > 0 ? 'PARTIEL' : 'IMPAYE');
  sale.updated_at = nowISO;
  sale.updated_by = authUser ? authUser.name : 'Direction';

  recomputeSaleDeliveryState(sale);
  sales[saleIdx] = sale;
  DB.saveSales(sales);
  if (stockChanged || catalogPriceChanged) {
    DB.saveProducts(products);
  }
  if (stockChanged) {
    DB.saveStockMovements(stockMovements);
  }

  const credits = DB.getClientCredits();
  const credit = credits.find(c => c.sale_id === sale.id || c.invoice_number === sale.invoice_number);
  if (credit) {
    credit.client_id = sale.client ? sale.client.id : credit.client_id;
    credit.client_name = sale.client ? sale.client.name : credit.client_name;
    credit.montant_total_facture = totalTtc;
    credit.solde_restant_du = nextCredit;
    credit.statut = nextCredit === 0 ? 'SOLDE' : 'EN_COURS';
    if (date_echeance !== undefined) credit.date_echeance = String(date_echeance || '').trim();
    DB.saveClientCredits(credits);
  }

  DB.logAudit(
    authUser,
    "MODIFICATION_VENTE",
    `Modification de la vente ${sale.invoice_number} (${sale.client ? sale.client.name : ''}) : ${oldTotal.toLocaleString()} F -> ${totalTtc.toLocaleString()} FCFA${updatedCatalogPriceCount > 0 ? ` (${updatedCatalogPriceCount} prix d'achat catalogue synchronisé(s))` : ''}.`,
    "VENTE"
  );

  res.json({
    success: true,
    sale,
    linked_supplier_orders: materializeSaleSupplierOrders(sale),
    updated_catalog_prices_count: updatedCatalogPriceCount,
    message: `Vente ${sale.invoice_number} et ses commandes liées modifiées avec succès.`
  });
});

// Annuler / Supprimer une vente (Réservé Directeur et au-dessus)
app.delete('/api/sales/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isDirectorOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Suppression / annulation d'une vente réservée au Directeur et aux profils supérieurs." });
  }

  const sales = DB.getSales();
  const saleIdx = sales.findIndex(s => s.id === req.params.id || s.invoice_number === req.params.id);
  if (saleIdx === -1) return res.status(404).json({ success: false, message: "Vente introuvable." });

  const sale = sales.splice(saleIdx, 1)[0];
  const nowISO = new Date().toISOString();

  const products = DB.getProducts();
  const stockMovements = DB.getStockMovements();
  let stockRestored = false;
  (sale.items || []).forEach(it => {
    if (!it || it.is_prestation || !it.product_id) return;
    const wasFromStock = !it.supplier_order_id && Number(it.quantite_a_commander || 0) === 0;
    const qty = Number(it.quantite) || 0;
    if (wasFromStock && qty > 0) {
      const prod = products.find(p => p.id === it.product_id);
      if (prod) {
        prod.stock_actuel = (Number(prod.stock_actuel) || 0) + qty;
        stockRestored = true;
        stockMovements.push({
          id: "MVT-CANCELSALE-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
          date: nowISO,
          type: "RETOUR_ANNULATION_VENTE",
          product_id: prod.id,
          product_name: prod.name,
          quantite: qty,
          depot_id: sale.depot_id || resolveStorageLocation(''),
          user_name: authUser ? authUser.name : 'Direction',
          reference_document: sale.invoice_number,
          motif: `Annulation vente ${sale.invoice_number} par ${authUser ? authUser.name : 'Direction'}`
        });
      }
    }
  });

  DB.saveSales(sales);
  if (stockRestored) {
    DB.saveProducts(products);
    DB.saveStockMovements(stockMovements);
  }

  // 1. Nettoyer les dossiers crédits liés STRICTEMENT par sale_id (fallback sécurisé si ancien dossier sans sale_id)
  const credits = DB.getClientCredits() || [];
  const filteredCredits = credits.filter(c => {
    if (c.sale_id) return c.sale_id !== sale.id;
    return !(c.invoice_number === sale.invoice_number && (!sale.client || !c.client_id || c.client_id === sale.client.id));
  });
  if (filteredCredits.length !== credits.length) {
    DB.saveClientCredits(filteredCredits);
  }

  // 2. Nettoyer les bons de sortie liés (zéro bon de sortie orphelin)
  const exits = DB.getExitOrders() || [];
  const keptExits = exits.filter(ex => ex.sale_id !== sale.id && (!sale.bon_sortie_id || ex.id !== sale.bon_sortie_id));
  if (keptExits.length !== exits.length) {
    DB.saveExitOrders(keptExits);
  }

  // 3. Supprimer proprement toutes les commandes fournisseurs liées à cette vente (ZÉRO commande orpheline !)
  // Les commandes embarquées dans sale.supplier_orders[] disparaissent déjà avec la vente ;
  // on supprime également toute éventuelle ancienne commande legacy liée par sale_id ou invoice_number.
  const embeddedRemovedCount = Array.isArray(sale.supplier_orders) ? sale.supplier_orders.length : 0;
  const supplierOrders = DB.getSupplierOrders() || [];
  const keptSupplierOrders = supplierOrders.filter(o =>
    !(o && (o.sale_id === sale.id || (sale.invoice_number && o.invoice_number === sale.invoice_number && !o.is_stock_restock)))
  );
  const legacyRemovedCount = supplierOrders.length - keptSupplierOrders.length;
  const totalOrdersRemoved = embeddedRemovedCount + legacyRemovedCount;
  if (legacyRemovedCount > 0) {
    DB.saveSupplierOrders(keptSupplierOrders);
  }

  const cascadeSummary = [
    stockRestored ? 'stock réintégré' : '',
    totalOrdersRemoved > 0 ? `${totalOrdersRemoved} commande(s) fournisseur(s) liée(s) supprimée(s)` : ''
  ].filter(Boolean).join(', ');

  DB.logAudit(
    authUser,
    "ANNULATION_VENTE",
    `Annulation & suppression de la vente ${sale.invoice_number} (${sale.client ? sale.client.name : ''} — ${Number(sale.total_ttc || 0).toLocaleString()} FCFA)${cascadeSummary ? ' [' + cascadeSummary + ']' : ''}.`,
    "VENTE"
  );

  res.json({
    success: true,
    message: `Vente ${sale.invoice_number} annulée et supprimée${cascadeSummary ? ` (${cascadeSummary})` : ''}.`
  });
});

// Attribuer ou modifier le commercial / client-parrain et ses commissions PAR ARTICLE après une vente (sans modifier la facture client)
app.put('/api/sales/:id/commission', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'pos.sell') && !isDirectorOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Accès non autorisé pour attribuer une commission." });
  }

  const sales = DB.getSales();
  const saleIdx = sales.findIndex(s => s.id === req.params.id || s.invoice_number === req.params.id);
  if (saleIdx === -1) return res.status(404).json({ success: false, message: "Vente introuvable." });

  const sale = sales[saleIdx];
  const { commercial_code, item_commissions, clear_commercial } = req.body || {};

  // Option : retirer le commercial / les commissions
  if (clear_commercial || !commercial_code || !String(commercial_code).trim()) {
    (sale.items || []).forEach(it => {
      it.commission_unitaire_fcfa = 0;
      it.commission_ligne_fcfa = 0;
    });
    sale.commercial = null;
    sale.updated_at = new Date().toISOString();
    sales[saleIdx] = sale;
    DB.saveSales(sales);
    DB.logAudit(authUser, "RETRAIT_COMMISSION_VENTE", `Retrait de la commission commercial sur la vente ${sale.invoice_number}.`, "VENTE");
    return res.json({ success: true, sale, message: `Commission commercial retirée de ${sale.invoice_number}.` });
  }

  const resolved = resolveCommercialOrClientByCode(commercial_code, true);
  if (!resolved || !resolved.commercial) {
    return res.status(404).json({ success: false, message: `Code commercial / parrain "${commercial_code}" introuvable ou inactif.` });
  }
  const comm = resolved.commercial;

  // Garde-fou anti-auto-parrainage
  const buyerId = sale.client && sale.client.id ? String(sale.client.id) : '';
  const buyerPhone = sale.client && sale.client.phone ? String(sale.client.phone).replace(/\D/g, '') : '';
  const commPhone = comm.phone ? String(comm.phone).replace(/\D/g, '') : '';
  const sameClientId = Boolean(comm.client_id && buyerId && comm.client_id === buyerId);
  const samePhone = Boolean(comm.client_id && buyerPhone && buyerPhone.length >= 8 && buyerPhone === commPhone);
  if (sameClientId || samePhone) {
    return res.status(400).json({
      success: false,
      message: `Auto-parrainage interdit : "${comm.name}" ne peut pas toucher une commission sur sa propre facture (${sale.invoice_number}).`
    });
  }

  const commByIdx = new Map();
  if (Array.isArray(item_commissions)) {
    item_commissions.forEach((entry, i) => {
      const idx = entry && entry.item_index !== undefined ? Number(entry.item_index) : i;
      commByIdx.set(idx, Math.max(0, Math.round(Number(entry.commission_unitaire_fcfa) || 0)));
    });
  }

  const commissionsParArticle = (sale.items || []).map((it, idx) => {
    const qty = Number(it.quantite) || 0;
    const unitC = commByIdx.has(idx) ? commByIdx.get(idx) : Math.max(0, Math.round(Number(it.commission_unitaire_fcfa) || 0));
    const lineC = Math.round(unitC * qty);
    it.commission_unitaire_fcfa = unitC;
    it.commission_ligne_fcfa = lineC;
    return {
      item_index: idx,
      product_id: it.product_id || '',
      name: it.name || 'Article',
      quantite: qty,
      unite_vente: it.unite_vente || '',
      commission_unitaire_fcfa: unitC,
      commission_ligne_fcfa: lineC
    };
  });

  const totalCommission = commissionsParArticle.reduce((s, c) => s + (Number(c.commission_ligne_fcfa) || 0), 0);
  const prevStatus = (sale.commercial && sale.commercial.commercial_id === comm.id && sale.commercial.statut_commission)
    ? sale.commercial.statut_commission
    : 'A_PAYER';

  sale.commercial = {
    commercial_id: comm.id,
    commercial_code: comm.code_promo,
    commercial_name: comm.name,
    commercial_phone: comm.phone || '',
    commercial_client_id: comm.client_id || null,
    type_apporteur: comm.type_apporteur || 'ARTISAN_PRO',
    mode_calcul: 'PAR_ARTICLE',
    taux_commission: Number(comm.taux_commission) || 0,
    commissions_par_article: commissionsParArticle,
    montant_commission_fcfa: totalCommission,
    statut_commission: prevStatus,
    attribue_apres_vente: true,
    updated_at: new Date().toISOString(),
    updated_by: authUser ? authUser.name : 'Boutique'
  };

  sales[saleIdx] = sale;
  DB.saveSales(sales);

  DB.logAudit(
    authUser,
    "ATTRIBUTION_COMMISSION_VENTE",
    `Attribution commercial ${comm.name} (${comm.code_promo}) sur ${sale.invoice_number} : commission totale ${totalCommission.toLocaleString()} FCFA (calcul par article).`,
    "VENTE"
  );

  res.json({
    success: true,
    sale,
    commercial: sale.commercial,
    message: `Commission de ${totalCommission.toLocaleString()} FCFA attribuée à ${comm.name} (${comm.code_promo}) sur ${sale.invoice_number}.`
  });
});

// ==========================================
// 6. GESTION DES SORTIES & ENLÈVEMENTS (DÉPÔT / MAGASIN)
// ==========================================

// Liste des Bons de Sortie avec filtrage
app.get('/api/exits', (req, res) => {
  const exitOrders = DB.getExitOrders().reverse();
  res.json({ success: true, exits: exitOrders });
});

app.get('/api/exits/:id', (req, res) => {
  const exitOrders = DB.getExitOrders();
  const exit = exitOrders.find(e => e.id === req.params.id || e.exit_number === req.params.id);
  if (!exit) return res.status(404).json({ success: false, message: "Bon de sortie introuvable" });
  res.json({ success: true, exit });
});

// Enregistrement d'une sortie physique (Totale ou Partielle) au dépôt
app.post('/api/exits/:id/record-release', (req, res) => {
  const authUser = getAuthUser(req);
  const {
    security_code,
    chauffeur_nom,
    chauffeur_telephone,
    vehicule_immatriculation,
    type_engin, // Camion, Dyna, Tricycle, Pick-up, Berline, Enlèvement à pied
    observations,
    items_released // Array of { product_id, quantite_sortie }
  } = req.body;

  const exitOrders = DB.getExitOrders();
  const exit = exitOrders.find(e => e.id === req.params.id || e.exit_number === req.params.id);
  if (!exit) {
    return res.status(404).json({ success: false, message: "Bon de sortie introuvable" });
  }

  // Check security code
  if (security_code && security_code.trim() !== exit.security_pickup_code) {
    return res.status(400).json({
      success: false,
      message: "Code de sécurité d'enlèvement erroné ! Sortie refusée pour des raisons de sécurité."
    });
  }

  if (exit.statut === 'SOLDE') {
    return res.status(400).json({ success: false, message: "Ce bon de sortie est déjà intégralement soldé et enlevé." });
  }

  const products = DB.getProducts();
  const stockMovements = DB.getStockMovements();
  const nowISO = new Date().toISOString();

  // Validate quantities to release
  let anyReleased = false;
  const passageItems = [];

  for (const itemRelease of items_released) {
    const targetLine = exit.items.find(l => l.product_id === itemRelease.product_id);
    if (!targetLine) continue;

    const qtyToRelease = Number(itemRelease.quantite_sortie) || 0;
    if (qtyToRelease <= 0) continue;

    if (qtyToRelease > targetLine.quantite_restante) {
      return res.status(400).json({
        success: false,
        message: `Quantité demandée pour ${targetLine.name} (${qtyToRelease}) supérieure au reste à enlever (${targetLine.quantite_restante}) !`
      });
    }

    // Deduct physical stock from inventory
    const prod = products.find(p => p.id === targetLine.product_id);
    if (prod) {
      if (prod.stock_actuel < qtyToRelease) {
        return res.status(400).json({
          success: false,
          message: `Stock physique insuffisant au dépôt pour ${prod.name} (Disponible : ${prod.stock_actuel}, Requis : ${qtyToRelease})`
        });
      }
      prod.stock_actuel -= qtyToRelease;

      // Log stock movement
      stockMovements.push({
        id: "MVT-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
        date: nowISO,
        type: "SORTIE_ENLEVEMENT",
        product_id: prod.id,
        product_name: prod.name,
        quantite: -qtyToRelease,
        depot_id: exit.depot_id,
        user_name: authUser ? authUser.name : "Magasinier Dépôt",
        reference_document: exit.exit_number,
        motif: `Enlèvement client ${exit.client.name} (Véhicule: ${vehicule_immatriculation || 'Non précisé'})`
      });
    }

    targetLine.quantite_deja_sortie += qtyToRelease;
    targetLine.quantite_restante -= qtyToRelease;
    anyReleased = true;

    passageItems.push({
      product_id: targetLine.product_id,
      name: targetLine.name,
      quantite: qtyToRelease,
      unite: targetLine.unite
    });
  }

  if (!anyReleased) {
    return res.status(400).json({ success: false, message: "Aucune quantité positive à sortir sélectionnée" });
  }

  // Create Passage Record
  const passage = {
    passage_numero: exit.passages_sorties.length + 1,
    date: nowISO,
    magasinier_name: authUser ? authUser.name : "Magasinier Dépôt",
    chauffeur_nom: chauffeur_nom || "Non renseigné",
    chauffeur_telephone: chauffeur_telephone || "",
    vehicule_immatriculation: vehicule_immatriculation || "Non renseigné",
    type_engin: type_engin || "Véhicule client",
    observations: observations || "",
    items: passageItems
  };

  exit.passages_sorties.push(passage);

  // Check if fully completed or partial
  const allCompleted = exit.items.every(l => l.quantite_restante === 0);
  exit.statut = allCompleted ? "SOLDE" : "SORTIE_PARTIELLE";

  DB.saveExitOrders(exitOrders);
  DB.saveProducts(products);
  DB.saveStockMovements(stockMovements);

  DB.logAudit(
    authUser,
    "VALIDATION_SORTIE_DEPOT",
    `Sortie physique enregistrée sur ${exit.exit_number} (${exit.statut}). Chauffeur: ${passage.chauffeur_nom} (${passage.vehicule_immatriculation})`,
    "LOGISTIQUE"
  );

  res.json({
    success: true,
    exit: exit,
    passage: passage,
    isFullyCompleted: allCompleted
  });
});

// Sortie exceptionnelle (Casse carreaux, avarie tôles, usage interne chantier)
app.post('/api/exits/exceptional-loss', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'stock.loss')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à déclarer une sortie casse / avarie." });
  }
  const { product_id, quantite, quantite_unite = 'carton', type_sortie, motif, depot_id } = req.body;

  if (!product_id || !quantite || Number(quantite) <= 0 || !motif) {
    return res.status(400).json({ success: false, message: "Article, quantité positive et motif obligatoire" });
  }

  const products = DB.getProducts();
  const prod = products.find(p => p.id === product_id);
  if (!prod) return res.status(404).json({ success: false, message: "Article introuvable" });

  const categories = DB.getCategories ? DB.getCategories() : [];
  const isTile = isTileProductBackend(prod, categories);
  const pcsPerCtn = Number(prod.pieces_par_carton) || 0;
  const rawQty = Number(quantite);
  const isPieceMode = isTile && quantite_unite === 'piece' && pcsPerCtn > 1;
  const qty = isPieceMode
    ? Math.round((rawQty / pcsPerCtn) * 10000) / 10000
    : Math.round(rawQty * 10000) / 10000;

  if ((Number(prod.stock_actuel) || 0) + 1e-6 < qty) {
    return res.status(400).json({ success: false, message: `Stock disponible insuffisant (${prod.stock_actuel})` });
  }

  prod.stock_actuel = Math.round(Math.max(0, (Number(prod.stock_actuel) || 0) - qty) * 10000) / 10000;
  DB.saveProducts(products);

  const qtyDisplay = isPieceMode ? `${rawQty} pièce(s) (${qty} carton)` : `${qty} ${prod.unite_stock || ''}`;
  const stockMovements = DB.getStockMovements();
  const mvt = {
    id: "MVT-LOSS-" + Date.now(),
    date: new Date().toISOString(),
    type: type_sortie || "SORTIE_CASSE_AVARIE",
    product_id: prod.id,
    product_name: prod.name,
    quantite: -qty,
    quantite_saisie: isPieceMode ? rawQty : qty,
    quantite_unite: isPieceMode ? 'piece' : (prod.unite_stock || 'carton'),
    depot_id: resolveStorageLocation(depot_id, prod.depot_id),
    user_name: authUser ? authUser.name : "Magasinier / Gestionnaire",
    motif: isPieceMode ? `[${rawQty} pcs / ${pcsPerCtn}] ${motif}` : motif,
    reference_document: "DECLASSEMENT-" + Date.now()
  };
  stockMovements.push(mvt);
  DB.saveStockMovements(stockMovements);

  DB.logAudit(
    authUser,
    "DECLASSEMENT_STOCK",
    `Sortie exceptionnelle de ${qtyDisplay} pour ${prod.name}. Motif: ${motif}`,
    "STOCK"
  );

  res.json({ success: true, message: "Sortie exceptionnelle enregistrée avec succès", movement: mvt });
});

// ==========================================
// 7. STOCK MANAGEMENT & RECEPTIONS
// ==========================================
app.get('/api/stock/movements', (req, res) => {
  const authUser = getAuthUser(req);
  if (authUser && authUser.role === 'commercial') {
    return res.status(403).json({ success: false, message: "Accès non autorisé aux mouvements de stock" });
  }
  const movements = DB.getStockMovements().reverse();
  res.json({ success: true, movements });
});

app.post('/api/stock/entry', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'stock.entry')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à enregistrer une entrée de stock." });
  }
  const {
    product_id,
    quantite,
    quantite_unite = 'carton',
    prix_achat_ht,
    prix_unite = 'm2',
    supplier_id,
    num_bl_fournisseur,
    depot_id,
    observations
  } = req.body;

  if (!product_id || !quantite || Number(quantite) <= 0) {
    return res.status(400).json({ success: false, message: "Article et quantité positive requis" });
  }

  const products = DB.getProducts();
  const prod = products.find(p => p.id === product_id);
  if (!prod) return res.status(404).json({ success: false, message: "Article introuvable" });

  const categories = DB.getCategories ? DB.getCategories() : [];
  const isTile = isTileProductBackend(prod, categories);
  const m2PerCtn = getProductM2PerCartonBackend(prod, categories);
  const pcsPerCtn = Number(prod.pieces_par_carton) || 0;

  const rawQty = Number(quantite);
  const isPieceQty = isTile && quantite_unite === 'piece' && pcsPerCtn > 1;
  const qty = isPieceQty
    ? Math.round((rawQty / pcsPerCtn) * 10000) / 10000
    : Math.round(rawQty * 10000) / 10000;

  const oldStock = Number(prod.stock_actuel) || 0;
  const newStock = Math.round((oldStock + qty) * 10000) / 10000;

  const oldPrice = Number(prod.prix_achat_ht) || 0;
  let newPump = oldPrice;
  let newPriceRecorded = oldPrice;

  // Mise à jour du PUMP (toujours stocké en FCFA/m² pour les carreaux, FCFA/unité pour les autres)
  if (prix_achat_ht && Number(prix_achat_ht) > 0) {
    const rawPrice = Number(prix_achat_ht);
    newPriceRecorded = (isTile && prix_unite === 'carton' && m2PerCtn > 0)
      ? Math.round(rawPrice / m2PerCtn)
      : Math.round(rawPrice);
    prod.dernier_prix_achat = newPriceRecorded;
    if (newStock > 0) {
      newPump = Math.round(((Math.max(0, oldStock) * oldPrice) + (qty * newPriceRecorded)) / newStock);
      prod.prix_achat_ht = newPump;
    } else {
      prod.prix_achat_ht = newPriceRecorded;
      newPump = newPriceRecorded;
    }
  }

  prod.stock_actuel = newStock;
  if (supplier_id && String(supplier_id).trim()) {
    const supIds = normalizeProductSupplierIds(prod.supplier_ids, prod.fournisseur_id);
    if (!supIds.includes(String(supplier_id).trim())) {
      supIds.push(String(supplier_id).trim());
    }
    prod.supplier_ids = supIds;
    prod.fournisseur_id = supIds[0] || '';
  }
  DB.saveProducts(products);

  const surfaceTotaleM2 = isTile ? Math.round(qty * m2PerCtn * 100) / 100 : null;
  const coutTotalLot = Math.round(qty * (isTile ? m2PerCtn : 1) * newPriceRecorded);
  const priceSuffix = isTile ? ' F/m²' : ' F';
  const qtyLabel = isPieceQty
    ? `${rawQty} pièce(s) (${qty} ctn${surfaceTotaleM2 ? ` / ${surfaceTotaleM2} m²` : ''})`
    : `${qty} ${prod.unite_stock || ''}${surfaceTotaleM2 ? ` (${surfaceTotaleM2} m²)` : ''}`;

  const stockMovements = DB.getStockMovements();
  const mvt = {
    id: "MVT-REC-" + Date.now(),
    date: new Date().toISOString(),
    type: "ENTREE_FOURNISSEUR",
    product_id: prod.id,
    product_name: prod.name,
    quantite: qty,
    quantite_saisie: isPieceQty ? rawQty : qty,
    quantite_unite: isPieceQty ? 'piece' : (prod.unite_stock || 'carton'),
    is_tile_m2: isTile,
    surface_totale_m2: surfaceTotaleM2,
    prix_achat_unitaire: newPriceRecorded,
    prix_unite: isTile ? 'm2' : (prod.unite_stock || 'unite'),
    cout_total_lot: coutTotalLot,
    ancien_pump: oldPrice,
    nouveau_pump: newPump,
    depot_id: resolveStorageLocation(depot_id, prod.depot_id),
    user_name: authUser ? authUser.name : "Gestionnaire",
    reference_document: num_bl_fournisseur || "BL-FOURN",
    motif: `Réception (${supplier_id || 'Direct'}) BL: ${num_bl_fournisseur || 'N/A'} — ${qtyLabel}. Nouveau PUMP: ${newPump.toLocaleString()}${priceSuffix} (lot: ${newPriceRecorded.toLocaleString()}${priceSuffix}${coutTotalLot > 0 ? `, total ${coutTotalLot.toLocaleString()} F` : ''}). ${observations || ''}`.trim()
  };
  stockMovements.push(mvt);
  DB.saveStockMovements(stockMovements);

  DB.logAudit(
    authUser,
    "RECEPTION_FOURNISSEUR",
    `Entrée en stock de ${qtyLabel} pour ${prod.name} (BL: ${num_bl_fournisseur || 'N/A'}). PUMP recalculé : ${newPump.toLocaleString()}${priceSuffix} (Ancien: ${oldPrice.toLocaleString()}${priceSuffix}, Lot: ${newPriceRecorded.toLocaleString()}${priceSuffix}).`,
    "STOCK"
  );

  res.json({
    success: true,
    product: prod,
    movement: mvt,
    old_pump: oldPrice,
    new_pump: newPump,
    lot_price: newPriceRecorded,
    is_tile_m2: isTile,
    surface_totale_m2: surfaceTotaleM2,
    cout_total_lot: coutTotalLot,
    old_stock: oldStock,
    new_stock: newStock
  });
});

// Transfert inter-dépôts (Dépôt Central -> Showroom Ndokoti)
app.post('/api/stock/transfer', (req, res) => {
  const authUser = getAuthUser(req);
  const { product_id, quantite, depot_source, depot_dest, observations } = req.body;

  if (!product_id || !quantite || Number(quantite) <= 0 || !depot_source || !depot_dest) {
    return res.status(400).json({ success: false, message: "Données de transfert incomplètes" });
  }

  if (depot_source === depot_dest) {
    return res.status(400).json({ success: false, message: "Les dépôts source et destination doivent être différents" });
  }

  const products = DB.getProducts();
  const prod = products.find(p => p.id === product_id);
  if (!prod) return res.status(404).json({ success: false, message: "Article introuvable" });

  const qty = Number(quantite);
  if (prod.stock_actuel < qty) {
    return res.status(400).json({ success: false, message: "Stock insuffisant pour ce transfert" });
  }

  const stockMovements = DB.getStockMovements();
  const transferDoc = "TRF-" + Date.now();

  stockMovements.push({
    id: "MVT-TRF-OUT-" + Date.now(),
    date: new Date().toISOString(),
    type: "TRANSFERT_INTER_DEPOT_SORTIE",
    product_id: prod.id,
    product_name: prod.name,
    quantite: -qty,
    depot_id: depot_source,
    user_name: authUser ? authUser.name : "Magasinier",
    reference_document: transferDoc,
    motif: `Transfert vers ${depot_dest}. ${observations || ''}`
  });

  stockMovements.push({
    id: "MVT-TRF-IN-" + Date.now(),
    date: new Date().toISOString(),
    type: "TRANSFERT_INTER_DEPOT_ENTREE",
    product_id: prod.id,
    product_name: prod.name,
    quantite: qty,
    depot_id: depot_dest,
    user_name: authUser ? authUser.name : "Magasinier",
    reference_document: transferDoc,
    motif: `Transfert reçu depuis ${depot_source}. ${observations || ''}`
  });

  DB.saveStockMovements(stockMovements);
  DB.logAudit(authUser, "TRANSFERT_DEPOT", `Transfert de ${qty} ${prod.unite_stock} de ${depot_source} vers ${depot_dest}`, "LOGISTIQUE");

  res.json({ success: true, message: "Transfert inter-dépôts enregistré avec succès" });
});

// ==========================================
// 8. DEVIS & PROFORMAS (INSPIRÉ WAVESOFT)
// ==========================================
app.get('/api/quotes', (req, res) => {
  res.json({ success: true, quotes: DB.getQuotes().reverse() });
});

app.post('/api/quotes', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'quotes.manage')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à créer un devis." });
  }
  const { client, client_id, items, remise_globale_fcfa, motif_remise, observations, validite_jours } = req.body;

  if (!items || !items.length) {
    return res.status(400).json({ success: false, message: "Veuillez ajouter au moins un article au devis" });
  }

  const quotes = DB.getQuotes();
  const company = DB.getCompany();
  const clients = DB.getClients();
  const rawQuoteClient = client || clients.find(c => c.id === client_id) || { name: "Client Comptoir Particulier" };
  const { client: resolvedClient, autoCreated: autoCreatedClient } = resolveOrAutoPromoteBuyerClient(rawQuoteClient, authUser);

  const tvaRatePct = company.tva_active ? (Number(company.tva_rate) || 19.25) : 0;
  const tvaFactor = 1 + (tvaRatePct / 100);
  let gross_ttc = 0;
  const normalizedItems = [];

  const productsAll = DB.getProducts();
  const categoriesAll = DB.getCategories ? DB.getCategories() : [];
  for (const it of items) {
    const qty = Number(it.quantite) || 0;
    if (qty <= 0) {
      return res.status(400).json({ success: false, message: `Quantité invalide pour « ${it.name || 'un article'} ».` });
    }
    const rawUnitTtc = (it.prix_unitaire_ttc !== undefined && it.prix_unitaire_ttc !== '' && it.prix_unitaire_ttc !== null)
      ? Number(it.prix_unitaire_ttc)
      : (Number(it.prix_unitaire_ht) || 0) * tvaFactor;
    if (!rawUnitTtc || rawUnitTtc <= 0) {
      return res.status(400).json({ success: false, message: `Veuillez saisir un prix unitaire négocié (> 0 FCFA) pour « ${it.name || 'cet article'} ».` });
    }
    const prodObj = it.is_prestation ? null : productsAll.find(p => p.id === it.product_id);
    const isTileM2 = !it.is_prestation && (
      it.is_tile_m2 === true ||
      (it.is_tile_m2 !== false && prodObj && isTileProductBackend(prodObj, categoriesAll))
    );
    const m2Factor = isTileM2
      ? (Number(it.surface_par_carton_m2) > 0 ? Number(it.surface_par_carton_m2) : getProductM2PerCartonBackend(prodObj, categoriesAll))
      : 1;
    const unitTtc = Math.round(rawUnitTtc);
    const unitHt = company.tva_active ? Math.round(unitTtc / tvaFactor) : unitTtc;
    const lineTtc = Math.round(unitTtc * qty * m2Factor);
    const lineHt = Math.round(unitHt * qty * m2Factor);
    gross_ttc += lineTtc;
    normalizedItems.push({
      ...it,
      is_tile_m2: isTileM2,
      surface_par_carton_m2: isTileM2 ? m2Factor : 1,
      surface_totale_m2: isTileM2 ? Math.round(qty * m2Factor * 100) / 100 : null,
      prix_unitaire_ttc: unitTtc,
      prix_unitaire_ht: unitHt,
      total_ttc: lineTtc,
      total_ht: lineHt
    });
  }

  const remise = Math.max(0, Math.round(Number(remise_globale_fcfa) || 0));
  const total_ttc = Math.max(0, Math.round(gross_ttc - remise));
  const net_ht = company.tva_active ? Math.round(total_ttc / tvaFactor) : total_ttc;
  const tva_montant = total_ttc - net_ht;
  const total_ht = company.tva_active ? Math.round(gross_ttc / tvaFactor) : Math.round(gross_ttc);

  const year = new Date().getFullYear();
  const quoteNumber = `DEV-${year}-${String(quotes.length + 1).padStart(4, '0')}`;

  const quote = {
    id: "QUO-" + Date.now(),
    quote_number: quoteNumber,
    date: new Date().toISOString(),
    validite_jours: Number(validite_jours) || 15,
    vendeur_id: authUser ? authUser.id : null,
    vendeur_name: authUser ? authUser.name : "Boutique",
    vendeur_code: resolveUserAcronym(authUser),
    client: resolvedClient,
    items: normalizedItems,
    total_ht: total_ht,
    remise_fcfa: remise,
    motif_remise: motif_remise || "",
    net_ht: net_ht,
    tva_montant: tva_montant,
    total_ttc: total_ttc,
    statut: "EN_ATTENTE", // EN_ATTENTE, ACCEPTE, CONVERTI, EXPIRE
    observations: observations || ""
  };

  quotes.push(quote);
  DB.saveQuotes(quotes);

  DB.logAudit(authUser, "CREATION_DEVIS", `Création Devis ${quoteNumber} pour ${quote.client.name} : ${total_ttc.toLocaleString()} FCFA (Validité ${quote.validite_jours}j)`, "VENTE");
  res.json({ success: true, quote, auto_created_client: autoCreatedClient || null });
});

// Conversion d'un devis en Vente Directe
app.post('/api/quotes/:id/convert-to-sale', (req, res) => {
  const authUser = getAuthUser(req);
  const quotes = DB.getQuotes();
  const quote = quotes.find(q => q.id === req.params.id || q.quote_number === req.params.id);
  if (!quote) return res.status(404).json({ success: false, message: "Devis introuvable" });

  quote.statut = "CONVERTI";
  DB.saveQuotes(quotes);

  DB.logAudit(authUser, "CONVERSION_DEVIS_VENTE", `Devis ${quote.quote_number} converti en vente directe`, "VENTE");
  res.json({ success: true, quote });
});

// Conversion d'un devis en Commande avec Acompte / Plan Mensualités
app.post('/api/quotes/:id/convert-to-order', (req, res) => {
  const authUser = getAuthUser(req);
  const quotes = DB.getQuotes();
  const quote = quotes.find(q => q.id === req.params.id || q.quote_number === req.params.id);
  if (!quote) return res.status(404).json({ success: false, message: "Devis introuvable" });

  quote.statut = "CONVERTI";
  DB.saveQuotes(quotes);

  DB.logAudit(authUser, "CONVERSION_DEVIS_COMMANDE", `Devis ${quote.quote_number} converti en commande client`, "VENTE");
  res.json({ success: true, quote });
});

app.delete('/api/quotes/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'quotes.manage')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à supprimer un devis." });
  }
  const quotes = DB.getQuotes();
  const idx = quotes.findIndex(q => q.id === req.params.id || q.quote_number === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: "Devis introuvable." });
  const deleted = quotes.splice(idx, 1)[0];
  DB.saveQuotes(quotes);
  DB.logAudit(authUser, "SUPPRESSION_DEVIS", `Suppression du devis ${deleted.quote_number}`, "VENTE");
  res.json({ success: true, message: `Devis ${deleted.quote_number} supprimé.` });
});

// ==========================================
// 9. CAISSE & SITUATION JOURNALIÈRE (BILLETAGE FCFA)
// ==========================================
app.get('/api/cash/status', (req, res) => {
  const authUser = getAuthUser(req);
  if (authUser && authUser.role === 'commercial') {
    return res.status(403).json({ success: false, message: "Accès non autorisé" });
  }

  const sessions = DB.getCashSessions();
  const active = sessions.find(s => s.statut === 'OUVERTE') || null;
  const allExpenses = DB.getCashExpenses();
  const sales = DB.getSales();
  const supplierOrders = getUnifiedSupplierOrders(sales);
  const customerOrders = DB.getCustomerOrders();
  const clientCredits = DB.getClientCredits();
  const products = DB.getProducts();
  const allUsers = DB.getUsers();

  const now = new Date();
  const todayStr = now.toISOString().split('T')[0];

  const todayExpenses = allExpenses.filter(e => e && e.date && String(e.date).startsWith(todayStr));
  const todaySales = sales.filter(s => s && s.date && String(s.date).startsWith(todayStr));
  const todaySaleIds = new Set(todaySales.map(s => s.id));
  const todaySaleInvs = new Set(todaySales.map(s => s.invoice_number).filter(Boolean));

  // Synthèse financière de la journée (Encaissé, Vendu, Commandes fournisseurs, Achat matériel, Transport, Restes à solder, Reste en caisse & Marge)
  let ventesJourTtc = 0;
  let encaisseVentesJour = 0;
  let resteClientJour = 0;
  let coutAchatStockVendu = 0;
  let coutAchatCommandesVendu = 0;

  const ordersLinkedToTodaySales = supplierOrders.filter(o =>
    (o.sale_id && todaySaleIds.has(o.sale_id)) ||
    (o.invoice_number && todaySaleInvs.has(o.invoice_number))
  );
  const todayCreatedOrders = supplierOrders.filter(o =>
    (o.date_commande && String(o.date_commande).startsWith(todayStr)) ||
    (o.sale_id && todaySaleIds.has(o.sale_id)) ||
    (o.invoice_number && todaySaleInvs.has(o.invoice_number))
  );

  // Dédupliquer les commandes pertinentes pour la journée
  const uniqueTodayOrdersMap = new Map();
  todayCreatedOrders.forEach(o => { if (o && o.id) uniqueTodayOrdersMap.set(o.id, o); });
  const uniqueTodayOrders = Array.from(uniqueTodayOrdersMap.values());

  todaySales.forEach(s => {
    const tot = Number(s.total_ttc) || 0;
    const paid = (s.reglement && s.reglement.montant_paye !== undefined)
      ? Number(s.reglement.montant_paye)
      : Number(s.montant_paye !== undefined ? s.montant_paye : tot);
    const rest = (s.reglement && s.reglement.montant_credit !== undefined)
      ? Number(s.reglement.montant_credit)
      : Math.max(0, tot - paid);

    ventesJourTtc += tot;
    encaisseVentesJour += paid;
    resteClientJour += rest;

    (s.items || []).forEach(it => {
      if (!it || it.is_prestation) return;
      const qty = Number(it.quantite) || 0;
      const prod = products.find(p => p.id === it.product_id);
      const unitBuy = Number(it.prix_achat_unitaire) || Number(it.prix_achat_ht) || (prod ? (Number(prod.prix_achat_ht) || Number(prod.pump) || Number(prod.dernier_prix_achat) || 0) : 0);
      const lineBuy = Math.round(unitBuy * qty);
      const isSupplierItem = Boolean(
        it.supplier_order_id ||
        it.supplier_order_number ||
        String(it.statut_livraison || '').toUpperCase() === 'A_COMMANDER' ||
        String(it.statut_livraison || '').toUpperCase() === 'COMMANDE' ||
        Number(it.quantite_a_commander || 0) > 0
      );
      if (isSupplierItem) {
        coutAchatCommandesVendu += lineBuy;
      } else {
        coutAchatStockVendu += lineBuy;
      }
    });
  });

  // Encaissements supplémentaires reçus aujourd'hui :
  // 1) Règlements de crédits / reliquats sur des ventes antérieures
  let encaisseRelancesJour = 0;
  const extraTodayReceipts = [];
  const countedSalePaymentIds = new Set();
  sales.forEach(s => {
    if (!s || todaySaleIds.has(s.id)) return;
    (s.paiements_client || []).forEach(p => {
      if (p && p.date && String(p.date).startsWith(todayStr) && Number(p.montant) > 0) {
        const amt = Number(p.montant) || 0;
        encaisseRelancesJour += amt;
        countedSalePaymentIds.add(s.id);
        const uName = p.user_name || s.vendeur_name || 'Boutique';
        extraTodayReceipts.push({
          id: s.id,
          invoice_number: s.invoice_number,
          date: p.date,
          client_id: s.client ? s.client.id : '',
          client_name: s.client ? s.client.name : 'Client',
          mode_paiement: p.mode || 'especes',
          montant_paye: amt,
          type_vente: 'Règlement Reliquat / Crédit',
          kind: 'sale_payment',
          vendeuse: uName,
          vendeur_name: uName,
          vendeur_code: p.user_code || resolveUserAcronym(p.user_id || uName, allUsers)
        });
      }
    });
  });
  // Crédits clients non liés à une vente qui auraient eu un versement aujourd'hui
  clientCredits.forEach(c => {
    if (!c) return;
    if (c.sale_id && (todaySaleIds.has(c.sale_id) || countedSalePaymentIds.has(c.sale_id))) return;
    (c.versements || []).forEach(v => {
      if (v && v.date && String(v.date).startsWith(todayStr) && Number(v.montant) > 0) {
        const amt = Number(v.montant) || 0;
        encaisseRelancesJour += amt;
        extraTodayReceipts.push({
          id: c.sale_id || c.id,
          invoice_number: c.invoice_number || c.id,
          date: v.date,
          client_id: c.client_id || '',
          client_name: c.client_name || 'Client',
          mode_paiement: v.mode || 'especes',
          montant_paye: amt,
          type_vente: 'Règlement Crédit Client',
          kind: 'credit_payment',
          vendeuse: 'Boutique',
          vendeur_name: 'Boutique',
          vendeur_code: 'BQ'
        });
      }
    });
  });

  // 2) Versements de Mensualités / Plans d'épargne matériaux encaissés aujourd'hui
  let encaisseMensualitesJour = 0;
  let nbMensualitesJour = 0;
  customerOrders.forEach(ord => {
    if (!ord) return;
    const vers = Array.isArray(ord.versements) ? ord.versements : [];
    if (vers.length > 0) {
      vers.forEach(v => {
        if (v && v.date && String(v.date).startsWith(todayStr) && Number(v.montant) > 0) {
          const amt = Number(v.montant) || 0;
          encaisseMensualitesJour += amt;
          nbMensualitesJour++;
          const uName = v.encaisse_par || ord.created_by || 'Boutique';
          extraTodayReceipts.push({
            id: ord.id,
            invoice_number: ord.order_number || ord.id,
            date: v.date,
            client_id: ord.client ? ord.client.id : '',
            client_name: ord.client ? ord.client.name : 'Client',
            mode_paiement: v.mode || 'especes',
            montant_paye: amt,
            type_vente: ord.type_commande === 'PLAN_EPARGNE_MENSUALITES'
              ? `Mensualité (Tranche #${v.numero_tranche || 1})`
              : `Avance Commande (${ord.order_number})`,
            kind: 'mensualite',
            vendeuse: uName,
            vendeur_name: uName,
            vendeur_code: resolveUserAcronym(uName, allUsers)
          });
        }
      });
    } else if (ord.date_commande && String(ord.date_commande).startsWith(todayStr) && Number(ord.acompte_verse) > 0) {
      const amt = Number(ord.acompte_verse) || 0;
      encaisseMensualitesJour += amt;
      nbMensualitesJour++;
      const uName = ord.created_by || 'Boutique';
      extraTodayReceipts.push({
        id: ord.id,
        invoice_number: ord.order_number || ord.id,
        date: ord.date_commande,
        client_id: ord.client ? ord.client.id : '',
        client_name: ord.client ? ord.client.name : 'Client',
        mode_paiement: (ord.acompte_reglement && ord.acompte_reglement.mode) || 'especes',
        montant_paye: amt,
        type_vente: ord.type_commande === 'PLAN_EPARGNE_MENSUALITES' ? 'Acompte Plan Mensualités' : 'Acompte Commande',
        kind: 'mensualite',
        vendeuse: uName,
        vendeur_name: uName,
        vendeur_code: resolveUserAcronym(uName, allUsers)
      });
    }
  });

  // Commandes fournisseurs de la journée (avances versées aujourd'hui + transport)
  let verseFournisseursJour = 0;
  let fraisTransportJour = 0;
  let totalCommandesFournisseursCreesJour = 0;
  uniqueTodayOrders.forEach(o => {
    totalCommandesFournisseursCreesJour += Number(o.total_ht) || 0;
    fraisTransportJour += Number(o.frais_transport) || 0;
    if (Array.isArray(o.paiements_fournisseur) && o.paiements_fournisseur.length > 0) {
      o.paiements_fournisseur.forEach(pf => {
        if (pf && pf.date && String(pf.date).startsWith(todayStr)) {
          verseFournisseursJour += Number(pf.montant) || 0;
        }
      });
    } else if (o.date_commande && String(o.date_commande).startsWith(todayStr)) {
      verseFournisseursJour += Number(o.montant_avance_verse) || 0;
    }
  });
  // Inclure aussi les versements faits aujourd'hui sur d'anciennes commandes fournisseurs
  supplierOrders.forEach(o => {
    if (!o || uniqueTodayOrdersMap.has(o.id)) return;
    (o.paiements_fournisseur || []).forEach(pf => {
      if (pf && pf.date && String(pf.date).startsWith(todayStr)) {
        verseFournisseursJour += Number(pf.montant) || 0;
      }
    });
  });

  // Suivi consolidé des Restes à Solder Clients (toutes factures non soldées + crédits + plans mensualités actifs)
  const pendingClientBalances = [];
  const seenUnpaidSaleIds = new Set();
  let resteASolderVentesTotal = 0;
  let resteASolderVentesCount = 0;
  let resteASolderMensualitesTotal = 0;
  let resteASolderMensualitesCount = 0;

  sales.forEach(s => {
    if (!s) return;
    const tot = Number(s.total_ttc) || 0;
    const paid = (s.reglement && s.reglement.montant_paye !== undefined) ? Number(s.reglement.montant_paye) : tot;
    const rest = (s.reglement && s.reglement.montant_credit !== undefined) ? Number(s.reglement.montant_credit) : Math.max(0, tot - paid);
    if (rest > 0) {
      seenUnpaidSaleIds.add(s.id);
      resteASolderVentesTotal += rest;
      resteASolderVentesCount++;
      pendingClientBalances.push({
        kind: 'sale',
        id: s.id,
        ref: s.invoice_number || s.id,
        date: s.date,
        is_today: Boolean(s.date && String(s.date).startsWith(todayStr)),
        client_id: s.client ? s.client.id : '',
        client_name: s.client ? s.client.name : 'Client',
        client_phone: s.client ? (s.client.phone || '') : '',
        total: tot,
        paye: paid,
        reste: rest,
        echeance: (s.reglement && s.reglement.date_echeance) || ''
      });
    }
  });

  clientCredits.forEach(c => {
    if (!c || c.statut === 'SOLDE') return;
    if (c.sale_id && seenUnpaidSaleIds.has(c.sale_id)) return;
    const rest = Number(c.solde_restant_du) || 0;
    if (rest > 0) {
      resteASolderVentesTotal += rest;
      resteASolderVentesCount++;
      pendingClientBalances.push({
        kind: 'credit',
        id: c.id,
        sale_id: c.sale_id || '',
        ref: c.invoice_number || c.id,
        date: c.date_creation,
        is_today: Boolean(c.date_creation && String(c.date_creation).startsWith(todayStr)),
        client_id: c.client_id || '',
        client_name: c.client_name || 'Client',
        client_phone: c.client_phone || '',
        total: Number(c.montant_total_facture) || rest,
        paye: Number(c.montant_solde) || 0,
        reste: rest,
        echeance: c.date_echeance || ''
      });
    }
  });

  customerOrders.forEach(ord => {
    if (!ord || ord.statut === 'LIVRE_ET_SOLDE' || ord.statut === 'ANNULEE') return;
    const rest = Number(ord.solde_restant) || 0;
    if (rest > 0) {
      resteASolderMensualitesTotal += rest;
      resteASolderMensualitesCount++;
      pendingClientBalances.push({
        kind: 'mensualite',
        id: ord.id,
        ref: ord.order_number || ord.id,
        date: ord.date_commande,
        is_today: Boolean(ord.date_commande && String(ord.date_commande).startsWith(todayStr)),
        client_id: ord.client ? ord.client.id : '',
        client_name: ord.client ? ord.client.name : 'Client',
        client_phone: ord.client ? (ord.client.phone || '') : '',
        total: Number(ord.total_ttc) || 0,
        paye: Number(ord.cumul_versements !== undefined ? ord.cumul_versements : ord.acompte_verse) || 0,
        reste: rest,
        echeance: ord.date_livraison_prevue || ''
      });
    }
  });

  pendingClientBalances.sort((a, b) => {
    if (a.is_today !== b.is_today) return a.is_today ? -1 : 1;
    return (b.reste || 0) - (a.reste || 0);
  });

  const depensesBoutiqueJour = todayExpenses.reduce((sum, e) => sum + (Number(e.montant) || 0), 0);
  const partCommandesFournisseurs = coutAchatCommandesVendu;
  const coutAchatMaterielVendu = coutAchatStockVendu + coutAchatCommandesVendu;
  const encaisseTotalJour = encaisseVentesJour + encaisseRelancesJour + encaisseMensualitesJour;
  // Marge nette basée sur l'ENCAISSÉ du jour (sans inclure les créances clients impayées)
  const margeNetteEncaisseeJour = encaisseTotalJour - coutAchatMaterielVendu - fraisTransportJour - depensesBoutiqueJour;
  // Marge potentielle informative (si tout avait été soldé)
  const margePotentielleVentesJour = ventesJourTtc - coutAchatMaterielVendu - fraisTransportJour - depensesBoutiqueJour;
  // Reste réel en caisse issu des flux physiques du jour (Encaissé total - Versé fournisseurs - Transport - Petites dépenses)
  const netReelCaisseJour = encaisseTotalJour - verseFournisseursJour - fraisTransportJour - depensesBoutiqueJour;

  const todaySummary = {
    date: todayStr,
    nb_ventes_jour: todaySales.length,
    ventes_jour_ttc: ventesJourTtc,
    encaisse_ventes_jour: encaisseVentesJour,
    encaisse_relances_jour: encaisseRelancesJour,
    encaisse_mensualites_jour: encaisseMensualitesJour,
    nb_mensualites_jour: nbMensualitesJour,
    encaisse_total_jour: encaisseTotalJour,
    reste_client_jour: resteClientJour,
    reste_a_solder_ventes_total: resteASolderVentesTotal,
    reste_a_solder_ventes_count: resteASolderVentesCount,
    reste_a_solder_mensualites_total: resteASolderMensualitesTotal,
    reste_a_solder_mensualites_count: resteASolderMensualitesCount,
    reste_a_solder_global: resteASolderVentesTotal + resteASolderMensualitesTotal,
    part_commandes_fournisseurs: partCommandesFournisseurs,
    total_commandes_fournisseurs_jour: totalCommandesFournisseursCreesJour,
    nb_commandes_fournisseurs_jour: ordersLinkedToTodaySales.length || uniqueTodayOrders.length,
    verse_fournisseurs_jour: verseFournisseursJour,
    cout_achat_stock_vendu: coutAchatStockVendu,
    cout_achat_materiel_vendu: coutAchatMaterielVendu,
    frais_transport_jour: fraisTransportJour,
    depenses_boutique_jour: depensesBoutiqueJour,
    reste_potentiel_caisse: margeNetteEncaisseeJour,
    marge_nette_ventes_jour: margeNetteEncaisseeJour,
    marge_nette_encaissee_jour: margeNetteEncaisseeJour,
    marge_potentielle_ventes_jour: margePotentielleVentesJour,
    net_reel_caisse_jour: netReelCaisseJour
  };

  // Encaissements et règlements enregistrés aujourd'hui (Ventes comptoir, acomptes, crédits et mensualités)
  const todaySaleReceipts = todaySales.map(s => {
    const sellerName = s.vendeur_name || s.caissier_name || s.vendeuse_name || 'Boutique';
    const sellerCode = s.vendeur_code || s.caissier_code || resolveUserAcronym(s.vendeur_id || sellerName, allUsers);
    const paidAmt = (s.reglement && s.reglement.montant_paye !== undefined)
      ? Number(s.reglement.montant_paye)
      : Number(s.montant_paye !== undefined ? s.montant_paye : s.total_ttc);
    const restAmt = (s.reglement && s.reglement.montant_credit !== undefined)
      ? Number(s.reglement.montant_credit)
      : Math.max(0, (Number(s.total_ttc) || 0) - paidAmt);
    return {
      id: s.id,
      invoice_number: s.invoice_number,
      date: s.date,
      client_id: s.client ? s.client.id : '',
      client_name: s.client ? s.client.name : "Client Comptoir",
      mode_paiement: (s.reglement && s.reglement.mode) || s.mode_paiement || 'especes',
      montant_paye: paidAmt || 0,
      reste_a_payer: restAmt,
      kind: 'sale',
      type_vente: restAmt > 0
        ? (paidAmt > 0 ? `Avance (Reste ${restAmt.toLocaleString()} F)` : `Payer plus tard (${restAmt.toLocaleString()} F)`)
        : (s.has_backorder ? 'Vente Mixte / Commande' : 'Vente Directe Comptoir'),
      vendeuse: sellerName,
      vendeur_name: sellerName,
      vendeur_code: sellerCode
    };
  });

  const todayReceipts = [...todaySaleReceipts, ...extraTodayReceipts].sort((a, b) => {
    const ta = a.date ? new Date(a.date).getTime() : 0;
    const tb = b.date ? new Date(b.date).getTime() : 0;
    return tb - ta;
  });

  res.json({ success: true, activeSession: active, todayExpenses, todayReceipts, todaySummary, pendingClientBalances });
});

app.post('/api/cash/open', (req, res) => {
  const authUser = getAuthUser(req);
  const { solde_ouverture } = req.body;

  const sessions = DB.getCashSessions();
  const active = sessions.find(s => s.statut === 'OUVERTE');
  if (active) {
    return res.status(400).json({ success: false, message: "Une session de caisse est déjà ouverte" });
  }

  const newSession = {
    id: "SESS-" + Date.now(),
    date_ouverture: new Date().toISOString(),
    caissier_id: authUser ? authUser.id : "usr_caissier_1",
    caissier_name: authUser ? authUser.name : "Caissière Principale",
    solde_ouverture: Number(solde_ouverture) || 0,
    encaissements_par_mode: {
      especes: 0,
      momo: 0,
      orange_money: 0,
      virement: 0,
      cheque: 0,
      credit: 0
    },
    total_encaissements: 0,
    total_depenses: 0,
    statut: "OUVERTE"
  };

  sessions.push(newSession);
  DB.saveCashSessions(sessions);
  DB.logAudit(authUser, "OUVERTURE_CAISSE", `Ouverture de caisse avec fond de roulement : ${(Number(solde_ouverture) || 0).toLocaleString()} FCFA`, "FINANCE");

  res.json({ success: true, session: newSession });
});

app.post('/api/cash/expenses', (req, res) => {
  const authUser = getAuthUser(req);
  const { montant, motif, beneficiaire, categorie } = req.body;

  if (!montant || Number(montant) <= 0 || !motif) {
    return res.status(400).json({ success: false, message: "Montant et motif requis" });
  }

  const expenses = DB.getCashExpenses();
  const sessions = DB.getCashSessions();
  const active = sessions.find(s => s.statut === 'OUVERTE');

  const expense = {
    id: "EXP-" + Date.now(),
    date: new Date().toISOString(),
    session_id: active ? active.id : null,
    montant: Number(montant),
    motif: motif,
    beneficiaire: beneficiaire || "Prestataire",
    categorie: categorie || "Manutention / Dockers", // Manutention, Carburant, Frais divers
    user_name: authUser ? authUser.name : "Caissier"
  };

  expenses.push(expense);
  DB.saveCashExpenses(expenses);

  if (active) {
    active.total_depenses = (active.total_depenses || 0) + expense.montant;
    DB.saveCashSessions(sessions);
  }

  DB.logAudit(authUser, "DEPENSE_CAISSE", `Décaissement de ${expense.montant.toLocaleString()} FCFA pour : ${motif} (${beneficiaire})`, "FINANCE");
  res.json({ success: true, expense });
});

// Modifier une dépense de caisse (Réservé Directeur et au-dessus)
app.put('/api/cash/expenses/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isDirectorOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Modification d'une dépense réservée au Directeur et aux profils supérieurs." });
  }
  const expenses = DB.getCashExpenses();
  const idx = expenses.findIndex(e => e.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: "Dépense introuvable." });

  const prev = expenses[idx];
  const oldAmount = Number(prev.montant) || 0;
  const nextAmount = req.body.montant !== undefined ? Math.max(0, Number(req.body.montant) || 0) : oldAmount;
  if (nextAmount <= 0) return res.status(400).json({ success: false, message: "Montant invalide." });

  expenses[idx] = {
    ...prev,
    montant: nextAmount,
    motif: req.body.motif !== undefined ? String(req.body.motif).trim() : prev.motif,
    beneficiaire: req.body.beneficiaire !== undefined ? String(req.body.beneficiaire).trim() : prev.beneficiaire,
    categorie: req.body.categorie !== undefined ? String(req.body.categorie).trim() : prev.categorie,
    updated_at: new Date().toISOString(),
    updated_by: authUser ? authUser.name : 'Direction'
  };
  DB.saveCashExpenses(expenses);

  const delta = nextAmount - oldAmount;
  if (delta !== 0) {
    const sessions = DB.getCashSessions();
    const targetSession = sessions.find(s => (prev.session_id && s.id === prev.session_id) || s.statut === 'OUVERTE');
    if (targetSession) {
      targetSession.total_depenses = Math.max(0, (Number(targetSession.total_depenses) || 0) + delta);
      DB.saveCashSessions(sessions);
    }
  }

  DB.logAudit(authUser, "MODIFICATION_DEPENSE", `Modification dépense ${prev.id} : ${oldAmount.toLocaleString()} F -> ${nextAmount.toLocaleString()} FCFA (${expenses[idx].motif}).`, "FINANCE");
  res.json({ success: true, expense: expenses[idx], message: "Dépense modifiée avec succès." });
});

// Supprimer une dépense de caisse (Réservé Directeur et au-dessus)
app.delete('/api/cash/expenses/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isDirectorOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Suppression d'une dépense réservée au Directeur et aux profils supérieurs." });
  }
  const expenses = DB.getCashExpenses();
  const idx = expenses.findIndex(e => e.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: "Dépense introuvable." });

  const removed = expenses.splice(idx, 1)[0];
  DB.saveCashExpenses(expenses);

  const sessions = DB.getCashSessions();
  const targetSession = sessions.find(s => (removed.session_id && s.id === removed.session_id) || s.statut === 'OUVERTE');
  if (targetSession) {
    targetSession.total_depenses = Math.max(0, (Number(targetSession.total_depenses) || 0) - (Number(removed.montant) || 0));
    DB.saveCashSessions(sessions);
  }

  DB.logAudit(authUser, "SUPPRESSION_DEPENSE", `Suppression dépense ${removed.id} (${Number(removed.montant || 0).toLocaleString()} FCFA — ${removed.motif}).`, "FINANCE");
  res.json({ success: true, message: "Dépense supprimée." });
});

// Clôture de caisse avec grille de billetage FCFA
app.post('/api/cash/close', (req, res) => {
  const authUser = getAuthUser(req);
  const { billetage, observations } = req.body; // { b10000, b5000, b2000, b1000, b500, p500, p100, p50, p25 }

  const sessions = DB.getCashSessions();
  const active = sessions.find(s => s.statut === 'OUVERTE');
  if (!active) {
    return res.status(400).json({ success: false, message: "Aucune caisse ouverte à clôturer" });
  }

  // Calculate physical cash counted
  const b = billetage || {};
  const comptage_physique_especes =
    (Number(b.b10000) || 0) * 10000 +
    (Number(b.b5000) || 0) * 5000 +
    (Number(b.b2000) || 0) * 2000 +
    (Number(b.b1000) || 0) * 1000 +
    (Number(b.b500) || 0) * 500 +
    (Number(b.p500) || 0) * 500 +
    (Number(b.p100) || 0) * 100 +
    (Number(b.p50) || 0) * 50 +
    (Number(b.p25) || 0) * 25;

  const solde_theorique_especes = active.solde_ouverture + (active.encaissements_par_mode.especes || 0) - (active.total_depenses || 0);
  const ecart_caisse = comptage_physique_especes - solde_theorique_especes;

  active.date_cloture = new Date().toISOString();
  active.statut = "CLOTUREE";
  active.billetage = b;
  active.solde_theorique_especes = solde_theorique_especes;
  active.solde_reel_comptage = comptage_physique_especes;
  active.ecart_caisse = ecart_caisse;
  active.cloture_par = authUser ? authUser.name : "Caissier";
  active.observations_cloture = observations || "";

  DB.saveCashSessions(sessions);

  DB.logAudit(
    authUser,
    "CLOTURE_CAISSE",
    `Clôture de caisse : Compté ${comptage_physique_especes.toLocaleString()} FCFA (Théorique: ${solde_theorique_especes.toLocaleString()} FCFA, Écart: ${ecart_caisse.toLocaleString()} FCFA)`,
    "FINANCE"
  );

  res.json({ success: true, session: active });
});

// ==========================================
// 10. REMOTE PARTNER DASHBOARD & AUDIT (WAVESOFT)
// ==========================================
app.get('/api/dashboard/kpis', (req, res) => {
  const sales = DB.getSales() || [];
  const products = DB.getProducts() || [];
  const categories = DB.getCategories ? (DB.getCategories() || []) : [];
  const exitOrders = DB.getExitOrders() || [];
  const supplierOrders = getUnifiedSupplierOrders(sales);
  const accountingEntries = DB.getAccountingEntries ? (DB.getAccountingEntries() || []) : [];
  const cashSessions = DB.getCashSessions ? (DB.getCashSessions() || []) : [];
  const clientCredits = DB.getClientCredits ? (DB.getClientCredits() || []) : [];
  const customerOrders = DB.getCustomerOrders ? (DB.getCustomerOrders() || []) : [];
  const company = DB.getCompany() || {};

  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const currentMonthStr = todayStr.slice(0, 7);
  const currentYearStr = todayStr.slice(0, 4);

  const period = String((req.query && req.query.period) || 'all').toLowerCase();
  const customFrom = String((req.query && req.query.from) || '').slice(0, 10);
  const customTo = String((req.query && req.query.to) || '').slice(0, 10);

  let fromDateStr = '';
  let toDateStr = todayStr;
  let periodLabel = 'Cumul Global (Depuis le début)';

  if (period === 'today') {
    fromDateStr = todayStr;
    toDateStr = todayStr;
    periodLabel = "Aujourd'hui";
  } else if (period === '7d') {
    const d7 = new Date(now.getTime() - 6 * 86400000);
    fromDateStr = d7.toISOString().slice(0, 10);
    toDateStr = todayStr;
    periodLabel = '7 derniers jours';
  } else if (period === 'month') {
    fromDateStr = `${currentMonthStr}-01`;
    toDateStr = todayStr;
    periodLabel = 'Mois en cours';
  } else if (period === 'year') {
    fromDateStr = `${currentYearStr}-01-01`;
    toDateStr = todayStr;
    periodLabel = `Année ${currentYearStr}`;
  } else if (period === 'custom' && (customFrom || customTo)) {
    fromDateStr = customFrom || '2000-01-01';
    toDateStr = customTo || todayStr;
    periodLabel = `Du ${fromDateStr} au ${toDateStr}`;
  } else {
    fromDateStr = '';
    toDateStr = '';
    periodLabel = 'Cumul Global (Tout)';
  }

  const isInPeriod = (isoOrDate) => {
    if (!fromDateStr && !toDateStr) return true;
    const d = String(isoOrDate || '').slice(0, 10);
    if (!d) return false;
    if (fromDateStr && d < fromDateStr) return false;
    if (toDateStr && d > toDateStr) return false;
    return true;
  };

  let ca_jour = 0;
  let ca_mois = 0;

  // Métriques holistiques sur la période sélectionnée
  let total_vendu_fcfa = 0;
  let total_encaisse_ventes_fcfa = 0;
  let total_reste_clients_periode_fcfa = 0;
  let cout_achat_stock_fcfa = 0;
  let cout_achat_commandes_fcfa = 0;
  let frais_transport_fcfa = 0;
  let marge_brute_fcfa = 0;
  let marge_materialisee_fcfa = 0;
  let commissions_ventes_fcfa = 0;
  let ventes_periode_count = 0;

  const encaissements_par_mode = {
    especes: 0,
    momo: 0,
    orange_money: 0,
    virement: 0,
    cheque: 0,
    credit: 0
  };

  const productPerfMap = new Map();
  const categoryNameMap = new Map();
  categories.forEach(c => {
    if (c && c.id) categoryNameMap.set(c.id, c.name || c.id);
  });
  const catPerfMap = new Map();
  const recentSalesPeriod = [];

  sales.forEach(s => {
    const saleDateStr = String(s.date || '').slice(0, 10);
    const saleMonthStr = saleDateStr.slice(0, 7);
    const totalVente = Number(s.total_ttc) || 0;
    const reg = s.reglement || {};
    const montantPaye = reg.montant_paye !== undefined ? Number(reg.montant_paye) : totalVente;
    const resteClient = reg.montant_credit !== undefined ? Number(reg.montant_credit) : Math.max(0, totalVente - montantPaye);

    if (saleDateStr === todayStr) ca_jour += totalVente;
    if (saleMonthStr === currentMonthStr) ca_mois += totalVente;

    if (!isInPeriod(s.date)) return;
    ventes_periode_count++;
    total_vendu_fcfa += totalVente;
    total_encaisse_ventes_fcfa += montantPaye;
    total_reste_clients_periode_fcfa += resteClient;

    const linkedOrders = supplierOrders.filter(o => o.sale_id === s.id || o.invoice_number === s.invoice_number);
    let saleCostStock = 0;
    let saleCostOrders = 0;
    const saleTransport = linkedOrders.reduce((acc, o) => acc + (Number(o.frais_transport) || 0), 0);
    const saleComm = (s.commercial && Number(s.commercial.montant_commission_fcfa)) || 0;
    commissions_ventes_fcfa += saleComm;

    const saleItemsList = Array.isArray(s.items) ? s.items.filter(Boolean) : [];
    const saleItemsSellSum = saleItemsList.reduce((acc, it) => {
      const q = Number(it.quantite) || 0;
      const m2 = getStoredItemM2FactorBackend(it);
      return acc + (Number(it.total_ttc) || Math.round((Number(it.prix_unitaire_ttc) || 0) * q * m2));
    }, 0);
    const salePaidRatio = totalVente > 0 ? Math.min(1, Math.max(0, montantPaye / totalVente)) : 0;
    const saleDiscountRatio = (saleItemsSellSum > 0 && totalVente > 0) ? (totalVente / saleItemsSellSum) : 1;

    saleItemsList.forEach(it => {
      const qty = Number(it.quantite) || 0;
      const m2F = getStoredItemM2FactorBackend(it);
      const lineSell = Number(it.total_ttc) || Math.round((Number(it.prix_unitaire_ttc) || 0) * qty * m2F);
      const prod = products.find(p => p.id === it.product_id);
      let lineCost = 0;
      if (!it.is_prestation) {
        if (it.cout_achat_total !== undefined && Number(it.cout_achat_total) > 0) {
          lineCost = Math.round(Number(it.cout_achat_total));
        } else {
          const unitBuy = Number(it.prix_achat_unitaire) || Number(it.prix_achat_ht) || (prod ? (Number(prod.prix_achat_ht) || Number(prod.pump) || 0) : 0);
          lineCost = Math.round(unitBuy * qty * m2F);
        }
        const isSupItem = Boolean(
          it.supplier_order_id ||
          it.supplier_order_number ||
          String(it.statut_livraison || '').toUpperCase() === 'A_COMMANDER' ||
          String(it.statut_livraison || '').toUpperCase() === 'COMMANDE' ||
          Number(it.quantite_a_commander || 0) > 0
        );
        if (isSupItem) saleCostOrders += lineCost;
        else saleCostStock += lineCost;
      }

      // Encaissements & Marge par catégorie (strictement sur l'encaissé, transport proratisé)
      const catId = it.is_prestation
        ? 'prestations'
        : ((prod && prod.category_id) || it.category_id || 'autres');
      const catName = it.is_prestation
        ? 'Prestations & Services'
        : (categoryNameMap.get(catId) || it.category_name || 'Autres articles');
      const lineShare = saleItemsSellSum > 0 ? (lineSell / saleItemsSellSum) : (1 / Math.max(1, saleItemsList.length));
      const lineNetSell = lineSell * saleDiscountRatio;
      const lineEncaisse = lineNetSell * salePaidRatio;
      const lineTransportShare = saleTransport * lineShare;
      if (!catPerfMap.has(catId)) {
        catPerfMap.set(catId, {
          category_id: catId,
          category_name: catName,
          vendu_fcfa: 0,
          encaisse_fcfa: 0,
          cout_fcfa: 0
        });
      }
      const cPerf = catPerfMap.get(catId);
      cPerf.vendu_fcfa += lineNetSell;
      cPerf.encaisse_fcfa += lineEncaisse;
      cPerf.cout_fcfa += (lineCost + lineTransportShare);

      const key = it.product_id || it.name || 'AUTRE';
      if (!productPerfMap.has(key)) {
        productPerfMap.set(key, {
          product_id: it.product_id || '',
          name: it.name || 'Article',
          code: it.code || '',
          format: it.format || '',
          unite: it.unite_vente || 'unité',
          is_tile_m2: Boolean(it.is_tile_m2),
          quantite: 0,
          surface_m2: 0,
          ca_fcfa: 0,
          cout_fcfa: 0,
          marge_fcfa: 0
        });
      }
      const perf = productPerfMap.get(key);
      perf.quantite = Math.round((perf.quantite + qty) * 100) / 100;
      if (it.is_tile_m2) {
        perf.surface_m2 = Math.round((perf.surface_m2 + qty * m2F) * 100) / 100;
      }
      perf.ca_fcfa += lineSell;
      perf.cout_fcfa += lineCost;
      perf.marge_fcfa += (lineSell - lineCost);
    });

    const ordersPurchaseSum = linkedOrders.reduce((acc, o) => acc + (Number(o.total_ht) || 0), 0);
    if ((saleCostStock + saleCostOrders) === 0 && ordersPurchaseSum > 0) {
      saleCostOrders = ordersPurchaseSum;
    }

    const saleTotalCost = saleCostStock + saleCostOrders + saleTransport;
    const saleGrossMargin = totalVente - saleTotalCost;
    cout_achat_stock_fcfa += saleCostStock;
    cout_achat_commandes_fcfa += saleCostOrders;
    frais_transport_fcfa += saleTransport;
    marge_brute_fcfa += saleGrossMargin;
    if (resteClient <= 0) marge_materialisee_fcfa += saleGrossMargin;

    // Ventilation par canal de règlement sur les montants encaissés réels
    const paymentsArr = Array.isArray(s.paiements_client) && s.paiements_client.length > 0
      ? s.paiements_client
      : (montantPaye > 0 ? [{ mode: reg.mode || 'especes', montant: montantPaye, date: s.date }] : []);
    paymentsArr.forEach(p => {
      const m = String(p.mode || reg.mode || 'especes').toLowerCase();
      encaissements_par_mode[m] = (encaissements_par_mode[m] || 0) + (Number(p.montant) || 0);
    });
    if (resteClient > 0) {
      encaissements_par_mode.credit = (encaissements_par_mode.credit || 0) + resteClient;
    }

    recentSalesPeriod.push({
      id: s.id,
      invoice_number: s.invoice_number,
      date: s.date,
      client_id: s.client ? s.client.id : '',
      client_name: s.client ? s.client.name : 'Client Comptoir',
      total_ttc: totalVente,
      montant_paye: montantPaye,
      reste_a_payer: resteClient,
      cout_total: saleTotalCost,
      marge_fcfa: montantPaye - saleTotalCost,
      marge_potentielle_fcfa: saleGrossMargin,
      commission_fcfa: saleComm,
      statut_paiement: s.statut_paiement || (resteClient <= 0 ? 'PAYE' : (montantPaye > 0 ? 'PARTIEL' : 'IMPAYE'))
    });
  });

  // Dépenses d'exploitation comptables (hors Actionnariat / CCA) sur la période
  const CATEGORY_LABELS = {
    ACHAT_STOCK: 'Achat Stock & Approvisionnement',
    LOYER_BOUTIQUE: 'Loyer Boutique & Dépôt',
    ENERGIE_EAU: 'Énergie & Eau (ENEO / Camwater)',
    TRANSPORT_LOGISTIQUE: 'Transport, Fret & Dockers',
    SALAIRES_AVANCES: 'Salaires & Avances',
    COMMISSIONS_APPORTEURS: 'Commissions Commerciaux',
    IMPOTS_TAXES: 'Impôts & Taxes',
    COMMUNICATION_INTERNET: 'Communication & Internet',
    FRAIS_DIVERS: 'Frais Divers Boutique',
    PETITE_CAISSE: 'Petites Dépenses Caisse'
  };
  const expCatMap = new Map();
  let depenses_exploitation_fcfa = 0;
  let commissions_payees_periode_fcfa = 0;

  accountingEntries.forEach(e => {
    if (!e || e.statut === 'ANNULE' || e.type !== 'SORTIE') return;
    const isPartner = Boolean(
      e.partner_id ||
      e.financement_mode === 'FONDS_PROPRES_ASSOCIE' ||
      String(e.compte || '').startsWith('cca_') ||
      ['APPORT_ASSOCIE', 'APPORT_CAPITAL', 'REMBOURSEMENT_ASSOCIE'].includes(e.categorie)
    );
    if (isPartner) return;
    if (!isInPeriod(e.date)) return;
    const amt = Number(e.montant) || 0;
    depenses_exploitation_fcfa += amt;
    if (e.categorie === 'COMMISSIONS_APPORTEURS') commissions_payees_periode_fcfa += amt;
    const catKey = e.categorie || 'FRAIS_DIVERS';
    if (!expCatMap.has(catKey)) {
      expCatMap.set(catKey, { categorie: catKey, label: CATEGORY_LABELS[catKey] || catKey, montant: 0, count: 0 });
    }
    const row = expCatMap.get(catKey);
    row.montant += amt;
    row.count += 1;
  });

  // Petites dépenses de caisse (collection cash_expenses + fallback sessions) sur la période
  let depenses_caisse_fcfa = 0;
  const cashExpensesAll = DB.getCashExpenses ? (DB.getCashExpenses() || []) : [];
  const seenKpiCashExpIds = new Set();
  const pushKpiCashExp = (exp, fallbackDate) => {
    if (!exp) return;
    if (exp.id && seenKpiCashExpIds.has(exp.id)) return;
    if (exp.id) seenKpiCashExpIds.add(exp.id);
    if (!isInPeriod(exp.date || fallbackDate)) return;
    const amt = Number(exp.montant) || 0;
    if (amt <= 0) return;
    depenses_caisse_fcfa += amt;
    const catKey = 'PETITE_CAISSE';
    if (!expCatMap.has(catKey)) {
      expCatMap.set(catKey, { categorie: catKey, label: CATEGORY_LABELS[catKey], montant: 0, count: 0 });
    }
    const row = expCatMap.get(catKey);
    row.montant += amt;
    row.count += 1;
  };
  cashExpensesAll.forEach(exp => pushKpiCashExp(exp, ''));
  cashSessions.forEach(sess => {
    (sess.expenses || []).forEach(exp => pushKpiCashExp(exp, sess.date_ouverture));
  });

  // Éviter le double comptage des commissions : on compte les charges hors commissions + max(commissions ventes, commissions payées)
  const depenses_hors_commissions_fcfa = Math.max(0, depenses_exploitation_fcfa - commissions_payees_periode_fcfa) + depenses_caisse_fcfa;
  const total_depenses_fcfa = depenses_exploitation_fcfa + depenses_caisse_fcfa;
  const commissions_charge_nette_fcfa = Math.max(commissions_ventes_fcfa, commissions_payees_periode_fcfa);

  // Calcul strictement basé sur l'ENCAISSÉ (Cash-Basis) : on retire les créances impayées !
  // Total Encaissé = Total Vendu − Créances (crédit) de la période
  const cout_marchandises_fcfa = cout_achat_stock_fcfa + cout_achat_commandes_fcfa;
  const cout_total_ventes_fcfa = cout_marchandises_fcfa + frais_transport_fcfa;
  const marge_encaissee_fcfa = Math.round(total_encaisse_ventes_fcfa - cout_total_ventes_fcfa);
  const resultat_net_fcfa = Math.round(marge_encaissee_fcfa - depenses_hors_commissions_fcfa - commissions_charge_nette_fcfa);

  // Valeur actuelle du stock (en tenant compte de m²/carton pour les carreaux !)
  let valeur_stock_achat_fcfa = 0;
  let valeur_stock_vente_fcfa = 0;
  const alertes_stock_bas = [];

  products.forEach(p => {
    if (p.archived) return;
    const qty = Math.max(0, Number(p.stock_actuel) || 0);
    const m2F = getProductM2PerCartonBackend(p, categories);
    const buyP = Number(p.prix_achat_ht) || 0;
    const sellP = Number(p.prix_vente_detail_ttc || p.prix_vente_ttc) || 0;
    valeur_stock_achat_fcfa += Math.round(qty * m2F * buyP);
    valeur_stock_vente_fcfa += Math.round(qty * m2F * sellP);
    if (Number(p.stock_mini) > 0 && qty <= Number(p.stock_mini)) {
      alertes_stock_bas.push({
        id: p.id,
        code: p.code,
        name: p.name,
        stock_actuel: qty,
        stock_mini: p.stock_mini,
        unite: p.unite_stock
      });
    }
  });

  // Créances clients globales & dettes fournisseurs globales (instantané sans doublon)
  const saleIdsWithUnpaid = new Set();
  const creancesClientIds = new Set();
  let total_creances_clients_fcfa = 0;
  let creances_count = 0;

  sales.forEach(s => {
    const reg = s.reglement || {};
    const totalV = Number(s.total_ttc) || 0;
    const paidV = reg.montant_paye !== undefined ? Number(reg.montant_paye) : totalV;
    const due = reg.montant_credit !== undefined ? Number(reg.montant_credit) : Math.max(0, totalV - paidV);
    if (due > 0) {
      total_creances_clients_fcfa += due;
      creances_count++;
      saleIdsWithUnpaid.add(s.id);
      if (s.client && (s.client.id || s.client.name)) creancesClientIds.add(s.client.id || s.client.name);
    }
  });
  clientCredits.forEach(c => {
    if (c.statut !== 'SOLDE' && Number(c.solde_restant_du) > 0) {
      if (c.sale_id && saleIdsWithUnpaid.has(c.sale_id)) return;
      total_creances_clients_fcfa += Number(c.solde_restant_du);
      creances_count++;
      if (c.client_id || c.client_name) creancesClientIds.add(c.client_id || c.client_name);
    }
  });
  customerOrders.forEach(ord => {
    if (!ord || ord.statut === 'LIVRE_ET_SOLDE' || ord.statut === 'ANNULEE') return;
    const rest = Number(ord.solde_restant) || 0;
    if (rest > 0) {
      total_creances_clients_fcfa += rest;
      creances_count++;
      if (ord.client && (ord.client.id || ord.client.name)) creancesClientIds.add(ord.client.id || ord.client.name);
    }
  });

  let total_dettes_fournisseurs_fcfa = 0;
  supplierOrders.forEach(o => {
    if (o.statut === 'ANNULE') return;
    const totalCout = Number(o.total_ht) || 0;
    const paye = Number(o.montant_avance_verse) || 0;
    if (totalCout > paye) total_dettes_fournisseurs_fcfa += (totalCout - paye);
  });

  const exits_en_attente = exitOrders.filter(e => ['AUTORISE', 'SORTIE_PARTIELLE'].includes(e.statut));
  const orders_en_attente_fournisseur = customerOrders.filter(o => o.statut === 'EN_ATTENTE_FOURNISSEUR');
  const orders_pretes_livraison = customerOrders.filter(o => o.statut === 'RECU_EN_BOUTIQUE');
  let total_acomptes_en_cours = 0;
  customerOrders.filter(o => o.statut !== 'LIVRE_ET_SOLDE').forEach(o => {
    total_acomptes_en_cours += (Number(o.acompte_verse) || 0);
  });

  const marge_taux_pct = total_encaisse_ventes_fcfa > 0 ? Math.round((marge_encaissee_fcfa / total_encaisse_ventes_fcfa) * 1000) / 10 : 0;

  // 5 dernières ventes DU JOUR (toujours calculées sur aujourd'hui pour l'accueil Directeur+)
  const recent_sales_today = sales
    .filter(s => String(s.date || '').slice(0, 10) === todayStr)
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
    .slice(0, 5)
    .map(s => {
      const totalV = Number(s.total_ttc) || 0;
      const reg = s.reglement || {};
      const paidV = reg.montant_paye !== undefined ? Number(reg.montant_paye) : totalV;
      const dueV = reg.montant_credit !== undefined ? Number(reg.montant_credit) : Math.max(0, totalV - paidV);
      return {
        id: s.id,
        invoice_number: s.invoice_number,
        date: s.date,
        client_id: s.client ? s.client.id : '',
        client_name: s.client ? s.client.name : 'Client Comptoir',
        vendeur_name: s.vendeur_name || '',
        total_ttc: totalV,
        montant_paye: paidV,
        reste_a_payer: dueV
      };
    });

  // 5 dernières dépenses DU JOUR (comptabilité SORTIE non-partenaire + petites dépenses caisse)
  const todayExpensesRaw = [];
  accountingEntries.forEach(e => {
    if (!e || e.statut === 'ANNULE' || e.type !== 'SORTIE') return;
    const isPartner = Boolean(
      e.partner_id ||
      e.financement_mode === 'FONDS_PROPRES_ASSOCIE' ||
      String(e.compte || '').startsWith('cca_') ||
      ['APPORT_ASSOCIE', 'APPORT_CAPITAL', 'REMBOURSEMENT_ASSOCIE'].includes(e.categorie)
    );
    if (isPartner) return;
    if (String(e.date || '').slice(0, 10) !== todayStr) return;
    todayExpensesRaw.push({
      id: e.id,
      date: e.date,
      categorie: e.categorie || 'FRAIS_DIVERS',
      categorie_label: CATEGORY_LABELS[e.categorie] || e.categorie_label || 'Dépense',
      libelle: e.libelle || 'Dépense d\'exploitation',
      tiers: e.tiers || '',
      montant: Math.round(Number(e.montant) || 0),
      user_name: e.enregistre_par || ''
    });
  });
  const seenTodayCashIds = new Set();
  cashExpensesAll.forEach(exp => {
    if (!exp || (exp.id && seenTodayCashIds.has(exp.id))) return;
    if (exp.id) seenTodayCashIds.add(exp.id);
    if (String(exp.date || '').slice(0, 10) !== todayStr) return;
    todayExpensesRaw.push({
      id: exp.id || `CEXP-${todayExpensesRaw.length}`,
      date: exp.date,
      categorie: 'PETITE_CAISSE',
      categorie_label: exp.categorie || 'Dépense Caisse',
      libelle: exp.motif || 'Petite dépense caisse',
      tiers: exp.beneficiaire || '',
      montant: Math.round(Number(exp.montant) || 0),
      user_name: exp.user_name || ''
    });
  });
  const recent_expenses_today = todayExpensesRaw
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
    .slice(0, 5);

  const allSalaries = DB.getSalaries ? (DB.getSalaries() || []) : [];
  const salary_disputes_count = allSalaries.filter(s => s && s.statut_confirmation === 'CONTESTE').length;

  const top_products = Array.from(productPerfMap.values())
    .sort((a, b) => b.ca_fcfa - a.ca_fcfa)
    .slice(0, 10);

  const encaissements_par_categorie = Array.from(catPerfMap.values())
    .map(c => {
      const enc = Math.round(c.encaisse_fcfa || 0);
      const vendu = Math.round(c.vendu_fcfa || 0);
      const cout = Math.round(c.cout_fcfa || 0);
      const marge = enc - cout;
      const margePct = enc > 0 ? Math.round((marge / enc) * 1000) / 10 : 0;
      return {
        category_id: c.category_id,
        category_name: c.category_name,
        vendu_fcfa: vendu,
        encaisse_fcfa: enc,
        cout_fcfa: cout,
        marge_fcfa: marge,
        marge_pct: margePct
      };
    })
    .sort((a, b) => b.encaisse_fcfa - a.encaisse_fcfa);

  const depenses_par_categorie = Array.from(expCatMap.values())
    .sort((a, b) => b.montant - a.montant);

  recentSalesPeriod.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  res.json({
    success: true,
    kpis: {
      period,
      period_label: periodLabel,
      from_date: fromDateStr,
      to_date: toDateStr,
      ca_jour_fcfa: ca_jour,
      ca_mois_fcfa: ca_mois,
      total_vendu_fcfa: Math.round(total_vendu_fcfa),
      total_encaisse_ventes_fcfa: Math.round(total_encaisse_ventes_fcfa),
      total_reste_clients_periode_fcfa: Math.round(total_reste_clients_periode_fcfa),
      ventes_periode_count,
      cout_achat_stock_fcfa: Math.round(cout_achat_stock_fcfa),
      cout_achat_commandes_fcfa: Math.round(cout_achat_commandes_fcfa),
      cout_marchandises_fcfa: Math.round(cout_marchandises_fcfa),
      frais_transport_fcfa: Math.round(frais_transport_fcfa),
      cout_total_ventes_fcfa: Math.round(cout_total_ventes_fcfa),
      marge_brute_estimee_fcfa: Math.round(marge_brute_fcfa),
      marge_brute_fcfa: marge_encaissee_fcfa,
      marge_encaissee_fcfa,
      marge_materialisee_fcfa: Math.round(marge_materialisee_fcfa),
      marge_taux_pct,
      commissions_ventes_fcfa: Math.round(commissions_ventes_fcfa),
      commissions_payees_periode_fcfa: Math.round(commissions_payees_periode_fcfa),
      depenses_exploitation_fcfa: Math.round(depenses_exploitation_fcfa),
      depenses_caisse_fcfa: Math.round(depenses_caisse_fcfa),
      total_depenses_fcfa: Math.round(total_depenses_fcfa),
      resultat_net_fcfa,
      valeur_stock_achat_fcfa: Math.round(valeur_stock_achat_fcfa),
      valeur_stock_vente_fcfa: Math.round(valeur_stock_vente_fcfa),
      total_creances_clients_fcfa: Math.round(total_creances_clients_fcfa),
      creances_count,
      creances_clients_count: creancesClientIds.size,
      total_dettes_fournisseurs_fcfa: Math.round(total_dettes_fournisseurs_fcfa),
      total_ventes_count: sales.length,
      exits_en_attente_count: exits_en_attente.length,
      orders_en_attente_fournisseur_count: orders_en_attente_fournisseur.length,
      orders_pretes_livraison_count: orders_pretes_livraison.length,
      total_acomptes_en_cours: Math.round(total_acomptes_en_cours),
      alertes_stock_bas_count: alertes_stock_bas.length,
      alertes_stock_bas,
      salary_disputes_count,
      encaissements_par_mode,
      encaissements_par_categorie,
      depenses_par_categorie,
      top_products,
      recent_sales: recentSalesPeriod.slice(0, 15),
      recent_sales_today,
      recent_expenses_today
    }
  });
});

// ==========================================
// 10B. PAGES DÉDIÉES ENTRÉES (RECETTES) & SORTIES (DÉPENSES / FOURNISSEURS / CAISSE)
// ==========================================
function buildPeriodMatcher(query = {}) {
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const period = String(query.period || 'all').toLowerCase();
  const customFrom = String(query.from || '').slice(0, 10);
  const customTo = String(query.to || '').slice(0, 10);

  let fromDateStr = '';
  let toDateStr = '';
  let periodLabel = 'Cumul Global';

  if (period === 'today') {
    fromDateStr = todayStr;
    toDateStr = todayStr;
    periodLabel = "Aujourd'hui";
  } else if (period === '7d') {
    fromDateStr = new Date(now.getTime() - 6 * 86400000).toISOString().slice(0, 10);
    toDateStr = todayStr;
    periodLabel = '7 derniers jours';
  } else if (period === 'month') {
    fromDateStr = `${todayStr.slice(0, 7)}-01`;
    toDateStr = todayStr;
    periodLabel = 'Mois en cours';
  } else if (period === 'year') {
    fromDateStr = `${todayStr.slice(0, 4)}-01-01`;
    toDateStr = todayStr;
    periodLabel = `Année ${todayStr.slice(0, 4)}`;
  } else if (period === 'custom' && (customFrom || customTo)) {
    fromDateStr = customFrom || '2000-01-01';
    toDateStr = customTo || todayStr;
    periodLabel = `Du ${fromDateStr} au ${toDateStr}`;
  }

  return {
    period,
    periodLabel,
    fromDateStr,
    toDateStr,
    matches: (isoOrDate) => {
      if (!fromDateStr && !toDateStr) return true;
      const d = String(isoOrDate || '').slice(0, 10);
      if (!d) return false;
      if (fromDateStr && d < fromDateStr) return false;
      if (toDateStr && d > toDateStr) return false;
      return true;
    }
  };
}

function normalizeCashflowMode(raw) {
  const s = String(raw || '').toLowerCase().trim();
  if (!s || s.includes('espece') || s.includes('caisse')) return 'especes';
  if (s.includes('orange') || s === 'om') return 'orange_money';
  if (s.includes('momo') || s.includes('mtn')) return 'momo';
  if (s.includes('virement') || s.includes('banque') || s.includes('afriland') || s.includes('bicec') || s.includes('uba')) return 'virement';
  if (s.includes('cheque') || s.includes('chèque')) return 'cheque';
  return s;
}

function formatCashflowModeLabel(mode) {
  const m = normalizeCashflowMode(mode);
  if (m === 'especes') return 'Espèces (Caisse)';
  if (m === 'momo') return 'MTN MoMo';
  if (m === 'orange_money') return 'Orange Money';
  if (m === 'virement') return 'Banque / Virement';
  if (m === 'cheque') return 'Chèque';
  return String(mode || 'Espèces');
}

function isPartnerAccountingEntry(e) {
  if (!e) return false;
  return Boolean(
    e.partner_id ||
    e.financement_mode === 'FONDS_PROPRES_ASSOCIE' ||
    String(e.compte || '').startsWith('cca_') ||
    ['APPORT_ASSOCIE', 'APPORT_CAPITAL', 'REMBOURSEMENT_ASSOCIE'].includes(e.categorie)
  );
}

app.get('/api/cashflow/entrees', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'caisse.manage') && !userHasPermission(authUser, 'pos.sell') && !userHasPermission(authUser, 'accounting.view') && !userHasPermission(authUser, 'dashboard.view')) {
    return res.status(403).json({ success: false, message: "Accès non autorisé aux entrées de trésorerie." });
  }

  const sales = DB.getSales() || [];
  const clientCredits = DB.getClientCredits ? (DB.getClientCredits() || []) : [];
  const customerOrders = DB.getCustomerOrders ? (DB.getCustomerOrders() || []) : [];
  const accountingEntries = DB.getAccountingEntries ? (DB.getAccountingEntries() || []) : [];

  const pm = buildPeriodMatcher(req.query || {});
  const sourceFilter = String((req.query && req.query.source) || '').toUpperCase().trim();
  const modeFilter = String((req.query && req.query.mode) || '').toLowerCase().trim();
  const search = String((req.query && req.query.search) || '').toLowerCase().trim();

  const rawItems = [];
  let resteAEncaisserPeriode = 0;
  const recordedSalePaymentKeys = new Set();

  // 1. Entrées issues des Ventes (paiements initiaux, avances et compléments de solde sur ventes)
  sales.forEach(s => {
    const totalVente = Number(s.total_ttc) || 0;
    const reg = s.reglement || {};
    const montantPaye = reg.montant_paye !== undefined ? Number(reg.montant_paye) : totalVente;
    const resteClient = reg.montant_credit !== undefined ? Number(reg.montant_credit) : Math.max(0, totalVente - montantPaye);
    if (pm.matches(s.date) && resteClient > 0) {
      resteAEncaisserPeriode += resteClient;
    }

    const clientId = s.client ? (s.client.id || '') : '';
    const clientName = s.client ? (s.client.name || 'Client Comptoir (Anonyme)') : 'Client Comptoir (Anonyme)';
    const itemsSummary = (s.items || []).slice(0, 2).map(i => `${i.quantite} ${i.name}${i.code ? ` [${i.code}]` : ''}`).join(', ') + ((s.items || []).length > 2 ? ` (+${s.items.length - 2})` : '');

    if (Array.isArray(s.paiements_client) && s.paiements_client.length > 0) {
      s.paiements_client.forEach((p, idx) => {
        const amt = Math.round(Number(p.montant) || 0);
        if (amt <= 0) return;
        const pDate = p.date || s.date;
        const isInitial = idx === 0;
        const src = isInitial ? 'VENTE' : 'SOLDE_CREDIT';
        const modeNorm = normalizeCashflowMode(p.mode || reg.mode || 'especes');
        recordedSalePaymentKeys.add(`${s.id}|${String(pDate).slice(0, 10)}|${amt}`);
        rawItems.push({
          id: `ENT-SALE-${s.id}-${idx + 1}`,
          date: pDate,
          source: src,
          source_label: isInitial ? (resteClient > 0 ? 'Avance Vente' : 'Vente Boutique') : 'Solde / Complément',
          reference: s.invoice_number || s.id,
          sale_id: s.id,
          client_id: clientId,
          tiers: clientName,
          libelle: p.motif || (isInitial ? (itemsSummary || `Encaissement ${s.invoice_number}`) : `Complément sur ${s.invoice_number}`),
          mode: modeNorm,
          mode_label: formatCashflowModeLabel(modeNorm),
          montant: amt,
          total_facture: totalVente,
          reste_facture: resteClient,
          user_name: p.user_name || s.vendeur_name || s.caissier_name || 'Boutique'
        });
      });
    } else if (montantPaye > 0) {
      const modeNorm = normalizeCashflowMode(reg.mode || 'especes');
      recordedSalePaymentKeys.add(`${s.id}|${String(s.date || '').slice(0, 10)}|${Math.round(montantPaye)}`);
      rawItems.push({
        id: `ENT-SALE-${s.id}`,
        date: s.date,
        source: 'VENTE',
        source_label: resteClient > 0 ? 'Avance Vente' : 'Vente Boutique',
        reference: s.invoice_number || s.id,
        sale_id: s.id,
        client_id: clientId,
        tiers: clientName,
        libelle: itemsSummary || `Encaissement ${s.invoice_number}`,
        mode: modeNorm,
        mode_label: formatCashflowModeLabel(modeNorm),
        montant: Math.round(montantPaye),
        total_facture: totalVente,
        reste_facture: resteClient,
        user_name: s.vendeur_name || s.caissier_name || 'Boutique'
      });
    }
  });

  // 2. Règlements de crédits clients non déjà inclus dans sales.paiements_client
  clientCredits.forEach(c => {
    const hist = Array.isArray(c.historique_reglements) ? c.historique_reglements : (Array.isArray(c.versements) ? c.versements : []);
    hist.forEach((v, idx) => {
      const amt = Math.round(Number(v.montant) || 0);
      if (amt <= 0) return;
      const vDate = v.date || c.date_vente;
      if (c.sale_id && recordedSalePaymentKeys.has(`${c.sale_id}|${String(vDate).slice(0, 10)}|${amt}`)) return;
      const modeNorm = normalizeCashflowMode(v.mode_reglement || v.mode || 'especes');
      rawItems.push({
        id: `ENT-CRED-${c.id}-${idx + 1}`,
        date: vDate,
        source: 'SOLDE_CREDIT',
        source_label: 'Règlement Crédit',
        reference: c.invoice_number || c.id,
        sale_id: c.sale_id || '',
        client_id: c.client_id || '',
        tiers: c.client_name || 'Client',
        libelle: v.motif || `Règlement crédit ${c.invoice_number || ''}`,
        mode: modeNorm,
        mode_label: formatCashflowModeLabel(modeNorm),
        montant: amt,
        user_name: v.user_name || v.enregistre_par || 'Boutique'
      });
    });
  });

  // 3. Versements de Plans Mensualités / Commandes Clients
  customerOrders.forEach(o => {
    const vers = Array.isArray(o.versements) ? o.versements : (Array.isArray(o.acomptes) ? o.acomptes : []);
    vers.forEach((v, idx) => {
      const amt = Math.round(Number(v.montant) || 0);
      if (amt <= 0) return;
      const modeNorm = normalizeCashflowMode(v.mode_reglement || v.mode || 'especes');
      rawItems.push({
        id: `ENT-MENS-${o.id}-${idx + 1}`,
        date: v.date || o.date_commande,
        source: 'MENSUALITE',
        source_label: 'Mensualité / Acompte',
        reference: o.order_number || o.id,
        sale_id: '',
        client_id: o.client_id || (o.client && o.client.id) || '',
        tiers: o.client_name || (o.client && o.client.name) || 'Client',
        libelle: v.motif || `Versement ${o.order_number || 'Mensualité'}`,
        mode: modeNorm,
        mode_label: formatCashflowModeLabel(modeNorm),
        montant: amt,
        user_name: v.user_name || 'Boutique'
      });
    });
  });

  // 4. Autres Recettes d'Exploitation (Comptabilité type ENTREE hors Actionnariat)
  accountingEntries.forEach(e => {
    if (!e || e.statut === 'ANNULE' || e.type !== 'ENTREE' || isPartnerAccountingEntry(e)) return;
    if (e.sale_id || String(e.categorie || '').toUpperCase() === 'VENTE_BOUTIQUE') return;
    const amt = Math.round(Number(e.montant) || 0);
    if (amt <= 0) return;
    const modeNorm = normalizeCashflowMode(e.compte || e.mode_reglement || 'especes');
    rawItems.push({
      id: `ENT-ACC-${e.id}`,
      entry_id: e.id,
      date: e.date,
      source: 'AUTRE_RECETTE',
      source_label: e.categorie_label || 'Autre Recette',
      reference: e.numero_ecriture || e.reference_piece || '-',
      sale_id: '',
      client_id: '',
      tiers: e.tiers || '-',
      libelle: e.libelle || 'Recette d\'exploitation',
      mode: modeNorm,
      mode_label: e.compte_label || formatCashflowModeLabel(modeNorm),
      montant: amt,
      user_name: e.enregistre_par || 'Direction'
    });
  });

  // Filtrage période -> calcul des KPIs de la période avant filtres secondaires
  const inPeriod = rawItems.filter(it => pm.matches(it.date));
  let totalEntrees = 0;
  let ventesTotal = 0;
  let ventesCount = 0;
  let creditsMensTotal = 0;
  let autresRecettesTotal = 0;
  const parMode = { especes: 0, momo: 0, orange_money: 0, virement: 0, cheque: 0 };

  inPeriod.forEach(it => {
    totalEntrees += it.montant;
    if (it.source === 'VENTE') { ventesTotal += it.montant; ventesCount++; }
    else if (it.source === 'SOLDE_CREDIT' || it.source === 'MENSUALITE') creditsMensTotal += it.montant;
    else autresRecettesTotal += it.montant;
    parMode[it.mode] = (parMode[it.mode] || 0) + it.montant;
  });

  // Filtres secondaires (source, mode, recherche)
  const filtered = inPeriod.filter(it => {
    if (sourceFilter && it.source !== sourceFilter) return false;
    if (modeFilter && it.mode !== modeFilter) return false;
    if (search) {
      const hay = `${it.reference} ${it.tiers} ${it.libelle} ${it.source_label} ${it.mode_label} ${it.user_name}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  }).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  res.json({
    success: true,
    period: pm.period,
    period_label: pm.periodLabel,
    summary: {
      total_entrees_fcfa: Math.round(totalEntrees),
      ventes_fcfa: Math.round(ventesTotal),
      ventes_count: ventesCount,
      credits_mensualites_fcfa: Math.round(creditsMensTotal),
      autres_recettes_fcfa: Math.round(autresRecettesTotal),
      reste_a_encaisser_periode_fcfa: Math.round(resteAEncaisserPeriode),
      count: inPeriod.length,
      filtered_total_fcfa: Math.round(filtered.reduce((s, it) => s + it.montant, 0)),
      filtered_count: filtered.length,
      par_mode: parMode
    },
    items: filtered
  });
});

app.get('/api/cashflow/sorties', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'caisse.manage') && !userHasPermission(authUser, 'pos.sell') && !userHasPermission(authUser, 'accounting.view') && !userHasPermission(authUser, 'dashboard.view')) {
    return res.status(403).json({ success: false, message: "Accès non autorisé aux sorties de trésorerie." });
  }

  const accountingEntries = DB.getAccountingEntries ? (DB.getAccountingEntries() || []) : [];
  const cashSessions = DB.getCashSessions ? (DB.getCashSessions() || []) : [];
  const supplierOrders = getUnifiedSupplierOrders();

  const pm = buildPeriodMatcher(req.query || {});
  const sourceFilter = String((req.query && req.query.source) || '').toUpperCase().trim();
  const modeFilter = String((req.query && req.query.mode) || '').toLowerCase().trim();
  const search = String((req.query && req.query.search) || '').toLowerCase().trim();

  const CAT_LABELS = {
    ACHAT_STOCK: 'Achat Stock',
    LOYER_BOUTIQUE: 'Loyer Boutique',
    ENERGIE_EAU: 'Énergie / Eau',
    TRANSPORT_LOGISTIQUE: 'Transport & Dockers',
    SALAIRES_AVANCES: 'Salaires & Avances',
    COMMISSIONS_APPORTEURS: 'Commission Commercial',
    IMPOTS_TAXES: 'Impôts & Taxes',
    COMMUNICATION_INTERNET: 'Télécom & Internet',
    FRAIS_DIVERS: 'Frais Divers'
  };

  const rawItems = [];

  // 1. Charges & Commissions depuis la Comptabilité (type SORTIE hors Actionnariat / CCA)
  accountingEntries.forEach(e => {
    if (!e || e.statut === 'ANNULE' || e.type !== 'SORTIE' || isPartnerAccountingEntry(e)) return;
    const amt = Math.round(Number(e.montant) || 0);
    if (amt <= 0) return;
    const isComm = e.categorie === 'COMMISSIONS_APPORTEURS';
    const modeNorm = normalizeCashflowMode(e.compte || e.mode_reglement || 'especes');
    rawItems.push({
      id: `SOR-ACC-${e.id}`,
      entry_id: e.id,
      date: e.date,
      source: isComm ? 'COMMISSION' : 'CHARGE_EXPLOITATION',
      source_label: CAT_LABELS[e.categorie] || e.categorie_label || (isComm ? 'Commission' : 'Charge Exploitation'),
      categorie: e.categorie || 'FRAIS_DIVERS',
      reference: e.numero_ecriture || e.reference_piece || '-',
      tiers: e.tiers || '-',
      libelle: e.libelle || 'Charge d\'exploitation',
      notes: e.notes || '',
      mode: modeNorm,
      mode_label: e.compte_label || formatCashflowModeLabel(modeNorm),
      montant: amt,
      user_name: e.enregistre_par || 'Direction',
      receipt_photo_url: e.receipt_photo_url || '',
      can_cancel_entry: true
    });
  });

  // 2. Petites Dépenses de Caisse journalières (collection cash_expenses + fallback sessions)
  const cashExpenses = DB.getCashExpenses ? (DB.getCashExpenses() || []) : [];
  const seenCashExpIds = new Set();
  const pushCashExpItem = (exp, fallbackDate, fallbackUser) => {
    if (!exp) return;
    if (exp.id && seenCashExpIds.has(exp.id)) return;
    if (exp.id) seenCashExpIds.add(exp.id);
    const amt = Math.round(Number(exp.montant) || 0);
    if (amt <= 0) return;
    rawItems.push({
      id: `SOR-CAISSE-${exp.id || rawItems.length}`,
      cash_expense_id: exp.id || '',
      date: exp.date || fallbackDate,
      source: 'DEPENSE_CAISSE',
      source_label: 'Petite Dépense Caisse',
      categorie: exp.categorie || 'Manutention / Dockers',
      reference: exp.reference || exp.id || 'CAISSE',
      tiers: exp.beneficiaire || 'Caisse Boutique',
      libelle: exp.motif || exp.libelle || 'Sortie caisse',
      notes: exp.notes || '',
      mode: 'especes',
      mode_label: 'Espèces (Caisse)',
      montant: amt,
      user_name: exp.user_name || fallbackUser || 'Boutique',
      can_edit_cash_expense: true
    });
  };
  cashExpenses.forEach(exp => pushCashExpItem(exp, '', 'Boutique'));
  cashSessions.forEach(sess => {
    (sess.expenses || []).forEach(exp => pushCashExpItem(exp, sess.date_ouverture, sess.caissier_name));
  });

  // 3. Paiements Fournisseurs & Frais de Transport (Commandes Fournisseurs)
  supplierOrders.forEach(o => {
    if (!o || o.statut === 'ANNULE') return;
    const supName = o.supplier_name || 'Fournisseur Usine';
    const orderRef = o.order_number || o.id;
    const saleRefPart = o.invoice_number ? ` (Vente ${o.invoice_number})` : '';

    const pays = Array.isArray(o.paiements_fournisseur) && o.paiements_fournisseur.length > 0
      ? o.paiements_fournisseur
      : (Number(o.montant_avance_verse) > 0 ? [{ date: o.date_commande, montant: Number(o.montant_avance_verse), mode: 'especes', motif: `Avance fournisseur ${orderRef}${saleRefPart}` }] : []);

    pays.forEach((p, idx) => {
      const amt = Math.round(Number(p.montant) || 0);
      if (amt <= 0) return;
      const modeNorm = normalizeCashflowMode(p.mode || 'especes');
      rawItems.push({
        id: `SOR-FOURN-${o.id}-${idx + 1}`,
        supplier_order_id: o.id,
        sale_id: o.sale_id || '',
        supplier_id: o.supplier_id || '',
        date: p.date || o.date_commande,
        source: 'FOURNISSEUR',
        source_label: 'Paiement Fournisseur',
        categorie: 'ACHAT_FOURNISSEUR',
        reference: orderRef,
        tiers: supName,
        libelle: p.motif || `Règlement fournisseur ${orderRef}${saleRefPart}`,
        notes: o.client_name ? `Client : ${o.client_name}` : '',
        mode: modeNorm,
        mode_label: formatCashflowModeLabel(modeNorm),
        montant: amt,
        user_name: p.user_name || o.cree_par || 'Boutique'
      });
    });

    const trAmt = Math.round(Number(o.frais_transport) || 0);
    if (trAmt > 0) {
      rawItems.push({
        id: `SOR-TRANSP-${o.id}`,
        supplier_order_id: o.id,
        sale_id: o.sale_id || '',
        supplier_id: o.supplier_id || '',
        date: o.date_commande,
        source: 'TRANSPORT',
        source_label: 'Transport Commande',
        categorie: 'TRANSPORT_LOGISTIQUE',
        reference: orderRef,
        tiers: supName,
        libelle: `Frais de transport — ${orderRef}${saleRefPart}`,
        notes: o.client_name ? `Client : ${o.client_name}` : '',
        mode: 'especes',
        mode_label: 'Transport / Logistique',
        montant: trAmt,
        user_name: o.cree_par || 'Boutique'
      });
    }
  });

  const inPeriod = rawItems.filter(it => pm.matches(it.date));
  let totalSorties = 0;
  let fournTransportTotal = 0;
  let chargesExploitTotal = 0;
  let depensesCaisseTotal = 0;
  let commissionsTotal = 0;
  const parCategorie = {};

  inPeriod.forEach(it => {
    totalSorties += it.montant;
    if (it.source === 'FOURNISSEUR' || it.source === 'TRANSPORT') fournTransportTotal += it.montant;
    else if (it.source === 'DEPENSE_CAISSE') depensesCaisseTotal += it.montant;
    else if (it.source === 'COMMISSION') commissionsTotal += it.montant;
    else chargesExploitTotal += it.montant;
    parCategorie[it.source_label] = (parCategorie[it.source_label] || 0) + it.montant;
  });

  const filtered = inPeriod.filter(it => {
    if (sourceFilter) {
      if (sourceFilter === 'FOURNISSEUR_TRANSPORT') {
        if (it.source !== 'FOURNISSEUR' && it.source !== 'TRANSPORT') return false;
      } else if (it.source !== sourceFilter) {
        return false;
      }
    }
    if (modeFilter && it.mode !== modeFilter) return false;
    if (search) {
      const hay = `${it.reference} ${it.tiers} ${it.libelle} ${it.notes || ''} ${it.source_label} ${it.mode_label} ${it.user_name}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  }).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  res.json({
    success: true,
    period: pm.period,
    period_label: pm.periodLabel,
    summary: {
      total_sorties_fcfa: Math.round(totalSorties),
      fournisseurs_transport_fcfa: Math.round(fournTransportTotal),
      charges_exploitation_fcfa: Math.round(chargesExploitTotal),
      depenses_caisse_fcfa: Math.round(depensesCaisseTotal),
      commissions_fcfa: Math.round(commissionsTotal),
      count: inPeriod.length,
      filtered_total_fcfa: Math.round(filtered.reduce((s, it) => s + it.montant, 0)),
      filtered_count: filtered.length,
      par_categorie: parCategorie
    },
    items: filtered
  });
});

app.get('/api/audit/logs', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'audit.view') && !isPartnerOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Accès au journal d'audit non autorisé pour votre rôle." });
  }
  const logs = DB.getAuditLogs();
  res.json({ success: true, logs });
});

// Export Excel (CSV UTF-8 avec BOM et séparateur ';' compatible Excel FR) — protégé par rôle
app.get('/api/export/csv/:type', (req, res) => {
  const authUser = getAuthUser(req);
  const type = String(req.params.type || '').trim().toLowerCase();
  if (type === 'accounting' && !userHasPermission(authUser, 'accounting.view') && !isPartnerOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Export comptabilité non autorisé pour votre rôle." });
  }
  if (['sales', 'entrees', 'sorties', 'exits'].includes(type) && !userHasPermission(authUser, 'pos.sell') && !userHasPermission(authUser, 'caisse.manage') && !userHasPermission(authUser, 'accounting.view') && !userHasPermission(authUser, 'dashboard.view')) {
    return res.status(403).json({ success: false, message: "Export non autorisé pour votre rôle." });
  }
  if (['products', 'clients'].includes(type) && authUser && authUser.role === 'commercial') {
    return res.status(403).json({ success: false, message: "Export non autorisé pour le rôle commercial." });
  }
  const dateTag = new Date().toISOString().slice(0, 10);
  const compSlug = String((DB.getCompany() && DB.getCompany().name) || 'GRUND_MATERIALS')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const csvCell = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
  const csvNum = (v) => Number(v || 0);

  let csv = "";
  let filename = `${compSlug}_${type}_${dateTag}.csv`;

  if (type === 'sales') {
    const sales = DB.getSales() || [];
    csv = "Numero_Facture;Date;Vendeur;Caissier;Client;Total_HT_FCFA;TVA_FCFA;Total_TTC_FCFA;Mode_Paiement;Bon_Sortie\r\n";
    sales.forEach(s => {
      const clientName = (s && s.client && s.client.name) ? s.client.name : 'Client Comptoir';
      const payMode = (s && s.reglement && s.reglement.mode) ? s.reglement.mode : 'especes';
      csv += [
        csvCell(s.invoice_number || s.id),
        csvCell(s.date || ''),
        csvCell(s.vendeur_name || ''),
        csvCell(s.caissier_name || ''),
        csvCell(clientName),
        csvNum(s.total_ht),
        csvNum(s.tva_montant),
        csvNum(s.total_ttc),
        csvCell(payMode),
        csvCell(s.bon_sortie_id || '')
      ].join(';') + "\r\n";
    });
  } else if (type === 'products') {
    const prods = DB.getProducts() || [];
    csv = "Code;Code_Barres;Designation;Categorie;Format_Epaisseur;Stock_Actuel;Unite;Prix_Achat_HT_FCFA;Prix_Detail_TTC_FCFA;Prix_Gros_TTC_FCFA;Valeur_Stock_Achat_FCFA\r\n";
    prods.forEach(p => {
      const stock = csvNum(p.stock_actuel);
      const buy = csvNum(p.prix_achat_ht);
      csv += [
        csvCell(p.code),
        csvCell(p.barcode || p.code),
        csvCell(p.name),
        csvCell(p.category_id),
        csvCell(p.format || p.epaisseur || ''),
        stock,
        csvCell(p.unite_stock || ''),
        buy,
        csvNum(p.prix_vente_detail_ttc || p.prix_vente_ttc),
        csvNum(p.prix_vente_gros_ttc),
        Math.round(stock * buy)
      ].join(';') + "\r\n";
    });
  } else if (type === 'exits') {
    const exits = DB.getExitOrders() || [];
    csv = "Numero_BS;Facture;Date_Creation;Client;Statut;Code_Securite;Passages_Count\r\n";
    exits.forEach(e => {
      const clientName = (e && e.client && e.client.name) ? e.client.name : '';
      const passages = Array.isArray(e.passages_sorties) ? e.passages_sorties.length : 0;
      csv += [
        csvCell(e.exit_number || e.id),
        csvCell(e.invoice_number || ''),
        csvCell(e.date_creation || ''),
        csvCell(clientName),
        csvCell(e.statut || ''),
        csvCell(e.security_pickup_code || ''),
        passages
      ].join(';') + "\r\n";
    });
  } else if (type === 'accounting') {
    const entries = DB.getAccountingEntries() || [];
    csv = "Numero_Ecriture;Date;Type;Libelle;Tiers;Categorie;Compte;Montant_FCFA;Reference_Piece;Enregistre_Par;Statut\r\n";
    entries.forEach(e => {
      csv += [
        csvCell(e.numero_ecriture || e.id),
        csvCell(e.date || ''),
        csvCell(e.type || ''),
        csvCell(e.libelle || ''),
        csvCell(e.tiers || ''),
        csvCell(e.categorie_label || e.categorie || ''),
        csvCell(e.compte_label || e.compte || ''),
        csvNum(e.montant),
        csvCell(e.reference_piece || ''),
        csvCell(e.enregistre_par || ''),
        csvCell(e.statut || 'VALIDE')
      ].join(';') + "\r\n";
    });
  } else if (type === 'clients') {
    const clients = DB.getClients() || [];
    csv = "ID;Nom;Telephone;Ville;Adresse;NIU;Solde_FCFA\r\n";
    clients.forEach(c => {
      csv += [
        csvCell(c.id),
        csvCell(c.name),
        csvCell(c.phone || ''),
        csvCell(c.city || ''),
        csvCell(c.address || ''),
        csvCell(c.niu || ''),
        csvNum(c.solde)
      ].join(';') + "\r\n";
    });
  } else if (type === 'entrees' || type === 'payments') {
    const sales = DB.getSales() || [];
    const entries = (DB.getAccountingEntries() || []).filter(e => e && e.statut !== 'ANNULE' && e.type === 'ENTREE' && !e.partner_id && !['APPORT_ASSOCIE', 'APPORT_CAPITAL'].includes(e.categorie));
    const rows = [];
    sales.forEach(s => {
      const pArr = Array.isArray(s.paiements_client) ? s.paiements_client : [];
      if (pArr.length > 0) {
        pArr.forEach(p => {
          const amt = Math.round(Number(p.montant) || 0);
          if (amt <= 0) return;
          rows.push({
            date: p.date || s.date || '',
            source: p.numero > 1 ? 'SOLDE_CREDIT' : 'VENTE',
            ref: s.invoice_number || s.id,
            client: (s.client && s.client.name) || 'Client Comptoir',
            motif: p.motif || 'Règlement client',
            mode: p.mode || (s.reglement && s.reglement.mode) || 'especes',
            encaisse_par: p.user_name || s.vendeur_name || '',
            montant: amt
          });
        });
      } else if (Number(s.reglement && s.reglement.montant_paye) > 0) {
        rows.push({
          date: s.date || '',
          source: 'VENTE',
          ref: s.invoice_number || s.id,
          client: (s.client && s.client.name) || 'Client Comptoir',
          motif: 'Règlement vente',
          mode: (s.reglement && s.reglement.mode) || 'especes',
          encaisse_par: s.vendeur_name || '',
          montant: Math.round(Number(s.reglement.montant_paye))
        });
      }
    });
    entries.forEach(e => {
      rows.push({
        date: e.date || '',
        source: 'AUTRE_RECETTE',
        ref: e.numero_ecriture || e.id,
        client: e.tiers || '',
        motif: e.libelle || '',
        mode: e.compte_label || e.compte || '',
        encaisse_par: e.enregistre_par || '',
        montant: Math.round(Number(e.montant) || 0)
      });
    });
    rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    csv = "Date;Source;Reference;Client_Tiers;Motif_Libelle;Mode;Encaisse_Par;Montant_FCFA\r\n";
    rows.forEach(r => {
      csv += [
        csvCell(r.date),
        csvCell(r.source),
        csvCell(r.ref),
        csvCell(r.client),
        csvCell(r.motif),
        csvCell(r.mode),
        csvCell(r.encaisse_par),
        csvNum(r.montant)
      ].join(';') + "\r\n";
    });
  } else if (type === 'sorties') {
    const expenses = DB.getCashExpenses() || [];
    const orders = getUnifiedSupplierOrders();
    const entries = (DB.getAccountingEntries() || []).filter(e => e && e.statut !== 'ANNULE' && e.type === 'SORTIE' && !e.partner_id && !['REMBOURSEMENT_ASSOCIE'].includes(e.categorie));
    const rows = [];
    expenses.forEach(ex => rows.push({ date: ex.date || '', source: 'DEPENSE_CAISSE', ref: ex.id, tiers: ex.beneficiaire || '', libelle: ex.motif || '', mode: 'especes', montant: Math.round(Number(ex.montant) || 0) }));
    orders.forEach(o => {
      const paid = Math.round(Number(o.montant_avance_verse) || 0) + Math.round(Number(o.frais_transport) || 0);
      if (paid > 0) rows.push({ date: o.date_commande || o.date || '', source: 'FOURNISSEUR', ref: o.order_number || o.id, tiers: o.supplier_name || '', libelle: o.motif || 'Commande usine', mode: 'caisse/fournisseur', montant: paid });
    });
    entries.forEach(e => rows.push({ date: e.date || '', source: e.categorie || 'CHARGE', ref: e.numero_ecriture || e.id, tiers: e.tiers || '', libelle: e.libelle || '', mode: e.compte_label || e.compte || '', montant: Math.round(Number(e.montant) || 0) }));
    rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    csv = "Date;Source;Reference;Tiers;Libelle;Mode;Montant_FCFA\r\n";
    rows.forEach(r => {
      csv += [csvCell(r.date), csvCell(r.source), csvCell(r.ref), csvCell(r.tiers), csvCell(r.libelle), csvCell(r.mode), csvNum(r.montant)].join(';') + "\r\n";
    });
  } else {
    return res.status(400).json({ success: false, message: "Type d'export non reconnu." });
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send('\uFEFF' + csv); // BOM UTF-8 pour ouverture directe dans Excel (accents FR)
});

// ==========================================
// 12. MODULE COMPTABILITÉ & GRAND LIVRE DE TRÉSORERIE (ENTRÉES & SORTIES AVEC LIBELLÉS)
// ==========================================
const COMPTE_LABELS = {
  'caisse_especes': 'Caisse Espèces Boutique',
  'momo': 'MTN Mobile Money',
  'orange_money': 'Orange Money',
  'banque_afriland': 'Afriland First Bank Cameroun',
  'banque_bicec': 'Banque BICEC Cameroun',
  'cca_associe_eu': 'Compte Courant Partenaire (Fonds Propres)',
  'cca_associe_cm': 'Compte Courant Partenaire (Fonds Propres)',
  'virement_diaspora': 'Virement Partenaire',
  'avoir_boutique': 'Avoir Boutique / Bon d\'Achat Client',
  'deduction_credit': 'Déduction sur Crédit Client'
};

const CATEGORIE_LABELS = {
  // Sorties d'exploitation & Frais de pré-lancement
  'ACHAT_STOCK': 'Achat Stock & Marchandises',
  'ECHANTILLONS_FOURNISSEUR': 'Échantillons & Panneaux d\'Exposition Usine',
  'LOYER_BOUTIQUE': 'Loyer Boutique / Dépôt & Caution',
  'FONDS_COMMERCE': 'Rachat Fonds de Commerce & Droit au Bail',
  'AMENAGEMENT_BOUTIQUE': 'Aménagement Boutique, Enseigne & Travaux',
  'FRAIS_ETABLISSEMENT': 'Frais Juridiques, Notaire & Statuts',
  'ENERGIE_EAU': 'Énergie & Eau (ENEO/Camwater)',
  'TRANSPORT_LOGISTIQUE': 'Transport, Fret & Manutention (Dockers)',
  'COMMISSIONS_APPORTEURS': 'Commissions & Rémunérations Apporteurs d\'Affaires',
  'SALAIRES_AVANCES': 'Salaires & Avances Personnel',
  'IMPOTS_TAXES': 'Impôts, Patente & Taxes CDI/Mairie',
  'COMMUNICATION_INTERNET': 'Téléphone, Internet & Forfaits',
  'FRAIS_DIVERS': 'Fournitures & Frais Divers Boutique',
  'REMBOURSEMENT_ASSOCIE': 'Remboursement Avance Compte Courant Associé',
  // Entrées
  'VENTE_MARCHANDISES': 'Recette Vente Marchandises',
  'APPORT_CAPITAL': 'Apport au Capital Social',
  'APPORT_ASSOCIE': 'Apport / Avance en Compte Courant Associé (CCA)',
  'RECOUVREMENT_CREANCE': 'Recouvrement Créance / Crédit Client',
  'REMBOURSEMENT_FOURNISSEUR': 'Remboursement / Avoir Fournisseur',
  'AUTRE_RECETTE': 'Autre Recette Exceptionnelle'
};

function getCompanyPartners(company) {
  const defaultPartners = [
    {
      id: "partner_eu",
      name: "Partenaire 1",
      role: "Partenaire / Actionnaire",
      phone: "",
      email: "",
      share_percent: 50,
      capital_souscrit_fcfa: 2500000,
      cca_account: "cca_associe_eu"
    },
    {
      id: "partner_cm",
      name: "Partenaire 2",
      role: "Partenaire / Actionnaire",
      phone: "",
      email: "",
      share_percent: 50,
      capital_souscrit_fcfa: 2500000,
      cca_account: "cca_associe_cm"
    }
  ];
  const list = (company && Array.isArray(company.partners) && company.partners.length > 0)
    ? company.partners
    : defaultPartners;
  return list.map((p, idx) => ({
    ...p,
    id: p.id || `partner_${idx + 1}`,
    name: p.name || `Partenaire ${idx + 1}`,
    role: p.role || 'Partenaire / Actionnaire',
    phone: p.phone || '',
    email: p.email || '',
    share_percent: Number(p.share_percent) || 0,
    motif_ajustement: p.motif_ajustement || '',
    cca_account: p.cca_account || `cca_${p.id || ('partner_' + (idx + 1))}`
  }));
}

function resolveCompteLabel(compte, partners = []) {
  const matchedPartner = partners.find(p => p.cca_account === compte);
  if (matchedPartner) {
    return `Compte Courant Partenaire — ${matchedPartner.name}`;
  }
  return COMPTE_LABELS[compte] || compte;
}

app.get('/api/accounting/partners', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isPartnerOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Accès réservé aux partenaires et à l'administrateur de plateforme" });
  }
  const company = DB.getCompany();
  const entries = DB.getAccountingEntries().filter(e => e.statut !== 'ANNULE');
  const users = ensureUsersHavePromoCodes();
  const partners = getCompanyPartners(company);
  const capital_social = Number(company.capital_social_fcfa) || 5000000;
  const eur_rate = Number(company.eur_rate) || 655.957;

  const partnerSummaries = partners.map(p => {
    let total_apports_cca = 0;
    let total_depenses_directes = 0;
    let total_remboursements = 0;
    const partnerEntries = [];

    entries.forEach(e => {
      const m = Number(e.montant) || 0;
      const isExplicitMatch = (e.partner_id && e.partner_id === p.id) || (e.compte && e.compte === p.cca_account);
      // Rétrocompatibilité douce uniquement si aucune attribution partner_id explicite n'existait sur d'anciennes écritures
      const isLegacyFallback = !e.partner_id && (
        (p.id === 'partner_eu' && (e.compte === 'virement_diaspora' || (e.tiers && e.tiers.toLowerCase().includes('diaspora')))) ||
        (p.id === 'partner_cm' && e.tiers && (e.tiers.toLowerCase().includes('gérant') || e.tiers.toLowerCase().includes('cameroun')))
      );

      if (isExplicitMatch || isLegacyFallback) {
        partnerEntries.push({
          id: e.id,
          numero_ecriture: e.numero_ecriture,
          date: e.date,
          type: e.type,
          libelle: e.libelle,
          montant: m,
          montant_eur: Math.round((m / eur_rate) * 100) / 100,
          compte: e.compte,
          compte_label: resolveCompteLabel(e.compte, partners),
          categorie: e.categorie,
          categorie_label: e.categorie_label || CATEGORIE_LABELS[e.categorie] || e.categorie,
          financement_mode: e.financement_mode,
          reference_piece: e.reference_piece || ''
        });

        if (e.categorie === 'REMBOURSEMENT_ASSOCIE') {
          total_remboursements += m;
        } else if (e.type === 'SORTIE' && (e.financement_mode === 'FONDS_PROPRES_ASSOCIE' || e.compte === p.cca_account)) {
          total_depenses_directes += m;
        } else if (e.type === 'ENTREE' || e.categorie === 'APPORT_ASSOCIE' || e.categorie === 'APPORT_CAPITAL') {
          total_apports_cca += m;
        }
      }
    });

    const total_contribue = total_apports_cca + total_depenses_directes;
    const solde_cca = total_contribue - total_remboursements;
    const linkedUserObj = users.find(u => (p.user_id && u.id === p.user_id) || u.partner_id === p.id) || null;
    const linkedRoles = linkedUserObj ? getUserRoles(linkedUserObj) : [];

    return {
      ...p,
      user_id: linkedUserObj ? linkedUserObj.id : (p.user_id || null),
      linked_user: linkedUserObj ? {
        id: linkedUserObj.id,
        username: linkedUserObj.username,
        name: linkedUserObj.name,
        code_promo: linkedUserObj.code_promo || '',
        role: getPrimaryRole(linkedRoles) || '',
        roles: linkedRoles,
        active: linkedUserObj.active !== false,
        can_login: linkedUserObj.active !== false && linkedRoles.length > 0
      } : null,
      code_promo: (linkedUserObj && linkedUserObj.code_promo) || p.code_promo || '',
      capital_souscrit_fcfa: Math.round(capital_social * ((Number(p.share_percent) || 0) / 100)),
      total_apports_cca_fcfa: total_apports_cca,
      total_depenses_directes_fcfa: total_depenses_directes,
      total_contribue_fcfa: total_contribue,
      total_contribue_eur: Math.round((total_contribue / eur_rate) * 100) / 100,
      total_remboursements_fcfa: total_remboursements,
      solde_cca_fcfa: solde_cca,
      solde_cca_eur: Math.round((solde_cca / eur_rate) * 100) / 100,
      entries_count: partnerEntries.length,
      entries: partnerEntries.slice().reverse()
    };
  });

  const total_contribue_all_fcfa = partnerSummaries.reduce((sum, p) => sum + p.total_contribue_fcfa, 0);
  const total_dette_associes_fcfa = partnerSummaries.reduce((sum, p) => sum + p.solde_cca_fcfa, 0);
  const total_shares_percent = Math.round(partnerSummaries.reduce((sum, p) => sum + (Number(p.share_percent) || 0), 0) * 100) / 100;

  // Ajouter le % réel d'argent donné vs % final attribué + quote-part calculée sur le capital contribué cumulé
  partnerSummaries.forEach(p => {
    const contribPct = total_contribue_all_fcfa > 0
      ? Math.round((p.total_contribue_fcfa / total_contribue_all_fcfa) * 1000) / 10
      : 0;
    const finalPct = Math.round((Number(p.share_percent) || 0) * 10) / 10;
    p.contribution_percent = contribPct;
    p.share_percent = finalPct;
    p.share_adjustment_percent = Math.round((finalPct - contribPct) * 10) / 10;
    p.capital_souscrit_fcfa = Math.round(total_contribue_all_fcfa * (finalPct / 100));
  });

  res.json({
    success: true,
    capital_contribue_cumule_fcfa: total_contribue_all_fcfa,
    capital_social_fcfa: total_contribue_all_fcfa,
    total_shares_percent,
    total_contribue_all_fcfa,
    total_dette_associes_fcfa,
    partners: partnerSummaries
  });
});

// Ajouter facilement un nouvel actionnaire / partenaire (EXCLUSIF ADMINISTRATEUR DE PLATEFORME)
// Un actionnaire peut exister SANS compte utilisateur, être lié à un compte existant (y compris Super Admin),
// ou créer un nouveau compte partenaire avec mot de passe.
app.post('/api/accounting/partners', async (req, res) => {
  const authUser = getAuthUser(req);
  if (!isPlatformAdmin(authUser)) {
    return res.status(403).json({
      success: false,
      message: "Action réservée exclusivement à l'Administrateur de Plateforme (seul habilité à ajouter des actionnaires)."
    });
  }

  const {
    name,
    role,
    phone,
    email,
    share_percent,
    motif_ajustement,
    initial_contribution_fcfa,
    initial_contribution_compte,
    initial_contribution_ref,
    initial_contribution_notes,
    account_mode,
    linked_user_id,
    account_username,
    account_password
  } = req.body || {};

  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, message: "Le nom de l'actionnaire est obligatoire." });
  }

  const mode = account_mode || (req.body && req.body.create_user_account === true ? 'create' : 'none');
  const users = DB.getUsers();
  let linkedUser = null;

  if (mode === 'existing') {
    const targetUser = users.find(u => u.id === linked_user_id);
    if (!targetUser) {
      return res.status(400).json({ success: false, message: "Compte utilisateur sélectionné introuvable." });
    }
    linkedUser = targetUser;
  } else if (mode === 'create') {
    const cleanPass = account_password ? String(account_password).trim() : '';
    if (cleanPass.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Un mot de passe d'au moins 6 caractères est obligatoire pour créer un compte d'accès."
      });
    }
    const cleanSlug = (account_username && account_username.trim())
      ? account_username.trim().toLowerCase()
      : (name.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '') || ('partenaire' + Date.now()));
    if (users.some(u => u.username && u.username.toLowerCase() === cleanSlug)) {
      return res.status(400).json({ success: false, message: `L'identifiant "${cleanSlug}" est déjà utilisé.` });
    }
    const hashedPassword = await hashPassword(cleanPass);
    linkedUser = {
      id: "usr_part_" + Date.now(),
      name: name.trim(),
      username: cleanSlug,
      email: email ? String(email).trim().toLowerCase() : "",
      password: hashedPassword,
      role: "partenaire",
      roles: ["partenaire"],
      roleLabel: (role && role.trim()) ? role.trim() : "Partenaire / Actionnaire",
      partner_id: null,
      phone: phone ? phone.trim() : "",
      pin: String(Math.floor(5000 + Math.random() * 4000)),
      active: true,
      created_at: new Date().toISOString()
    };
  }

  const company = DB.getCompany();
  const partners = getCompanyPartners(company);
  const capital_social = Number(company.capital_social_fcfa) || 5000000;
  const shareNum = Math.max(0, Math.min(100, Number(share_percent) || 0));

  const newId = "partner_" + Date.now();
  const newPartner = {
    id: newId,
    name: name.trim(),
    role: (role && role.trim()) ? role.trim() : "Partenaire / Actionnaire",
    phone: phone ? phone.trim() : "",
    email: email ? email.trim() : "",
    share_percent: shareNum,
    motif_ajustement: motif_ajustement ? motif_ajustement.trim() : "",
    capital_souscrit_fcfa: Math.round(capital_social * (shareNum / 100)),
    cca_account: `cca_${newId}`,
    user_id: linkedUser ? linkedUser.id : null,
    date_ajout: new Date().toISOString()
  };

  partners.push(newPartner);
  company.partners = partners;
  DB.saveCompany(company);

  if (mode === 'create' && linkedUser) {
    linkedUser.partner_id = newPartner.id;
    linkedUser.roles = ['partenaire'];
    users.push(linkedUser);
    DB.saveUsers(users);
  } else if (mode === 'existing' && linkedUser) {
    const uIdx = users.findIndex(u => u.id === linkedUser.id);
    if (uIdx !== -1) {
      users[uIdx].partner_id = newPartner.id;
      const mergedRoles = normalizeUserRoles([...getUserRoles(users[uIdx]), 'partenaire']);
      users[uIdx].roles = mergedRoles;
      users[uIdx].role = getPrimaryRole(mergedRoles);
      users[uIdx].roleLabel = buildRoleLabel(mergedRoles);
      DB.saveUsers(users);
    }
  }

  let initialEntry = null;
  const initAmount = Number(initial_contribution_fcfa) || 0;
  if (initAmount > 0) {
    const entries = DB.getAccountingEntries();
    const year = new Date().getFullYear();
    const numEcriture = `ECR-${year}-${String(entries.length + 1).padStart(4, '0')}`;
    const compteCible = initial_contribution_compte || 'banque_afriland';
    const isDirectExpense = compteCible === 'FONDS_PROPRES_DIRECT';
    const effectiveCompte = isDirectExpense ? newPartner.cca_account : compteCible;

    initialEntry = {
      id: "ACC-" + Date.now(),
      numero_ecriture: numEcriture,
      date: new Date().toISOString(),
      type: isDirectExpense ? "SORTIE" : "ENTREE",
      libelle: `Contribution initiale partenaire : ${newPartner.name}`,
      montant: initAmount,
      montant_eur: Math.round((initAmount / (company.eur_rate || 655.957)) * 100) / 100,
      compte: effectiveCompte,
      compte_label: resolveCompteLabel(effectiveCompte, partners),
      categorie: isDirectExpense ? "FRAIS_ETABLISSEMENT" : "APPORT_ASSOCIE",
      categorie_label: isDirectExpense ? "Frais d'Établissement / Pré-Lancement" : "Apport Partenaire / Actionnaire",
      tiers: newPartner.name,
      reference_piece: initial_contribution_ref ? initial_contribution_ref.trim() : `PART-${String(partners.length).padStart(2, '0')}`,
      enregistre_par: authUser.name,
      statut: "VALIDE",
      financement_mode: isDirectExpense ? "FONDS_PROPRES_ASSOCIE" : "TRESORERIE_SOCIETE",
      partner_id: newPartner.id,
      notes: initial_contribution_notes ? initial_contribution_notes.trim() : `Apport enregistré lors de l'ajout du partenaire ${newPartner.name}`
    };

    entries.push(initialEntry);
    DB.saveAccountingEntries(entries);
  }

  DB.logAudit(
    authUser,
    "AJOUT_PARTENAIRE",
    `Ajout de l'actionnaire ${newPartner.name} (${newPartner.share_percent}% parts${linkedUser ? ', compte lié : ' + linkedUser.username : ', sans compte d\'accès'}${initAmount > 0 ? ', contribution initiale : ' + initAmount.toLocaleString() + ' FCFA' : ''})`,
    "ADMIN"
  );

  res.json({
    success: true,
    partner: newPartner,
    user: linkedUser ? sanitizeUser(linkedUser, false) : null,
    initial_entry: initialEntry,
    message: `Actionnaire "${newPartner.name}" ajouté avec succès${linkedUser ? ` (Compte lié : ${linkedUser.username})` : ' (sans compte d\'accès)'}${initAmount > 0 ? ` — Contribution : ${initAmount.toLocaleString()} FCFA` : ''}.`
  });
});

// Répartition globale du capital social & parts (DOIT être avant /api/accounting/partners/:id)
app.put('/api/accounting/partners/shares', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isPlatformAdmin(authUser)) {
    return res.status(403).json({
      success: false,
      message: "Action réservée exclusivement à l'Administrateur de Plateforme."
    });
  }

  const { partners } = req.body;
  const company = DB.getCompany();
  const existingPartners = getCompanyPartners(company);

  if (Array.isArray(partners) && partners.length > 0) {
    company.partners = partners.map((p, idx) => {
      const existing = existingPartners.find(ep => ep.id === p.id);
      const id = p.id || `partner_${Date.now()}_${idx}`;
      const share = Math.max(0, Math.min(100, Number(p.share_percent) || 0));
      return {
        ...(existing || {}),
        id,
        name: (p.name || (existing && existing.name) || `Partenaire ${idx + 1}`).trim(),
        role: (p.role !== undefined ? p.role : (existing && existing.role) || 'Partenaire / Actionnaire').trim(),
        phone: p.phone !== undefined ? p.phone : ((existing && existing.phone) || ''),
        email: p.email !== undefined ? p.email : ((existing && existing.email) || ''),
        share_percent: share,
        motif_ajustement: p.motif_ajustement !== undefined ? String(p.motif_ajustement).trim() : ((existing && existing.motif_ajustement) || ''),
        cca_account: (existing && existing.cca_account) || p.cca_account || `cca_${id}`
      };
    });
  }

  DB.saveCompany(company);
  DB.logAudit(authUser, "MODIFICATION_ACTIONNARIAT", `Mise à jour de la répartition des parts (${company.partners.length} actionnaires).`, "ADMIN");

  res.json({ success: true, message: "Actionnariat mis à jour avec succès.", company: sanitizeCompany(company) });
});

// Modifier les informations d'un partenaire & son lien compte utilisateur (EXCLUSIF ADMINISTRATEUR DE PLATEFORME)
app.put('/api/accounting/partners/:id', async (req, res) => {
  const authUser = getAuthUser(req);
  if (!isPlatformAdmin(authUser)) {
    return res.status(403).json({
      success: false,
      message: "Action réservée exclusivement à l'Administrateur de Plateforme."
    });
  }
  const company = DB.getCompany();
  const partners = getCompanyPartners(company);
  const idx = partners.findIndex(p => p.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: "Actionnaire introuvable." });
  }

  const {
    name,
    role,
    phone,
    email,
    share_percent,
    motif_ajustement,
    account_mode,
    linked_user_id,
    account_username,
    account_password
  } = req.body || {};
  const capital_social = Number(company.capital_social_fcfa) || 5000000;
  if (name && name.trim()) partners[idx].name = name.trim();
  if (role !== undefined) partners[idx].role = role.trim() || "Partenaire / Actionnaire";
  if (phone !== undefined) partners[idx].phone = phone.trim();
  if (email !== undefined) partners[idx].email = email.trim();
  if (motif_ajustement !== undefined) partners[idx].motif_ajustement = motif_ajustement.trim();
  if (share_percent !== undefined) {
    partners[idx].share_percent = Math.max(0, Math.min(100, Number(share_percent) || 0));
    partners[idx].capital_souscrit_fcfa = Math.round(capital_social * (partners[idx].share_percent / 100));
  }

  // Mise à jour optionnelle du lien compte utilisateur <-> actionnaire
  if (account_mode) {
    const users = DB.getUsers();
    const partnerId = partners[idx].id;

    // Retirer l'ancien lien sur les utilisateurs précédemment liés à cet actionnaire
    users.forEach(u => {
      if (u.partner_id === partnerId) u.partner_id = null;
    });

    if (account_mode === 'none') {
      partners[idx].user_id = null;
      DB.saveUsers(users);
    } else if (account_mode === 'existing') {
      const targetUser = users.find(u => u.id === linked_user_id);
      if (!targetUser) {
        return res.status(400).json({ success: false, message: "Compte utilisateur sélectionné introuvable." });
      }
      targetUser.partner_id = partnerId;
      const mergedRoles = normalizeUserRoles([...getUserRoles(targetUser), 'partenaire']);
      targetUser.roles = mergedRoles;
      targetUser.role = getPrimaryRole(mergedRoles);
      targetUser.roleLabel = buildRoleLabel(mergedRoles);
      partners[idx].user_id = targetUser.id;
      DB.saveUsers(users);
    } else if (account_mode === 'create') {
      const cleanPass = account_password ? String(account_password).trim() : '';
      if (cleanPass.length < 6) {
        return res.status(400).json({ success: false, message: "Un mot de passe d'au moins 6 caractères est obligatoire." });
      }
      const cleanSlug = (account_username && account_username.trim())
        ? account_username.trim().toLowerCase()
        : (partners[idx].name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '') || ('partenaire' + Date.now()));
      if (users.some(u => u.username && u.username.toLowerCase() === cleanSlug)) {
        return res.status(400).json({ success: false, message: `L'identifiant "${cleanSlug}" est déjà utilisé.` });
      }
      const hashedPassword = await hashPassword(cleanPass);
      const createdUser = {
        id: "usr_part_" + Date.now(),
        name: partners[idx].name,
        username: cleanSlug,
        password: hashedPassword,
        role: "partenaire",
        roles: ["partenaire"],
        roleLabel: partners[idx].role || "Partenaire / Actionnaire",
        partner_id: partnerId,
        phone: partners[idx].phone || "",
        pin: String(Math.floor(5000 + Math.random() * 4000)),
        active: true
      };
      users.push(createdUser);
      partners[idx].user_id = createdUser.id;
      DB.saveUsers(users);
    }
  }

  company.partners = partners;
  DB.saveCompany(company);
  DB.logAudit(authUser, "MODIFICATION_PARTENAIRE", `Mise à jour de l'actionnaire ${partners[idx].name} (${partners[idx].share_percent}% parts)`, "ADMIN");
  res.json({ success: true, partner: partners[idx], message: `Actionnaire "${partners[idx].name}" mis à jour.` });
});

// Supprimer un actionnaire (uniquement si aucune écriture comptable active — ne supprime JAMAIS un compte utilisateur)
app.delete('/api/accounting/partners/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isPlatformAdmin(authUser)) {
    return res.status(403).json({
      success: false,
      message: "Action réservée exclusivement à l'Administrateur de Plateforme."
    });
  }
  const company = DB.getCompany();
  const partners = getCompanyPartners(company);
  const target = partners.find(p => p.id === req.params.id);
  if (!target) {
    return res.status(404).json({ success: false, message: "Actionnaire introuvable." });
  }

  const entries = DB.getAccountingEntries().filter(e => e.statut !== 'ANNULE');
  const hasEntries = entries.some(e => e.partner_id === target.id || e.compte === target.cca_account);
  if (hasEntries) {
    return res.status(400).json({
      success: false,
      message: `Impossible de supprimer "${target.name}" car des écritures comptables actives lui sont rattachées. Annulez d'abord ces écritures ou mettez sa part à 0%.`
    });
  }

  company.partners = partners.filter(p => p.id !== target.id);
  DB.saveCompany(company);

  // Détacher proprement tout compte utilisateur lié SANS jamais supprimer le compte utilisateur
  const users = DB.getUsers();
  let usersChanged = false;
  users.forEach(u => {
    if (u.partner_id === target.id) {
      u.partner_id = null;
      usersChanged = true;
    }
  });
  if (usersChanged) {
    DB.saveUsers(users);
  }

  DB.logAudit(authUser, "SUPPRESSION_PARTENAIRE", `Suppression de l'actionnaire ${target.name}`, "ADMIN");
  res.json({ success: true, message: `Actionnaire "${target.name}" supprimé (aucun compte utilisateur n'a été supprimé).` });
});

function isShareholderAccountingEntry(e, partners = []) {
  if (!e) return false;
  const ccaSet = new Set(partners.map(p => p.cca_account).filter(Boolean));
  const cp = String(e.compte || '');
  const cat = String(e.categorie || '');
  const tiers = String(e.tiers || '').toLowerCase();
  return Boolean(
    e.partner_id ||
    e.financement_mode === 'FONDS_PROPRES_ASSOCIE' ||
    cp.startsWith('cca_') ||
    ccaSet.has(cp) ||
    cp === 'virement_diaspora' ||
    ['APPORT_ASSOCIE', 'APPORT_CAPITAL', 'REMBOURSEMENT_ASSOCIE'].includes(cat) ||
    (!e.partner_id && (tiers.includes('diaspora') || tiers.includes('associé') || tiers.includes('partenaire')))
  );
}

app.get('/api/accounting/entries', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isPartnerOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Accès réservé aux partenaires et à l'administrateur de plateforme" });
  }
  const company = DB.getCompany();
  const partners = getCompanyPartners(company);
  let entries = DB.getAccountingEntries();
  const { type, compte, categorie, search, partner_id, scope } = req.query;

  if (scope === 'shareholders') {
    entries = entries.filter(e => isShareholderAccountingEntry(e, partners));
  } else if (scope === 'expenses') {
    entries = entries.filter(e => e.type === 'SORTIE' && !isShareholderAccountingEntry(e, partners));
  } else if (scope === 'general') {
    entries = entries.filter(e => !isShareholderAccountingEntry(e, partners));
  }

  if (type) {
    entries = entries.filter(e => e.type === type.toUpperCase());
  }
  if (compte) {
    entries = entries.filter(e => e.compte === compte);
  }
  if (partner_id) {
    const targetP = partners.find(p => p.id === partner_id);
    entries = entries.filter(e =>
      e.partner_id === partner_id ||
      (targetP && e.compte === targetP.cca_account)
    );
  }
  if (categorie) {
    entries = entries.filter(e => e.categorie === categorie);
  }
  if (search) {
    const s = search.toLowerCase();
    entries = entries.filter(e => 
      (e.libelle && e.libelle.toLowerCase().includes(s)) ||
      (e.tiers && e.tiers.toLowerCase().includes(s)) ||
      (e.reference_piece && e.reference_piece.toLowerCase().includes(s)) ||
      (e.numero_ecriture && e.numero_ecriture.toLowerCase().includes(s))
    );
  }

  res.json({ success: true, entries: entries.slice().reverse() });
});

app.get('/api/accounting/summary', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isPartnerOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Accès réservé aux partenaires et à l'administrateur de plateforme" });
  }
  const entries = DB.getAccountingEntries().filter(e => e.statut !== 'ANNULE');
  const company = DB.getCompany();
  const partners = getCompanyPartners(company);
  const eurRate = Number(company.eur_rate) || 655.957;

  let total_entrees = 0;
  let total_sorties = 0;
  let total_sorties_tresorerie = 0;
  let total_sorties_associes = 0;

  // Totaux strictement séparés : Actionnariat vs Dépenses Exploitation vs Comptabilité Générale
  let general_entrees = 0;
  let general_sorties = 0;
  let expenses_total = 0;
  let expenses_month = 0;
  let expenses_count = 0;
  const expenses_by_category = {};
  let shareholders_entrees = 0;
  let shareholders_sorties = 0;

  const now = new Date();
  const curMonth = now.getMonth();
  const curYear = now.getFullYear();

  const soldes_par_compte = {
    caisse_especes: 0,
    momo: 0,
    orange_money: 0,
    banque_afriland: 0,
    banque_bicec: 0,
    virement_diaspora: 0
  };
  const repartition_categories = {};

  entries.forEach(e => {
    const m = Number(e.montant) || 0;
    const cp = e.compte || 'caisse_especes';
    if (!soldes_par_compte[cp]) soldes_par_compte[cp] = 0;

    const isPartnerDirect = e.financement_mode === 'FONDS_PROPRES_ASSOCIE' || String(cp).startsWith('cca_');
    const isSh = isShareholderAccountingEntry(e, partners);

    if (e.type === 'ENTREE') {
      total_entrees += m;
      soldes_par_compte[cp] += m;
      if (isSh) {
        shareholders_entrees += m;
      } else {
        general_entrees += m;
      }
    } else {
      total_sorties += m;
      if (isPartnerDirect) {
        total_sorties_associes += m;
        soldes_par_compte[cp] += m;
      } else {
        total_sorties_tresorerie += m;
        soldes_par_compte[cp] -= m;
      }

      const cat = e.categorie || 'FRAIS_DIVERS';
      repartition_categories[cat] = (repartition_categories[cat] || 0) + m;

      if (isSh) {
        shareholders_sorties += m;
      } else {
        general_sorties += m;
        expenses_total += m;
        expenses_count += 1;
        expenses_by_category[cat] = (expenses_by_category[cat] || 0) + m;
        const d = e.date ? new Date(e.date) : null;
        if (d && d.getMonth() === curMonth && d.getFullYear() === curYear) {
          expenses_month += m;
        }
      }
    }
  });

  // Trésorerie liquide disponible (Caisse boutique + Mobile Money + Banques locales)
  const tresorerie_liquide_fcfa = (soldes_par_compte.caisse_especes || 0) +
                                  (soldes_par_compte.momo || 0) +
                                  (soldes_par_compte.orange_money || 0) +
                                  (soldes_par_compte.banque_afriland || 0) +
                                  (soldes_par_compte.banque_bicec || 0);

  const solde_net = total_entrees - total_sorties;
  const general_solde_net = general_entrees - general_sorties;

  res.json({
    success: true,
    total_entrees_fcfa: total_entrees,
    total_entrees_eur: Math.round((total_entrees / eurRate) * 100) / 100,
    total_sorties_fcfa: total_sorties,
    total_sorties_eur: Math.round((total_sorties / eurRate) * 100) / 100,
    total_sorties_tresorerie_fcfa: total_sorties_tresorerie,
    total_sorties_associes_fcfa: total_sorties_associes,
    tresorerie_liquide_fcfa: tresorerie_liquide_fcfa,
    tresorerie_liquide_eur: Math.round((tresorerie_liquide_fcfa / eurRate) * 100) / 100,
    solde_net_fcfa: solde_net,
    solde_net_eur: Math.round((solde_net / eurRate) * 100) / 100,
    // Métriques dédiées séparées
    general_entrees_fcfa: general_entrees,
    general_entrees_eur: Math.round((general_entrees / eurRate) * 100) / 100,
    general_sorties_fcfa: general_sorties,
    general_sorties_eur: Math.round((general_sorties / eurRate) * 100) / 100,
    general_solde_net_fcfa: general_solde_net,
    general_solde_net_eur: Math.round((general_solde_net / eurRate) * 100) / 100,
    expenses_total_fcfa: expenses_total,
    expenses_total_eur: Math.round((expenses_total / eurRate) * 100) / 100,
    expenses_month_fcfa: expenses_month,
    expenses_month_eur: Math.round((expenses_month / eurRate) * 100) / 100,
    expenses_count,
    expenses_by_category,
    shareholders_entrees_fcfa: shareholders_entrees,
    shareholders_sorties_fcfa: shareholders_sorties,
    soldes_par_compte,
    repartition_categories,
    eur_rate: eurRate
  });
});

app.post('/api/accounting/entries', (req, res) => {
  const authUser = getAuthUser(req);
  const {
    type,
    libelle,
    montant,
    categorie,
    compte = 'caisse_especes',
    tiers,
    reference_piece,
    date,
    notes,
    financement_mode,
    partner_id,
    receipt_photo_url
  } = req.body;

  const normalizedType = (type || 'SORTIE').toUpperCase() === 'ENTREE' ? 'ENTREE' : 'SORTIE';

  // VERROUILLAGE STRICT : Seul le Super Admin peut enregistrer un montant/contribution partenaire
  const isPartnerMoneyEntry = Boolean(
    partner_id ||
    financement_mode === 'FONDS_PROPRES_ASSOCIE' ||
    String(compte || '').startsWith('cca_') ||
    ['APPORT_ASSOCIE', 'APPORT_CAPITAL', 'REMBOURSEMENT_ASSOCIE'].includes(categorie)
  );
  if (isPartnerMoneyEntry && !isPlatformAdmin(authUser)) {
    return res.status(403).json({
      success: false,
      message: "Seul l'Administrateur de Plateforme (Super Admin) peut saisir ou modifier les montants et pourcentages des partenaires."
    });
  }

  // Droits d'accès :
  // - Dépense courante (SORTIE non-partenaire) : formulaire unifié accessible à toute l'équipe boutique (employé, directeur, partenaire, admin)
  // - Entrée comptable (recette manuelle) : réservée aux rôles avec droit Comptabilité / Partenaire+
  if (normalizedType === 'ENTREE') {
    if (!isPartnerOrHigher(authUser) && !userHasPermission(authUser, 'accounting.view')) {
      return res.status(403).json({ success: false, message: "Accès non autorisé pour enregistrer une recette comptable." });
    }
  } else {
    const canRecordExpense = isDirectorOrHigher(authUser) || isPartnerOrHigher(authUser) ||
      userHasPermission(authUser, 'accounting.view') || userHasPermission(authUser, 'caisse.manage') || userHasPermission(authUser, 'pos.sell');
    if (!canRecordExpense) {
      return res.status(403).json({ success: false, message: "Accès non autorisé pour enregistrer une dépense." });
    }
  }

  if (!libelle || !libelle.trim()) {
    return res.status(400).json({ success: false, message: "Le libellé de l'opération est obligatoire." });
  }

  const montantNum = Number(montant) || 0;
  if (montantNum <= 0) {
    return res.status(400).json({ success: false, message: "Le montant doit être un nombre positif supérieur à zéro." });
  }

  let cleanReceiptPhoto = '';
  if (receipt_photo_url && typeof receipt_photo_url === 'string') {
    const trimmed = receipt_photo_url.trim();
    if (trimmed.startsWith('data:image/') && trimmed.length <= 600000) {
      cleanReceiptPhoto = trimmed;
    } else if (trimmed.length > 600000) {
      return res.status(400).json({ success: false, message: "La photo du reçu est trop lourde. Veuillez réessayer." });
    }
  }

  const entries = DB.getAccountingEntries();
  const company = DB.getCompany();
  const year = new Date().getFullYear();
  const numEcriture = `ECR-${year}-${String(entries.length + 1).padStart(4, '0')}`;
  const nowISO = date ? new Date(date).toISOString() : new Date().toISOString();

  // Détermination dynamique du compte et du partenaire (sans distinction Europe/Afrique)
  const partners = getCompanyPartners(company);
  let effectiveCompte = compte;
  let effectivePartnerId = partner_id || null;

  if (effectivePartnerId) {
    const matchedPartner = partners.find(p => p.id === effectivePartnerId);
    if (matchedPartner && financement_mode === 'FONDS_PROPRES_ASSOCIE') {
      effectiveCompte = matchedPartner.cca_account || `cca_${matchedPartner.id}`;
    }
  } else if (effectiveCompte && String(effectiveCompte).startsWith('cca_')) {
    const matchedByCompte = partners.find(p => p.cca_account === effectiveCompte);
    if (matchedByCompte) {
      effectivePartnerId = matchedByCompte.id;
    }
  }

  const newEntry = {
    id: "ACC-" + Date.now(),
    numero_ecriture: numEcriture,
    date: nowISO,
    type: normalizedType,
    libelle: libelle.trim(),
    montant: montantNum,
    montant_eur: Math.round((montantNum / company.eur_rate) * 100) / 100,
    compte: effectiveCompte,
    compte_label: resolveCompteLabel(effectiveCompte, partners),
    categorie: categorie || (normalizedType === 'ENTREE' ? 'AUTRE_RECETTE' : 'FRAIS_DIVERS'),
    categorie_label: CATEGORIE_LABELS[categorie] || categorie || 'Divers',
    tiers: tiers ? tiers.trim() : "",
    reference_piece: reference_piece ? reference_piece.trim() : "",
    receipt_photo_url: cleanReceiptPhoto,
    enregistre_par: authUser ? authUser.name : "Employée Boutique",
    statut: "VALIDE",
    financement_mode: financement_mode || (String(effectiveCompte).startsWith('cca_') ? 'FONDS_PROPRES_ASSOCIE' : 'TRESORERIE_SOCIETE'),
    partner_id: effectivePartnerId || null,
    notes: notes ? notes.trim() : ""
  };

  entries.push(newEntry);
  DB.saveAccountingEntries(entries);

  // Note métier : les dépenses enregistrées ici sont comptabilisées dans Sorties & Comptabilité
  // sans être déduites automatiquement du tiroir-caisse journalier.

  const auditDetails = `Écriture ${numEcriture} [${normalizedType}] : ${libelle} - ${montantNum.toLocaleString()} FCFA (${COMPTE_LABELS[effectiveCompte] || effectiveCompte}). Financement: ${newEntry.financement_mode}${effectivePartnerId ? ` (Associé: ${effectivePartnerId})` : ''}${cleanReceiptPhoto ? ' [Photo reçu jointe]' : ''}. Tiers: ${tiers || 'N/A'}.`;
  DB.logAudit(
    authUser,
    normalizedType === 'ENTREE' ? 'ENTREE_COMPTABLE' : 'SORTIE_COMPTABLE',
    auditDetails,
    "FINANCE"
  );

  res.json({ success: true, entry: newEntry });
});

// Modifier une écriture comptable / montant partenaire (EXCLUSIF SUPER ADMIN)
app.put('/api/accounting/entries/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isPlatformAdmin(authUser)) {
    return res.status(403).json({
      success: false,
      message: "Seul l'Administrateur de Plateforme (Super Admin) peut modifier les montants enregistrés."
    });
  }
  const entries = DB.getAccountingEntries();
  const entry = entries.find(e => e.id === req.params.id || e.numero_ecriture === req.params.id);
  if (!entry) return res.status(404).json({ success: false, message: "Écriture introuvable" });

  const company = DB.getCompany();
  const partners = getCompanyPartners(company);
  const oldAmount = Number(entry.montant) || 0;

  if (req.body.montant !== undefined) {
    const m = Number(req.body.montant);
    if (m <= 0) return res.status(400).json({ success: false, message: "Le montant doit être supérieur à zéro." });
    entry.montant = m;
    entry.montant_eur = Math.round((m / (company.eur_rate || 655.957)) * 100) / 100;
  }
  if (req.body.libelle && req.body.libelle.trim()) entry.libelle = req.body.libelle.trim();
  if (req.body.reference_piece !== undefined) entry.reference_piece = String(req.body.reference_piece).trim();
  if (req.body.notes !== undefined) entry.notes = String(req.body.notes).trim();
  if (req.body.partner_id !== undefined) entry.partner_id = req.body.partner_id || null;
  if (req.body.compte) {
    entry.compte = req.body.compte;
    entry.compte_label = resolveCompteLabel(entry.compte, partners);
  }
  entry.modifie_par = authUser.name;
  entry.date_modification = new Date().toISOString();

  DB.saveAccountingEntries(entries);
  DB.logAudit(
    authUser,
    "MODIFICATION_MONTANT_PARTENAIRE",
    `Modification écriture ${entry.numero_ecriture} : ${oldAmount.toLocaleString()} F -> ${entry.montant.toLocaleString()} F (${entry.libelle})`,
    "FINANCE"
  );
  res.json({ success: true, entry, message: `Montant mis à jour : ${entry.montant.toLocaleString()} FCFA.` });
});

app.delete('/api/accounting/entries/:id', (req, res) => {
  const authUser = getAuthUser(req);
  const entries = DB.getAccountingEntries();
  const entry = entries.find(e => e.id === req.params.id || e.numero_ecriture === req.params.id);
  if (!entry) return res.status(404).json({ success: false, message: "Écriture introuvable" });

  const isPartnerEntry = Boolean(
    entry.partner_id ||
    entry.financement_mode === 'FONDS_PROPRES_ASSOCIE' ||
    String(entry.compte || '').startsWith('cca_') ||
    ['APPORT_ASSOCIE', 'APPORT_CAPITAL', 'REMBOURSEMENT_ASSOCIE'].includes(entry.categorie)
  );
  if (isPartnerEntry && !isPlatformAdmin(authUser)) {
    return res.status(403).json({
      success: false,
      message: "Seul l'Administrateur de Plateforme (Super Admin) peut annuler une contribution partenaire."
    });
  }
  if (!isPartnerEntry && !isDirectorOrHigher(authUser) && !userHasPermission(authUser, 'accounting.view')) {
    return res.status(403).json({
      success: false,
      message: "Annulation d'écriture réservée au Directeur / Partenaire / Administrateur."
    });
  }

  entry.statut = "ANNULE";
  entry.annule_par = authUser ? authUser.name : "Direction";
  entry.date_annulation = new Date().toISOString();

  DB.saveAccountingEntries(entries);
  DB.logAudit(authUser, "ANNULATION_ECRITURE", `Annulation de l'écriture ${entry.numero_ecriture} : ${entry.libelle} (${entry.montant.toLocaleString()} FCFA)`, "FINANCE");

  res.json({ success: true, message: "Écriture annulée avec succès" });
});

// ==========================================
// 10. COMMERCIAUX & APPORTEURS D'AFFAIRES
// ==========================================
app.get('/api/commerciaux', (req, res) => {
  const authUser = getAuthUser(req);
  let commerciaux = DB.getCommerciaux();
  const sales = DB.getSales();
  const entries = DB.getAccountingEntries();

  // Restriction rôle commercial : ne peut voir QUE sa propre fiche
  const isCommercial = authUser && authUser.role === 'commercial';
  if (isCommercial) {
    commerciaux = commerciaux.filter(c => 
      c.id === authUser.commercial_id || 
      (c.code_promo && authUser.code_promo && c.code_promo.toUpperCase() === authUser.code_promo.toUpperCase())
    );
  }

  const enriched = commerciaux.map(c => {
    const codeClean = (c.code_promo || '').toUpperCase();
    const mySales = sales.filter(s => s.commercial && (s.commercial.commercial_code === codeClean || s.commercial.commercial_id === c.id));
    const total_ca = mySales.reduce((acc, s) => acc + (Number(s.total_ttc) || 0), 0);
    const total_commissions = mySales.reduce((acc, s) => acc + (Number(s.commercial.montant_commission_fcfa) || 0), 0);

    // Paid commissions from accounting entries
    const myPayouts = entries.filter(e => e.categorie === 'COMMISSIONS_APPORTEURS' && e.partner_id === c.id && e.statut !== 'ANNULE');
    const commissions_payees = myPayouts.reduce((acc, e) => acc + (Number(e.montant) || 0), 0);
    const commissions_dues = Math.max(0, total_commissions - commissions_payees);

    return {
      ...c,
      nombre_ventes: mySales.length,
      total_ca_fcfa: total_ca,
      total_commissions_fcfa: total_commissions,
      commissions_payees_fcfa: commissions_payees,
      commissions_dues_fcfa: commissions_dues,
      ventes: mySales.map(s => {
        const clientRefId = s.client ? (s.client.id || 'CLI-' + s.id.slice(-4)) : 'CLI-' + s.id.slice(-4);
        return {
          id: s.id,
          invoice_number: s.invoice_number,
          date: s.date,
          // IMPORTANT : Anonymisation stricte pour le commercial (aucune fuite de nom ou coordonnées client)
          client_id: clientRefId,
          client_name: isCommercial ? `Client anonymisé (Réf: ${clientRefId})` : (s.client ? s.client.name : "Client Comptoir"),
          total_ttc: s.total_ttc,
          commission_fcfa: s.commercial.montant_commission_fcfa,
          statut_paiement: s.statut_paiement
        };
      }),
      reglements: myPayouts.map(p => ({
        id: p.id,
        numero_ecriture: p.numero_ecriture,
        date: p.date,
        montant: p.montant,
        compte: p.compte || 'caisse_especes',
        compte_label: p.compte_label || COMPTE_LABELS[p.compte] || p.mode_reglement || 'Espèces / Caisse',
        mode_reglement: p.compte_label || p.mode_reglement || 'Espèces / Caisse',
        reference_piece: p.reference_piece
      }))
    };
  });

  // Répertoire unifié de tous les codes promo (commerciaux, clients, fournisseurs, employés/utilisateurs) pour le POS
  let promo_directory = [];
  if (!isCommercial) {
    const seenCodes = new Set();
    const pushEntry = (item) => {
      const code = String((item && item.code_promo) || '').trim().toUpperCase();
      if (!code || seenCodes.has(code)) return;
      seenCodes.add(code);
      promo_directory.push({ ...item, code_promo: code });
    };
    enriched.filter(c => c.statut !== 'inactif').forEach(c => pushEntry({
      entity_type: c.type_apporteur === 'CLIENT_PARRAIN' ? 'client' : (c.type_apporteur === 'FOURNISSEUR_PARRAIN' ? 'supplier' : (c.type_apporteur === 'EMPLOYE_PARRAIN' ? 'user' : 'commercial')),
      id: c.id,
      client_id: c.client_id || null,
      supplier_id: c.supplier_id || null,
      user_id: c.user_id || null,
      name: c.name,
      phone: c.phone || '',
      label: c.profession || 'Commercial',
      code_promo: c.code_promo
    }));
    ensureClientsHavePromoCodes().forEach(c => {
      if (!c || c.is_default || c.id === 'CLI-001') return;
      pushEntry({ entity_type: 'client', id: c.id, client_id: c.id, name: c.name, phone: c.phone || '', label: 'Client', code_promo: c.code_promo });
    });
    ensureSuppliersHavePromoCodes().forEach(s => {
      if (!s) return;
      pushEntry({ entity_type: 'supplier', id: s.id, supplier_id: s.id, name: s.name, phone: s.phone || '', label: s.category || 'Fournisseur', code_promo: s.code_promo });
    });
    ensureUsersHavePromoCodes().forEach(u => {
      if (!u || u.active === false) return;
      pushEntry({ entity_type: 'user', id: u.id, user_id: u.id, name: u.name, phone: u.phone || '', label: u.roleLabel || buildRoleLabel(getUserRoles(u)) || 'Équipe', code_promo: u.code_promo });
    });
  }

  res.json({ success: true, commerciaux: enriched, promo_directory });
});

app.get('/api/commerciaux/check-code/:code', (req, res) => {
  const code = (req.params.code || '').trim().toUpperCase();
  const resolved = resolveCommercialOrClientByCode(code, false);
  if (!resolved || !resolved.commercial) {
    return res.status(404).json({ success: false, message: "Code commercial / promo introuvable ou inactif" });
  }
  const comm = resolved.commercial;
  res.json({
    success: true,
    commercial: {
      id: comm.id,
      client_id: comm.client_id || null,
      type_apporteur: comm.type_apporteur || 'ARTISAN_PRO',
      name: comm.name,
      phone: comm.phone || '',
      code_promo: comm.code_promo,
      profession: comm.profession || 'Apporteur / Parrain',
      taux_commission: Number(comm.taux_commission) || 0,
      mode_commission: 'PAR_ARTICLE'
    }
  });
});

app.post('/api/commerciaux', (req, res) => {
  const authUser = getAuthUser(req);
  if (authUser && authUser.role === 'commercial') {
    return res.status(403).json({ success: false, message: "Action réservée à la direction et aux employés" });
  }
  const { name, phone, profession, code_promo, taux_commission, notes, force_duplicate } = req.body;
  if (!name || !code_promo) {
    return res.status(400).json({ success: false, message: "Le nom et le code promo sont obligatoires" });
  }

  const cleanCode = code_promo.trim().toUpperCase().replace(/\s+/g, '-');
  const commerciaux = DB.getCommerciaux();
  if (commerciaux.some(c => (c.code_promo || '').toUpperCase() === cleanCode)) {
    return res.status(400).json({ success: false, message: `Le code promo "${cleanCode}" est déjà attribué à un autre commercial.` });
  }

  if (!force_duplicate) {
    const duplicates = findContactDuplicates({ entityType: 'commercial', name: name.trim(), phone: phone ? phone.trim() : '' });
    if (duplicates.length > 0) {
      return res.status(409).json({
        success: false,
        duplicate_warning: true,
        duplicates,
        message: "Un contact similaire existe déjà dans la plateforme."
      });
    }
  }

  const newComm = {
    id: generateUniqueRecordId("com_", commerciaux),
    name: name.trim(),
    phone: phone ? phone.trim() : "",
    profession: profession ? profession.trim() : "Apporteur Indépendant",
    code_promo: cleanCode,
    taux_commission: Number(taux_commission) || 0,
    mode_commission: "PAR_ARTICLE",
    statut: "actif",
    notes: notes ? notes.trim() : "",
    date_creation: new Date().toISOString()
  };

  commerciaux.push(newComm);
  DB.saveCommerciaux(commerciaux);
  DB.logAudit(authUser, "CREATION_COMMERCIAL", `Création apporteur d'affaires ${newComm.name} (Code: ${newComm.code_promo}, Commission par article FCFA/u)`, "PARAMETRES");

  res.json({ success: true, commercial: newComm });
});

app.put('/api/commerciaux/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (authUser && authUser.role === 'commercial') {
    return res.status(403).json({ success: false, message: "Action réservée à la direction et aux employés" });
  }
  const commerciaux = DB.getCommerciaux();
  const comm = commerciaux.find(c => c.id === req.params.id);
  if (!comm) return res.status(404).json({ success: false, message: "Commercial introuvable" });

  const { name, phone, profession, code_promo, taux_commission, statut, notes, force_duplicate } = req.body;
  const nextName = name ? name.trim() : comm.name;
  const nextPhone = phone !== undefined ? phone.trim() : (comm.phone || '');

  if (!force_duplicate) {
    const nameChanged = normalizeContactName(nextName) !== normalizeContactName(comm.name);
    const phoneChanged = normalizeContactPhone(nextPhone) !== normalizeContactPhone(comm.phone);
    if (nameChanged || phoneChanged) {
      const duplicates = findContactDuplicates({
        entityType: 'commercial',
        excludeId: comm.id,
        linkedIds: { client: comm.client_id || null },
        name: nameChanged ? nextName : '',
        phone: phoneChanged ? nextPhone : ''
      });
      if (duplicates.length > 0) {
        return res.status(409).json({
          success: false,
          duplicate_warning: true,
          is_update: true,
          record_id: comm.id,
          duplicates,
          message: "Les informations modifiées correspondent aussi à une autre fiche existante."
        });
      }
    }
  }

  comm.name = nextName;
  comm.phone = nextPhone;
  if (profession !== undefined) comm.profession = profession.trim();
  if (taux_commission !== undefined) comm.taux_commission = Number(taux_commission) || comm.taux_commission;
  if (statut) comm.statut = statut;
  if (notes !== undefined) comm.notes = notes.trim();

  if (code_promo && code_promo.trim()) {
    const cleanCode = code_promo.trim().toUpperCase().replace(/\s+/g, '-');
    if (commerciaux.some(c => c.id !== comm.id && (c.code_promo || '').toUpperCase() === cleanCode)) {
      return res.status(400).json({ success: false, message: `Le code promo "${cleanCode}" est déjà utilisé.` });
    }
    comm.code_promo = cleanCode;
  }

  DB.saveCommerciaux(commerciaux);
  DB.logAudit(authUser, "MODIFICATION_COMMERCIAL", `Mise à jour commercial ${comm.name} (Code: ${comm.code_promo})`, "PARAMETRES");

  res.json({ success: true, commercial: comm });
});

app.delete('/api/commerciaux/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isDirectorOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Désactivation d'un commercial réservée au Directeur et aux profils supérieurs." });
  }
  const commerciaux = DB.getCommerciaux();
  const comm = commerciaux.find(c => c.id === req.params.id);
  if (!comm) return res.status(404).json({ success: false, message: "Commercial introuvable" });

  comm.statut = "inactif";
  DB.saveCommerciaux(commerciaux);
  DB.logAudit(authUser, "DESACTIVATION_COMMERCIAL", `Désactivation de l'apporteur ${comm.name}`, "PARAMETRES");

  res.json({ success: true, message: `L'apporteur "${comm.name}" a été désactivé.` });
});

app.post('/api/commerciaux/:id/pay-commission', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'caisse.manage') && !isDirectorOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Versement de commission réservé à la caisse autorisée ou à la direction." });
  }
  const { montant, mode_reglement = 'caisse_especes', reference_piece, notes } = req.body;
  const montantNum = Number(montant) || 0;
  if (montantNum <= 0) {
    return res.status(400).json({ success: false, message: "Le montant de la commission doit être supérieur à zéro." });
  }

  const commerciaux = DB.getCommerciaux();
  const comm = commerciaux.find(c => c.id === req.params.id);
  if (!comm) return res.status(404).json({ success: false, message: "Commercial introuvable" });

  const entries = DB.getAccountingEntries();
  const company = DB.getCompany();
  const year = new Date().getFullYear();
  const numEcriture = `ECR-${year}-${String(entries.length + 1).padStart(4, '0')}`;
  const nowISO = new Date().toISOString();

  const newEntry = {
    id: "ACC-" + Date.now(),
    numero_ecriture: numEcriture,
    date: nowISO,
    type: "SORTIE",
    libelle: `Règlement commission apporteur d'affaires : ${comm.name} (Code: ${comm.code_promo})`,
    montant: montantNum,
    montant_eur: Math.round((montantNum / company.eur_rate) * 100) / 100,
    compte: mode_reglement,
    compte_label: COMPTE_LABELS[mode_reglement] || mode_reglement,
    categorie: "COMMISSIONS_APPORTEURS",
    categorie_label: "Commissions & Rémunérations Apporteurs d'Affaires",
    tiers: comm.name,
    reference_piece: reference_piece || `COMM-${comm.code_promo}-${Date.now().toString().slice(-4)}`,
    enregistre_par: authUser ? authUser.name : "Direction",
    statut: "VALIDE",
    financement_mode: "TRESORERIE_SOCIETE",
    partner_id: comm.id,
    notes: notes || `Paiement commission sur ventes référées par ${comm.name}`
  };

  entries.push(newEntry);
  DB.saveAccountingEntries(entries);

  if (mode_reglement === 'caisse_especes') {
    const cashSessions = DB.getCashSessions();
    const activeSession = cashSessions.find(s => s.statut === 'OUVERTE');
    if (activeSession) {
      activeSession.total_depenses += montantNum;
      DB.saveCashSessions(cashSessions);
    }
  } else if (mode_reglement === 'avoir_boutique' && comm.client_id) {
    const clients = DB.getClients();
    const cli = clients.find(c => c.id === comm.client_id);
    if (cli) {
      cli.avoir_disponible = (Number(cli.avoir_disponible) || 0) + montantNum;
      DB.saveClients(clients);
    }
  } else if (mode_reglement === 'deduction_credit' && comm.client_id) {
    const credits = DB.getClientCredits();
    let remainingToApply = montantNum;
    credits.forEach(cred => {
      if (remainingToApply <= 0) return;
      if (cred.statut !== 'SOLDE' && (cred.client_id === comm.client_id || (cred.client_name && cred.client_name.toLowerCase() === comm.name.toLowerCase()))) {
        const due = Number(cred.solde_restant_du) || 0;
        if (due > 0) {
          const applied = Math.min(due, remainingToApply);
          cred.montant_deja_paye = (Number(cred.montant_deja_paye) || 0) + applied;
          cred.solde_restant_du = Math.max(0, due - applied);
          if (cred.solde_restant_du === 0) cred.statut = 'SOLDE';
          cred.versements = cred.versements || [];
          cred.versements.push({
            id: 'VRS-COMM-' + Date.now(),
            date: nowISO,
            montant: applied,
            mode: 'COMPENSATION_COMMISSION',
            reference: newEntry.reference_piece,
            enregistre_par: authUser ? authUser.name : 'Direction'
          });
          remainingToApply -= applied;
        }
      }
    });
    DB.saveClientCredits(credits);
    if (remainingToApply > 0) {
      const clients = DB.getClients();
      const cli = clients.find(c => c.id === comm.client_id);
      if (cli) {
        cli.avoir_disponible = (Number(cli.avoir_disponible) || 0) + remainingToApply;
        DB.saveClients(clients);
      }
    }
  }

  DB.logAudit(
    authUser,
    "PAIEMENT_COMMISSION_APPORTEUR",
    `Paiement commission ${montantNum.toLocaleString()} FCFA à ${comm.name} (${comm.code_promo}) via ${mode_reglement}`,
    "FINANCE"
  );

  res.json({ success: true, message: `Commission de ${montantNum.toLocaleString()} FCFA versée avec succès à ${comm.name}`, entry: newEntry });
});

// ==========================================
// 11. COMMANDES FOURNISSEURS & BESOINS
// ==========================================
app.get('/api/supplier-orders', (req, res) => {
  const sales = DB.getSales();
  const supplierOrders = getUnifiedSupplierOrders(sales);
  const customerOrders = DB.getCustomerOrders();
  const products = DB.getProducts();

  const salesById = new Map(sales.map(s => [s.id, s]));
  const salesByInv = new Map(sales.map(s => [s.invoice_number, s]));

  const pendingBackorders = [];
  sales.forEach(s => {
    if (s.has_backorder && s.besoins_fournisseur) {
      s.besoins_fournisseur.forEach((b, idx) => {
        if (b.statut === 'LIVRE') return;
        const prod = products.find(p => p.id === b.product_id);
        pendingBackorders.push({
          id: `BSO-VENTE-${s.id}-${idx}`,
          source: 'VENTE',
          sale_id: s.id,
          invoice_number: s.invoice_number,
          date: s.date,
          client_id: s.client ? (s.client.id || '') : '',
          client_name: s.client ? s.client.name : "Client",
          client_phone: s.client ? s.client.phone : "",
          product_id: b.product_id,
          product_name: b.product_name,
          quantite: b.quantite_manquante,
          unite: b.unite || "pièce",
          prix_achat_unitaire: prod ? (Number(prod.prix_achat_ht) || Number(prod.pump) || 0) : 0,
          supplier_id: prod ? (prod.fournisseur_id || (Array.isArray(prod.supplier_ids) && prod.supplier_ids[0]) || '') : '',
          statut: b.statut || "EN_ATTENTE_COMMANDE_FOURNISSEUR",
          fournisseur_cmd_id: b.fournisseur_cmd_id || ''
        });
      });
    }
  });

  customerOrders.forEach(o => {
    if (o.type_commande === 'COMMANDE_SPECIAL_FOURNISSEUR' && o.statut !== 'LIVRE' && o.statut !== 'ANNULE') {
      (o.items || []).forEach((it, idx) => {
        pendingBackorders.push({
          id: `BSO-CMD-${o.id}-${idx}`,
          source: 'COMMANDE_CLIENT',
          order_id: o.id,
          order_number: o.order_number,
          date: o.date_commande,
          client_id: o.client ? (o.client.id || '') : '',
          client_name: o.client ? o.client.name : "Client",
          client_phone: o.client ? o.client.phone : "",
          product_id: it.product_id,
          product_name: it.name,
          quantite: it.quantite,
          unite: it.unite_vente || "carton",
          statut: o.statut_fournisseur || "EN_ATTENTE_COMMANDE_FOURNISSEUR"
        });
      });
    }
  });

  const enrichedOrders = supplierOrders.slice().reverse().map(o => {
    const linkedSale = (o.sale_id && salesById.get(o.sale_id)) || (o.invoice_number && salesByInv.get(o.invoice_number)) || null;
    const saleTotal = linkedSale ? (Number(linkedSale.total_ttc) || 0) : 0;
    const salePaid = linkedSale
      ? (linkedSale.reglement && linkedSale.reglement.montant_paye !== undefined ? Number(linkedSale.reglement.montant_paye) : saleTotal)
      : 0;
    const saleRem = linkedSale
      ? (linkedSale.reglement && linkedSale.reglement.montant_credit !== undefined ? Number(linkedSale.reglement.montant_credit) : Math.max(0, saleTotal - salePaid))
      : 0;
    return {
      ...o,
      linked_sale_status: linkedSale ? (linkedSale.statut_paiement || (saleRem > 0 ? 'PARTIEL' : 'PAYE')) : null,
      linked_sale_total: saleTotal,
      linked_sale_paid: salePaid,
      linked_sale_remaining: saleRem,
      linked_sale_client_phone: (linkedSale && linkedSale.client && linkedSale.client.phone) || o.client_phone || ''
    };
  });

  res.json({
    success: true,
    orders: enrichedOrders,
    pending_backorders: pendingBackorders
  });
});

app.post('/api/supplier-orders', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'orders.manage') && !userHasPermission(authUser, 'pos.sell')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à créer une commande fournisseur." });
  }
  const { supplier_id, supplier_name, articles, motif, livraison_prevue, besoins_inclus, frais_transport = 0 } = req.body;

  if (!articles || !articles.length) {
    return res.status(400).json({ success: false, message: "Veuillez ajouter au moins un article à la commande fournisseur." });
  }

  const supplierOrders = DB.getSupplierOrders();
  const year = new Date().getFullYear();
  const nowISO = new Date().toISOString();
  const numCmd = `CMD-FOURN-${year}${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(supplierOrders.length + 1).padStart(3, '0')}`;

  const productsAll = DB.getProducts();
  const categoriesAll = DB.getCategories ? DB.getCategories() : [];
  let total_ht = 0;
  const normalizedArticles = articles.map(a => {
    const prodRec = a.product_id ? productsAll.find(p => p.id === a.product_id) : null;
    const isTileM2 = Boolean(
      a.is_tile_m2 === true ||
      (a.is_tile_m2 !== false && prodRec && isTileProductBackend(prodRec, categoriesAll))
    );
    const m2Factor = isTileM2
      ? (Number(a.surface_par_carton_m2) > 0 ? Number(a.surface_par_carton_m2) : getProductM2PerCartonBackend(prodRec, categoriesAll))
      : 1;
    const qty = Number(a.quantite) || 0;
    const unitBuy = Number(a.prix_achat_unitaire) || 0;
    const lineTotal = Math.round(qty * m2Factor * unitBuy);
    total_ht += lineTotal;
    return {
      ...a,
      is_tile_m2: isTileM2,
      surface_par_carton_m2: isTileM2 ? m2Factor : 1,
      surface_totale_m2: isTileM2 ? Math.round(qty * m2Factor * 100) / 100 : null,
      total_achat: lineTotal
    };
  });
  const transportNum = Math.max(0, Math.round(Number(frais_transport) || 0));

  const newOrder = {
    id: "SF-" + Date.now(),
    order_number: numCmd,
    supplier_id: supplier_id || "sup_1",
    supplier_name: supplier_name || "Fournisseur Usine",
    date_commande: nowISO,
    statut: "COMMANDE",
    motif: motif || "Réapprovisionnement stock & commandes clients",
    articles: normalizedArticles,
    total_ht: total_ht,
    frais_transport: transportNum,
    total_cout_avec_transport: total_ht + transportNum,
    livraison_prevue: livraison_prevue || "",
    besoins_clients_inclus: besoins_inclus || [],
    cree_par: authUser ? authUser.name : "Direction"
  };

  supplierOrders.push(newOrder);
  DB.saveSupplierOrders(supplierOrders);

  if (besoins_inclus && besoins_inclus.length > 0) {
    const sales = DB.getSales();
    let updatedSales = false;
    sales.forEach(s => {
      if (s.besoins_fournisseur) {
        s.besoins_fournisseur.forEach(b => {
          if (besoins_inclus.includes(b.product_id)) {
            b.statut = "COMMANDE_CHEZ_FOURNISSEUR";
            b.fournisseur_cmd_id = newOrder.order_number;
            updatedSales = true;
          }
        });
      }
    });
    if (updatedSales) DB.saveSales(sales);
  }

  DB.logAudit(authUser, "COMMANDE_FOURNISSEUR", `Création commande fournisseur ${numCmd} auprès de ${newOrder.supplier_name} : ${total_ht.toLocaleString()} FCFA`, "STOCK");

  res.json({ success: true, order: newOrder });
});

app.post('/api/supplier-orders/:id/receive', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'orders.manage') && !userHasPermission(authUser, 'stock.entry')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à réceptionner une commande fournisseur." });
  }
  const supplierOrders = DB.getSupplierOrders();
  const order = supplierOrders.find(o => o.id === req.params.id || o.order_number === req.params.id);
  if (!order) return res.status(404).json({ success: false, message: "Commande fournisseur introuvable" });
  if (order.statut === 'RECU') return res.status(400).json({ success: false, message: "Cette commande a déjà été réceptionnée." });

  const products = DB.getProducts();
  const stockMovements = DB.getStockMovements();
  const nowISO = new Date().toISOString();

  const isClientDedicatedOrder = Boolean(order.sale_id);

  order.articles.forEach(art => {
    const prod = products.find(p => p.id === art.product_id);
    if (prod) {
      const qteRecue = Number(art.quantite) || 0;
      const prixLot = Number(art.prix_achat_unitaire) || prod.pump || 0;

      if (isClientDedicatedOrder) {
        // Commande dédiée à une vente client : le stock boutique n'avait pas été débité,
        // on ne gonfle donc pas le stock libre en rayon (marchandise réservée pour le client).
        if (prixLot > 0) prod.dernier_prix_achat = prixLot;
        stockMovements.push({
          id: "MVT-RECEP-CLI-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
          date: nowISO,
          type: "RECEPTION_COMMANDE_CLIENT",
          product_id: prod.id,
          product_name: prod.name,
          quantite: qteRecue,
          depot_id: resolveStorageLocation(req.body.depot_id, prod.depot_id),
          user_name: authUser ? authUser.name : "Direction",
          reference_document: order.invoice_number || order.order_number,
          motif: `Réception commande client ${order.order_number} (${order.supplier_name}) — Prêt pour retrait ${order.client_name || 'client'} (stock boutique inchangé).`
        });
      } else {
        const ancienStock = Math.max(0, Number(prod.stock_actuel) || 0);
        const ancienPump = Number(prod.pump) || Number(prod.prix_achat_ht) || prixLot;

        let nouveauPump = prixLot;
        if (ancienStock + qteRecue > 0) {
          nouveauPump = Math.round(((ancienStock * ancienPump) + (qteRecue * prixLot)) / (ancienStock + qteRecue));
        }

        prod.stock_actuel = ancienStock + qteRecue;
        prod.dernier_prix_achat = prixLot;
        prod.pump = nouveauPump;
        prod.prix_achat_ht = nouveauPump;

        stockMovements.push({
          id: "MVT-RECEP-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
          date: nowISO,
          type: "ENTREE_RECEPTION_FOURNISSEUR",
          product_id: prod.id,
          product_name: prod.name,
          quantite: qteRecue,
          depot_id: resolveStorageLocation(req.body.depot_id, prod.depot_id),
          user_name: authUser ? authUser.name : "Direction",
          reference_document: order.order_number,
          motif: `Réception commande fournisseur ${order.supplier_name}. PUMP ajusté de ${ancienPump} à ${nouveauPump} FCFA.`
        });
      }
    }
  });

  order.statut = "RECU";
  order.date_reception = nowISO;
  order.receptionne_par = authUser ? authUser.name : "Direction";

  DB.saveProducts(products);
  DB.saveStockMovements(stockMovements);
  DB.saveSupplierOrders(supplierOrders);

  const sales = DB.getSales();
  let updatedSales = false;
  sales.forEach(s => {
    const matchesSale = !order.sale_id || s.id === order.sale_id;
    if (matchesSale && Array.isArray(s.items)) {
      s.items.forEach(it => {
        const linked = it.supplier_order_id === order.id || (order.sale_id === s.id && order.articles.some(a => a.product_id === it.product_id));
        if (linked && it.statut_livraison !== 'LIVRE') {
          it.statut_livraison = 'PRET_A_LIVRER';
          it.date_pret = nowISO;
          updatedSales = true;
        }
      });
      if (updatedSales) recomputeSaleDeliveryState(s);
    }
    if (matchesSale && s.besoins_fournisseur) {
      s.besoins_fournisseur.forEach(b => {
        if (order.articles.some(a => a.product_id === b.product_id) && b.statut !== 'LIVRE') {
          b.statut = "PRET_POUR_LIVRAISON";
          updatedSales = true;
        }
      });
    }
  });
  if (updatedSales) DB.saveSales(sales);

  DB.logAudit(authUser, "RECEPTION_COMMANDE_FOURNISSEUR", `Réception commande fournisseur ${order.order_number} (${order.supplier_name}) : stock réapprovisionné et articles prêts pour retrait client.`, "STOCK");

  res.json({ success: true, message: `Commande fournisseur ${order.order_number} réceptionnée avec succès ! Les articles sont prêts pour le client.`, order: order });
});

  // Enregistrer une avance / règlement reversé au fournisseur (supporte les commandes embarquées dans la vente ET legacy)
app.post('/api/supplier-orders/:id/payment', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'orders.manage') && !userHasPermission(authUser, 'caisse.manage') && !userHasPermission(authUser, 'pos.sell')) {
    return res.status(403).json({ success: false, message: "Accès non autorisé." });
  }
  const { montant, mode_reglement = 'especes', motif = '' } = req.body || {};
  const amount = Math.round(Number(montant) || 0);
  if (amount <= 0) return res.status(400).json({ success: false, message: "Montant invalide." });

  const nowISO = new Date().toISOString();

  // 1. Chercher d'abord dans les commandes embarquées dans une vente (Source de Vérité Unique)
  const sales = DB.getSales() || [];
  for (let si = 0; si < sales.length; si++) {
    const s = sales[si];
    if (!Array.isArray(s.supplier_orders)) continue;
    const emb = s.supplier_orders.find(o => o.id === req.params.id || o.order_number === req.params.id);
    if (emb) {
      emb.paiements_fournisseur = Array.isArray(emb.paiements_fournisseur) ? emb.paiements_fournisseur : [];
      emb.paiements_fournisseur.push({
        numero: emb.paiements_fournisseur.length + 1,
        date: nowISO,
        montant: amount,
        mode: mode_reglement,
        motif: String(motif || '').trim() || `Règlement fournisseur ${emb.supplier_name} (${s.invoice_number})`,
        user_id: authUser ? authUser.id : null,
        user_name: authUser ? authUser.name : 'Boutique'
      });
      emb.montant_avance_verse = emb.paiements_fournisseur.reduce((sum, p) => sum + Math.round(Number(p.montant) || 0), 0);
      DB.saveSales(sales);
      const matOrder = materializeSaleSupplierOrders(s).find(o => o.id === emb.id) || emb;
      DB.logAudit(authUser, "PAIEMENT_FOURNISSEUR", `Versement de ${amount.toLocaleString()} FCFA à ${emb.supplier_name} (${emb.order_number} / ${s.invoice_number}). Total versé : ${emb.montant_avance_verse.toLocaleString()} FCFA.`, "FINANCE");
      return res.json({ success: true, order: matOrder, sale: s, message: `Versement de ${amount.toLocaleString()} FCFA au fournisseur enregistré.` });
    }
  }

  // 2. Fallback commandes legacy / réassort autonome
  const supplierOrders = DB.getSupplierOrders();
  const order = supplierOrders.find(o => o.id === req.params.id || o.order_number === req.params.id);
  if (!order) return res.status(404).json({ success: false, message: "Commande fournisseur introuvable." });

  order.paiements_fournisseur = Array.isArray(order.paiements_fournisseur) ? order.paiements_fournisseur : [];
  order.paiements_fournisseur.push({
    numero: order.paiements_fournisseur.length + 1,
    date: nowISO,
    montant: amount,
    mode: mode_reglement,
    motif: String(motif || '').trim() || `Règlement fournisseur ${order.supplier_name}`,
    user_id: authUser ? authUser.id : null,
    user_name: authUser ? authUser.name : 'Boutique'
  });
  order.montant_avance_verse = (Number(order.montant_avance_verse) || 0) + amount;
  DB.saveSupplierOrders(supplierOrders);

  DB.logAudit(authUser, "PAIEMENT_FOURNISSEUR", `Versement de ${amount.toLocaleString()} FCFA à ${order.supplier_name} (${order.order_number}). Total versé : ${order.montant_avance_verse.toLocaleString()} FCFA.`, "FINANCE");
  res.json({ success: true, order, message: `Versement de ${amount.toLocaleString()} FCFA au fournisseur enregistré.` });
});

// Marquer une commande fournisseur livrée au client & clôturée (et mettre à jour la vente liée)
app.post('/api/supplier-orders/:id/deliver-client', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'orders.manage') && !userHasPermission(authUser, 'pos.sell')) {
    return res.status(403).json({ success: false, message: "Accès non autorisé." });
  }
  const supplierOrders = DB.getSupplierOrders();
  const order = supplierOrders.find(o => o.id === req.params.id || o.order_number === req.params.id);
  if (!order) return res.status(404).json({ success: false, message: "Commande fournisseur introuvable." });

  const nowISO = new Date().toISOString();
  if (order.statut !== 'RECU') {
    order.statut = 'RECU';
    order.date_reception = nowISO;
  }
  order.statut_livraison_client = 'LIVRE_CLOTURE';
  order.date_livraison_client = nowISO;
  order.cloture = true;
  order.cloture_par = authUser ? authUser.name : 'Boutique';
  DB.saveSupplierOrders(supplierOrders);

  if (order.sale_id || order.invoice_number) {
    const sales = DB.getSales();
    const sale = sales.find(s => s.id === order.sale_id || s.invoice_number === order.invoice_number);
    if (sale) {
      (sale.items || []).forEach(it => {
        if (it.supplier_order_id === order.id || (order.articles || []).some(a => a.product_id === it.product_id)) {
          it.statut_livraison = 'LIVRE';
          it.date_livraison = nowISO;
          it.livre_par = authUser ? authUser.name : 'Boutique';
          it.quantite_dispo = Number(it.quantite) || 0;
          it.quantite_a_commander = 0;
        }
      });
      if (Array.isArray(sale.besoins_fournisseur)) {
        sale.besoins_fournisseur.forEach(b => {
          if ((order.articles || []).some(a => a.product_id === b.product_id)) b.statut = 'LIVRE';
        });
      }
      recomputeSaleDeliveryState(sale);
      DB.saveSales(sales);
    }
  }

  DB.logAudit(authUser, "CLOTURE_COMMANDE_CLIENT", `Commande ${order.order_number} (${order.supplier_name}) marquée livrée au client et clôturée.`, "VENTE");
  res.json({ success: true, order, message: `Commande ${order.order_number} marquée livrée au client et clôturée.` });
});

// Modifier une commande fournisseur (Réservé Directeur+ — bloqué pour les commandes liées à une vente : passer par Modifier la vente !)
app.put('/api/supplier-orders/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isDirectorOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Modification d'une commande fournisseur réservée au Directeur et aux profils supérieurs." });
  }

  // Bloquer la modification isolée si la commande est liée à une vente (source de vérité unique = la vente)
  const sales = DB.getSales() || [];
  const parentSale = sales.find(s => Array.isArray(s.supplier_orders) && s.supplier_orders.some(o => o.id === req.params.id || o.order_number === req.params.id));
  if (parentSale) {
    return res.status(400).json({
      success: false,
      sale_id: parentSale.id,
      message: `Cette commande est liée à la vente ${parentSale.invoice_number}. Utilisez « Modifier la vente » pour garantir la cohérence des prix et statuts.`
    });
  }

  const supplierOrders = DB.getSupplierOrders();
  const idx = supplierOrders.findIndex(o => o.id === req.params.id || o.order_number === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: "Commande fournisseur introuvable." });

  const order = supplierOrders[idx];
  if (order.sale_id) {
    return res.status(400).json({
      success: false,
      sale_id: order.sale_id,
      message: `Cette commande est liée à la vente ${order.invoice_number || order.sale_id}. Utilisez « Modifier la vente » pour la modifier sans divergence.`
    });
  }
  const oldTotal = Number(order.total_ht) || 0;
  const oldTransport = Number(order.frais_transport) || 0;
  const nowISO = new Date().toISOString();

  const {
    supplier_id,
    supplier_name,
    articles,
    frais_transport,
    montant_avance_verse,
    livraison_prevue,
    motif,
    statut
  } = req.body || {};

  if (supplier_id) {
    const suppliers = DB.getSuppliers();
    const sup = suppliers.find(s => s.id === supplier_id);
    order.supplier_id = supplier_id;
    order.supplier_name = sup ? sup.name : (supplier_name || order.supplier_name);
  } else if (supplier_name) {
    order.supplier_name = String(supplier_name).trim();
  }

  if (Array.isArray(articles) && articles.length > 0) {
    order.articles = articles.map(a => {
      const q = Math.max(0.01, Number(a.quantite) || 1);
      const u = Math.max(0, Number(a.prix_achat_unitaire) || 0);
      const isTileM2 = a.is_tile_m2 === true;
      const m2F = isTileM2 ? (Number(a.surface_par_carton_m2) > 0 ? Number(a.surface_par_carton_m2) : 1) : 1;
      return {
        ...a,
        quantite: q,
        prix_achat_unitaire: u,
        is_tile_m2: isTileM2,
        surface_par_carton_m2: m2F,
        surface_totale_m2: isTileM2 ? Math.round(q * m2F * 100) / 100 : null,
        total_achat: Math.round(q * m2F * u)
      };
    });
  }

  const totalHt = (order.articles || []).reduce((sum, a) => {
    const m2F = a.is_tile_m2 === true ? (Number(a.surface_par_carton_m2) || 1) : 1;
    return sum + (Number(a.total_achat) || Math.round((Number(a.quantite) || 0) * m2F * (Number(a.prix_achat_unitaire) || 0)));
  }, 0);
  const nextTransport = frais_transport !== undefined ? Math.max(0, Math.round(Number(frais_transport) || 0)) : oldTransport;
  const nextAvance = montant_avance_verse !== undefined ? Math.max(0, Math.round(Number(montant_avance_verse) || 0)) : (Number(order.montant_avance_verse) || 0);

  order.total_ht = totalHt;
  order.frais_transport = nextTransport;
  order.total_cout_avec_transport = totalHt + nextTransport;
  order.montant_avance_verse = nextAvance;
  if (livraison_prevue !== undefined) order.livraison_prevue = String(livraison_prevue || '').trim();
  if (motif !== undefined) order.motif = String(motif || '').trim();
  if (statut && ['EN_COURS', 'RECU', 'LIVRE_CLOTURE'].includes(statut)) {
    if (statut === 'LIVRE_CLOTURE') {
      order.statut = 'RECU';
      order.statut_livraison_client = 'LIVRE_CLOTURE';
      order.cloture = true;
    } else if (statut === 'RECU') {
      order.statut = 'RECU';
      order.statut_livraison_client = 'PRET_A_LIVRER';
      order.cloture = false;
    } else {
      order.statut = 'EN_COURS';
      order.statut_livraison_client = 'EN_ATTENTE_USINE';
      order.cloture = false;
    }
  }
  order.updated_at = nowISO;
  order.updated_by = authUser ? authUser.name : 'Direction';

  supplierOrders[idx] = order;
  DB.saveSupplierOrders(supplierOrders);

  // Synchroniser les prix d'achat et fournisseur sur la vente liée s'il y en a une
  if (order.sale_id || order.invoice_number) {
    const sales = DB.getSales();
    const sale = sales.find(s => s.id === order.sale_id || s.invoice_number === order.invoice_number);
    if (sale) {
      (order.articles || []).forEach(art => {
        const target = (sale.items || []).find((it, i) =>
          (art.item_index !== undefined && i === Number(art.item_index)) ||
          it.supplier_order_id === order.id && it.product_id === art.product_id
        );
        if (target) {
          target.supplier_id = order.supplier_id;
          target.supplier_name = order.supplier_name;
          if (art.prix_achat_unitaire > 0) {
            target.prix_achat_unitaire = art.prix_achat_unitaire;
            target.cout_achat_total = Math.round(art.prix_achat_unitaire * (Number(target.quantite) || art.quantite));
          }
        }
      });
      DB.saveSales(sales);
    }
  }

  DB.logAudit(
    authUser,
    "MODIFICATION_COMMANDE_FOURNISSEUR",
    `Modification commande ${order.order_number} (${order.supplier_name}) : Achat ${oldTotal.toLocaleString()} -> ${totalHt.toLocaleString()} F, Transport ${oldTransport.toLocaleString()} -> ${nextTransport.toLocaleString()} F.`,
    "ACHATS"
  );

  res.json({ success: true, order, message: `Commande ${order.order_number} modifiée avec succès.` });
});

// Supprimer une commande fournisseur (Réservé Directeur et au-dessus)
app.delete('/api/supplier-orders/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isDirectorOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Suppression d'une commande fournisseur réservée au Directeur et aux profils supérieurs." });
  }

  const supplierOrders = DB.getSupplierOrders();
  const idx = supplierOrders.findIndex(o => o.id === req.params.id || o.order_number === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: "Commande fournisseur introuvable." });

  const removed = supplierOrders.splice(idx, 1)[0];
  DB.saveSupplierOrders(supplierOrders);

  // Si la commande de stock (hors vente dédiée) avait déjà été réceptionnée, réajuster le stock proprement
  let stockAdjusted = false;
  if (removed.statut === 'RECU' && !removed.sale_id && Array.isArray(removed.articles) && removed.articles.length > 0) {
    const products = DB.getProducts() || [];
    const movements = DB.getStockMovements() || [];
    const nowISO = new Date().toISOString();
    removed.articles.forEach(art => {
      const prod = products.find(p => p.id === art.product_id);
      const qty = Number(art.quantite) || 0;
      if (prod && qty > 0) {
        prod.stock_actuel = Math.max(0, (Number(prod.stock_actuel) || 0) - qty);
        stockAdjusted = true;
        movements.push({
          id: "MVT-DELBC-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
          date: nowISO,
          type: "ANNULATION_RECEPTION_BC",
          product_id: prod.id,
          product_name: prod.name,
          quantite: -qty,
          depot_id: resolveStorageLocation(''),
          user_name: authUser ? authUser.name : 'Direction',
          reference_document: removed.order_number,
          motif: `Suppression BC réceptionné ${removed.order_number} par ${authUser ? authUser.name : 'Direction'}`
        });
      }
    });
    if (stockAdjusted) {
      DB.saveProducts(products);
      DB.saveStockMovements(movements);
    }
  }

  // Délier de la vente si associée et remettre les articles non livrés en A_COMMANDER
  if (removed.sale_id || removed.invoice_number) {
    const sales = DB.getSales();
    const sale = sales.find(s => s.id === removed.sale_id || s.invoice_number === removed.invoice_number);
    if (sale) {
      (sale.items || []).forEach(it => {
        if (it.supplier_order_id === removed.id) {
          it.supplier_order_id = null;
          it.supplier_order_number = null;
          if (it.statut_livraison !== 'LIVRE') {
            it.statut_livraison = 'A_COMMANDER';
            it.quantite_a_commander = Number(it.quantite) || 1;
          }
        }
      });
      recomputeSaleDeliveryState(sale);
      DB.saveSales(sales);
    }
  }

  DB.logAudit(
    authUser,
    "SUPPRESSION_COMMANDE_FOURNISSEUR",
    `Suppression de la commande fournisseur ${removed.order_number} (${removed.supplier_name} — ${Number(removed.total_ht || 0).toLocaleString()} FCFA).`,
    "ACHATS"
  );

  res.json({ success: true, message: `Commande fournisseur ${removed.order_number} supprimée.` });
});

// ==========================================
// 12. CRÉDITS CLIENTS & MENSUALITÉS
// ==========================================
app.get('/api/client-credits', (req, res) => {
  const credits = DB.getClientCredits();
  const customerOrders = DB.getCustomerOrders();

  const layaways = customerOrders
    .filter(o => o.type_commande === 'PLAN_EPARGNE_MENSUALITES')
    .map(o => ({
      id: "LAY-" + o.id,
      order_id: o.id,
      order_number: o.order_number,
      type: "PLAN_EPARGNE_MENSUALITES",
      client_name: o.client ? o.client.name : "Client",
      client_phone: o.client ? o.client.phone : "",
      date_commande: o.date_commande,
      total_ttc: o.total_ttc,
      total_verse: o.versements ? o.versements.reduce((acc, v) => acc + (Number(v.montant) || 0), 0) : (o.acompte_verse || 0),
      solde_restant_du: Math.max(0, o.total_ttc - (o.versements ? o.versements.reduce((acc, v) => acc + (Number(v.montant) || 0), 0) : (o.acompte_verse || 0))),
      versements: o.versements || [],
      statut: o.statut === 'SOLDE' ? 'SOLDE' : 'EN_COURS',
      items: o.items || []
    }));

  res.json({
    success: true,
    credits: credits.slice().reverse(),
    layaways: layaways
  });
});

app.post('/api/client-credits/:id/payment', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'credits.collect') && !userHasPermission(authUser, 'pos.sell')) {
    return res.status(403).json({ success: false, message: "Votre rôle n'est pas autorisé à encaisser un crédit client." });
  }
  const { montant, mode_reglement = 'especes', motif, reference_piece } = req.body;
  const montantNum = Number(montant) || 0;
  if (montantNum <= 0) {
    return res.status(400).json({ success: false, message: "Le montant du versement doit être supérieur à zéro." });
  }

  const credits = DB.getClientCredits();
  const credit = credits.find(c => c.id === req.params.id);
  const nowISO = new Date().toISOString();

  if (credit) {
    credit.versements = credit.versements || [];
    credit.versements.push({
      numero: credit.versements.length + 1,
      date: nowISO,
      montant: montantNum,
      mode: mode_reglement,
      motif: motif || "Règlement échéance crédit client",
      reference_piece: reference_piece || ""
    });

    credit.montant_solde = (Number(credit.montant_solde) || 0) + montantNum;
    credit.solde_restant_du = Math.max(0, credit.montant_credit_initial - credit.montant_solde);
    if (credit.solde_restant_du === 0) {
      credit.statut = "SOLDE";
      credit.date_solde = nowISO;
    }

    DB.saveClientCredits(credits);

    // Synchroniser aussi la vente liée STRICTEMENT par sale_id en priorité (évite tout télescopage de N° facture)
    if (credit.sale_id || credit.invoice_number) {
      const sales = DB.getSales();
      let linkedSale = credit.sale_id ? sales.find(s => s.id === credit.sale_id) : null;
      if (!linkedSale && credit.invoice_number) {
        const matches = sales.filter(s => s.invoice_number === credit.invoice_number && (!credit.client_id || !s.client || s.client.id === credit.client_id));
        if (matches.length === 1) linkedSale = matches[0];
      }
      if (linkedSale) {
        linkedSale.reglement = linkedSale.reglement || {};
        const prevPaid = Number(linkedSale.reglement.montant_paye) || 0;
        const tot = Number(linkedSale.total_ttc) || 0;
        linkedSale.reglement.montant_paye = Math.min(tot, prevPaid + montantNum);
        linkedSale.reglement.montant_credit = Math.max(0, tot - linkedSale.reglement.montant_paye);
        linkedSale.statut_paiement = linkedSale.reglement.montant_credit === 0 ? 'PAYE' : 'PARTIEL';
        linkedSale.paiements_client = Array.isArray(linkedSale.paiements_client) ? linkedSale.paiements_client : [];
        linkedSale.paiements_client.push({
          numero: linkedSale.paiements_client.length + 1,
          date: nowISO,
          montant: montantNum,
          mode: mode_reglement,
          motif: motif || "Règlement complémentaire client",
          reference_piece: reference_piece || "",
          user_id: authUser ? authUser.id : null,
          user_name: authUser ? authUser.name : "Boutique",
          user_code: resolveUserAcronym(authUser)
        });
        DB.saveSales(sales);
      }
    }

    if (credit.client_id) {
      const clients = DB.getClients();
      const cli = clients.find(c => c.id === credit.client_id);
      if (cli) {
        cli.encours_credit_fcfa = Math.max(0, (Number(cli.encours_credit_fcfa) || 0) - montantNum);
        DB.saveClients(clients);
      }
    }

    const cashSessions = DB.getCashSessions();
    const activeSession = cashSessions.find(s => s.statut === 'OUVERTE');
    if (activeSession) {
      if (!activeSession.encaissements_par_mode[mode_reglement]) {
        activeSession.encaissements_par_mode[mode_reglement] = 0;
      }
      activeSession.encaissements_par_mode[mode_reglement] += montantNum;
      activeSession.total_encaissements += montantNum;
      DB.saveCashSessions(cashSessions);
    }

    DB.logAudit(authUser, "REGLEMENT_CREDIT_CLIENT", `Règlement crédit ${credit.invoice_number} par ${credit.client_name} : ${montantNum.toLocaleString()} FCFA (${mode_reglement}). Reste dû : ${credit.solde_restant_du.toLocaleString()} FCFA`, "FINANCE");

    return res.json({ success: true, message: "Paiement de crédit enregistré avec succès !", credit });
  }

  if (req.params.id.startsWith('LAY-')) {
    const orderId = req.params.id.replace('LAY-', '');
    const orders = DB.getCustomerOrders();
    const order = orders.find(o => o.id === orderId);
    if (!order) return res.status(404).json({ success: false, message: "Plan d'épargne introuvable" });

    order.versements = order.versements || [];
    order.versements.push({
      numero_tranche: order.versements.length + 1,
      date: nowISO,
      montant: montantNum,
      mode: mode_reglement,
      motif: motif || "Versement mensualité plan épargne chantier",
      reference_piece: reference_piece || ""
    });

    const totalVerse = order.versements.reduce((acc, v) => acc + (Number(v.montant) || 0), 0);
    order.acompte_verse = totalVerse;
    order.reste_a_payer = Math.max(0, order.total_ttc - totalVerse);

    if (order.reste_a_payer === 0) {
      order.statut = "PRET_LIVRAISON";
      order.observations = (order.observations || '') + " [SOLDE A 100% - Marchandise prête pour enlèvement]";
    }

    DB.saveCustomerOrders(orders);

    const cashSessions = DB.getCashSessions();
    const activeSession = cashSessions.find(s => s.statut === 'OUVERTE');
    if (activeSession) {
      if (!activeSession.encaissements_par_mode[mode_reglement]) {
        activeSession.encaissements_par_mode[mode_reglement] = 0;
      }
      activeSession.encaissements_par_mode[mode_reglement] += montantNum;
      activeSession.total_encaissements += montantNum;
      DB.saveCashSessions(cashSessions);
    }

    DB.logAudit(authUser, "VERSEMENT_MENSUALITE_EPARGNE", `Versement mensualité ${montantNum.toLocaleString()} FCFA sur commande ${order.order_number} (${order.client.name}). Total versé : ${totalVerse.toLocaleString()} / ${order.total_ttc.toLocaleString()} FCFA`, "VENTE");

    return res.json({ success: true, message: "Mensualité enregistrée avec succès !", order });
  }

  res.status(404).json({ success: false, message: "Compte de crédit ou mensualité introuvable." });
});

// ==========================================
// INSPECTEUR UNIVERSEL DE DÉPENDANCES AVANT SUPPRESSION / ACTION CRITIQUE
// Analyse les éléments liés (paiements, commandes, crédits, stock, devis, parrainage)
// pour éviter les orphelins et informer clairement l'utilisateur avant confirmation.
// ==========================================
app.get('/api/dependencies/:entity/:id', (req, res) => {
  const entity = String(req.params.entity || '').trim().toLowerCase();
  const id = String(req.params.id || '').trim();
  const warnings = [];
  let can_delete = true;
  let block_reason = '';
  let recommend_archive = false;
  let label = id;

  if (entity === 'sale') {
    const sale = (DB.getSales() || []).find(s => s.id === id || s.invoice_number === id);
    if (!sale) return res.status(404).json({ success: false, message: "Vente introuvable." });
    label = `${sale.invoice_number || sale.id}${sale.client && sale.client.name ? ' — ' + sale.client.name : ''}`;

    const payments = Array.isArray(sale.paiements_client) ? sale.paiements_client : [];
    const totalPaid = Math.round(Number(sale.reglement && sale.reglement.montant_paye) || 0);
    if (payments.length > 0 || totalPaid > 0) {
      const cnt = Math.max(1, payments.length);
      warnings.push(`• ${cnt} paiement(s) client(s) encaissé(s) (${totalPaid.toLocaleString()} FCFA) seront retirés de l'historique.`);
    }
    const linkedOrders = getUnifiedSupplierOrders().filter(o => o.sale_id && o.sale_id === sale.id);
    if (linkedOrders.length > 0) {
      const sumAdv = linkedOrders.reduce((a, o) => a + Math.round(Number(o.montant_avance_verse || 0)), 0);
      warnings.push(`• ${linkedOrders.length} commande(s) fournisseur(s) liée(s) (${linkedOrders.map(o => o.order_number).join(', ')}${sumAdv > 0 ? ` — avances : ${sumAdv.toLocaleString()} FCFA` : ''}) seront supprimées proprement avec la vente (aucune commande orpheline).`);
    }
    const linkedCredits = (DB.getClientCredits() || []).filter(c => c.sale_id === sale.id);
    if (linkedCredits.length > 0) {
      warnings.push(`• ${linkedCredits.length} dossier(s) de suivi crédit lié(s) seront nettoyés automatiquement.`);
    }
    const stockItems = (sale.items || []).filter(it => it && !it.is_prestation && it.product_id && !it.supplier_order_id && Number(it.quantite_a_commander || 0) === 0);
    if (stockItems.length > 0) {
      warnings.push(`• Le stock de ${stockItems.length} article(s) sorti(s) du dépôt sera automatiquement réintégré.`);
    }
    if (sale.commercial && Number(sale.commercial.montant_commission_fcfa || 0) > 0) {
      warnings.push(`• Commission parrainage de ${Number(sale.commercial.montant_commission_fcfa).toLocaleString()} FCFA (${sale.commercial.commercial_name || ''}) sera annulée.`);
    }
    return res.json({ success: true, entity, id: sale.id, label, can_delete, block_reason, recommend_archive, warnings });
  }

  if (entity === 'client') {
    const client = (DB.getClients() || []).find(c => c.id === id);
    if (!client) return res.status(404).json({ success: false, message: "Client introuvable." });
    label = client.name;
    if (client.is_default || client.id === 'CLI-001') {
      return res.json({ success: true, entity, id, label, can_delete: false, block_reason: "Le client générique par défaut (Client Comptoir) ne peut pas être supprimé.", recommend_archive: false, warnings: [] });
    }
    const clientSales = (DB.getSales() || []).filter(s => (s.client_id === client.id) || (s.client && s.client.id === client.id));
    const unpaidSales = clientSales.filter(s => Math.max(0, Math.round((Number(s.total_ttc) || 0) - (Number(s.reglement && s.reglement.montant_paye) || 0))) > 0);
    const unpaidCredits = (DB.getClientCredits() || []).filter(cr => cr.client_id === client.id && Number(cr.solde_restant_du || cr.reste_a_payer || 0) > 0);
    if (unpaidSales.length > 0 || unpaidCredits.length > 0) {
      const totalDue = unpaidSales.reduce((a, s) => a + Math.max(0, Math.round((Number(s.total_ttc) || 0) - (Number(s.reglement && s.reglement.montant_paye) || 0))), 0);
      can_delete = false;
      block_reason = `Ce client a encore ${Math.max(unpaidSales.length, unpaidCredits.length)} vente(s)/crédit(s) impayé(s) (${totalDue.toLocaleString()} FCFA). Soldez ou annulez ces ventes avant de supprimer la fiche.`;
    }
    if (clientSales.length > 0) warnings.push(`• ${clientSales.length} vente(s) enregistrée(s) pour ce client (leur historique conservera le nom « ${client.name} »).`);
    const quotes = (DB.getQuotes() || []).filter(q => q.client && q.client.id === client.id);
    if (quotes.length > 0) warnings.push(`• ${quotes.length} devis lié(s) conserveront le nom du client.`);
    const refSales = client.code_promo ? (DB.getSales() || []).filter(s => s.commercial && s.commercial.commercial_code === client.code_promo) : [];
    if (refSales.length > 0) warnings.push(`• ${refSales.length} vente(s) référée(s) avec son code parrainage ${client.code_promo} (la fiche parrain sera détachée).`);
    return res.json({ success: true, entity, id, label, can_delete, block_reason, recommend_archive, warnings });
  }

  if (entity === 'supplier') {
    const sup = (DB.getSuppliers() || []).find(s => s.id === id);
    if (!sup) return res.status(404).json({ success: false, message: "Fournisseur introuvable." });
    label = sup.name;
    const allOrders = getUnifiedSupplierOrders().filter(o => o.supplier_id === sup.id);
    const openOrders = allOrders.filter(o => !o.cloture && o.statut !== 'RECU');
    if (openOrders.length > 0) {
      can_delete = false;
      block_reason = `Ce fournisseur possède ${openOrders.length} commande(s) en cours non réceptionnée(s) (${openOrders.map(o => o.order_number).join(', ')}). Réceptionnez ou supprimez ces commandes d'abord.`;
    }
    const linkedProds = (DB.getProducts() || []).filter(p => (Array.isArray(p.supplier_ids) && p.supplier_ids.includes(sup.id)) || p.fournisseur_id === sup.id);
    if (linkedProds.length > 0) warnings.push(`• ${linkedProds.length} article(s) du catalogue seront détachés de ce fournisseur.`);
    if (allOrders.length > 0) warnings.push(`• ${allOrders.length} bon(s) de commande historique(s) conserveront le nom du fournisseur.`);
    return res.json({ success: true, entity, id, label, can_delete, block_reason, recommend_archive, warnings });
  }

  if (entity === 'product') {
    const prod = (DB.getProducts() || []).find(p => p.id === id);
    if (!prod) return res.status(404).json({ success: false, message: "Article introuvable." });
    label = `${prod.name} (${prod.code || prod.id})`;
    const openOrders = getUnifiedSupplierOrders().filter(o => !o.cloture && o.statut !== 'RECU' && (o.articles || []).some(a => a.product_id === prod.id));
    if (openOrders.length > 0) {
      can_delete = false;
      recommend_archive = true;
      block_reason = `Cet article figure dans ${openOrders.length} commande(s) fournisseur(s) en cours. Archivez-le plutôt pour le masquer de la vente sans casser les commandes.`;
    }
    const usedInSales = (DB.getSales() || []).filter(s => (s.items || []).some(it => it.product_id === prod.id));
    if (usedInSales.length > 0) {
      recommend_archive = true;
      warnings.push(`• Présent dans ${usedInSales.length} vente(s) enregistrée(s) — il est fortement recommandé d'ARCHIVER cet article plutôt que de le supprimer.`);
    }
    if (Number(prod.stock_actuel || 0) > 0) {
      recommend_archive = true;
      warnings.push(`• Stock actuel non nul : ${prod.stock_actuel} ${prod.unite_stock || 'unité(s)'} seront retirés de l'inventaire.`);
    }
    return res.json({ success: true, entity, id, label, can_delete, block_reason, recommend_archive, warnings });
  }

  if (entity === 'supplier-order') {
    const order = (DB.getSupplierOrders() || []).find(o => o.id === id || o.order_number === id);
    if (!order) return res.status(404).json({ success: false, message: "Commande introuvable." });
    label = `${order.order_number || order.id} — ${order.supplier_name || ''}`;
    if (order.sale_id) {
      warnings.push(`• Liée à la vente ${order.invoice_number || order.sale_id} : les articles non livrés repasseront au statut « À commander ».`);
    }
    if (order.statut === 'RECU' && !order.sale_id) {
      warnings.push(`• Cette commande de stock a déjà été réceptionnée : les quantités seront déduites du stock avec une écriture d'annulation.`);
    }
    if (Number(order.montant_avance_verse || 0) > 0) {
      warnings.push(`• Une avance fournisseur de ${Number(order.montant_avance_verse).toLocaleString()} FCFA avait été enregistrée sur cette commande (sera retirée de Sorties).`);
    }
    if (Number(order.frais_transport || 0) > 0) {
      warnings.push(`• Frais de transport enregistrés : ${Number(order.frais_transport).toLocaleString()} FCFA.`);
    }
    return res.json({ success: true, entity, id: order.id, label, can_delete, block_reason, recommend_archive, warnings });
  }

  if (entity === 'user') {
    const u = (DB.getUsers() || []).find(x => x.id === id);
    if (!u) return res.status(404).json({ success: false, message: "Utilisateur introuvable." });
    label = `${u.name} (@${u.username})`;
    const recSales = (DB.getSales() || []).filter(s => s.vendeur_id === u.id || s.caissier_id === u.id);
    if (recSales.length > 0) warnings.push(`• ${recSales.length} vente(s) enregistrée(s) par cet utilisateur (son nom et son acronyme resteront conservés sur les factures).`);
    const partners = (DB.getCompany() && Array.isArray(DB.getCompany().partners)) ? DB.getCompany().partners : [];
    const linkedP = partners.find(p => p.user_id === u.id || p.id === u.partner_id);
    if (linkedP) warnings.push(`• Lié à l'actionnaire « ${linkedP.name} » : le lien sera détaché proprement (la fiche actionnaire reste intacte).`);
    const refSales = u.code_promo ? (DB.getSales() || []).filter(s => s.commercial && s.commercial.commercial_code === u.code_promo) : [];
    if (refSales.length > 0) warnings.push(`• ${refSales.length} vente(s) référée(s) via son code promo ${u.code_promo}.`);
    warnings.push(`• Conseil : vous pouvez aussi simplement DÉSACTIVER le compte pour couper l'accès tout en conservant le profil.`);
    return res.json({ success: true, entity, id, label, can_delete, block_reason, recommend_archive, warnings });
  }

  if (entity === 'commercial') {
    const comm = (DB.getCommerciaux() || []).find(c => c.id === id);
    if (!comm) return res.status(404).json({ success: false, message: "Commercial introuvable." });
    label = `${comm.name} (${comm.code_promo || ''})`;
    const refSales = (DB.getSales() || []).filter(s => s.commercial && (s.commercial.commercial_id === comm.id || s.commercial.commercial_code === comm.code_promo));
    if (refSales.length > 0) warnings.push(`• ${refSales.length} vente(s) référée(s) : elles restent intactes dans l'historique, le code promo sera simplement désactivé pour les futures ventes.`);
    return res.json({ success: true, entity, id, label, can_delete, block_reason, recommend_archive, warnings });
  }

  res.status(400).json({ success: false, message: "Type d'entité non pris en charge." });
});

// ==========================================
// 15. LISTE UNIFIÉE DES CRÉANCES CLIENTS
// ==========================================
app.get('/api/creances', (req, res) => {
  const authUser = getAuthUser(req);
  if (!userHasPermission(authUser, 'credits.collect') && !userHasPermission(authUser, 'caisse.manage') && !userHasPermission(authUser, 'pos.sell') && !userHasPermission(authUser, 'dashboard.view') && !userHasPermission(authUser, 'accounting.view')) {
    return res.status(403).json({ success: false, message: "Accès non autorisé à la liste des créances." });
  }

  const sales = DB.getSales() || [];
  const clientCredits = DB.getClientCredits ? (DB.getClientCredits() || []) : [];
  const customerOrders = DB.getCustomerOrders ? (DB.getCustomerOrders() || []) : [];
  const clients = DB.getClients ? (DB.getClients() || []) : [];

  const clientPhoneMap = new Map();
  clients.forEach(c => {
    if (c && c.id) clientPhoneMap.set(c.id, c.phone || '');
  });

  const items = [];
  const unpaidSaleIds = new Set();

  // 1. Ventes ayant un reste à payer client > 0
  sales.forEach(s => {
    const totalV = Number(s.total_ttc) || 0;
    const reg = s.reglement || {};
    const paidV = reg.montant_paye !== undefined ? Number(reg.montant_paye) : totalV;
    const dueV = reg.montant_credit !== undefined ? Number(reg.montant_credit) : Math.max(0, totalV - paidV);
    if (dueV <= 0) return;

    unpaidSaleIds.add(s.id);
    const cliId = s.client ? (s.client.id || '') : '';
    const cliName = s.client ? (s.client.name || 'Client Comptoir') : 'Client Comptoir';
    const cliPhone = (s.client && s.client.phone) || clientPhoneMap.get(cliId) || '';
    const linkedCredit = clientCredits.find(c => c && (c.sale_id === s.id || c.invoice_number === s.invoice_number));

    items.push({
      kind: 'sale',
      id: s.id,
      sale_id: s.id,
      credit_id: linkedCredit ? linkedCredit.id : '',
      ref: s.invoice_number || s.id,
      date: s.date,
      client_id: cliId,
      client_name: cliName,
      client_phone: cliPhone,
      vendeur_name: s.vendeur_name || '',
      total_ttc: Math.round(totalV),
      montant_paye: Math.round(paidV),
      reste_a_payer: Math.round(dueV),
      echeance: (linkedCredit && linkedCredit.date_echeance) || reg.date_echeance || '',
      nb_paiements: Array.isArray(s.paiements_client) ? s.paiements_client.length : (paidV > 0 ? 1 : 0)
    });
  });

  // 2. Crédits clients hérités non rattachés à une vente impayée déjà listée
  clientCredits.forEach(c => {
    if (!c || c.statut === 'SOLDE') return;
    const due = Math.round(Number(c.solde_restant_du) || 0);
    if (due <= 0) return;
    if (c.sale_id && unpaidSaleIds.has(c.sale_id)) return;
    items.push({
      kind: 'credit',
      id: c.id,
      sale_id: c.sale_id || '',
      credit_id: c.id,
      ref: c.invoice_number || c.id,
      date: c.date_creation || c.date || '',
      client_id: c.client_id || '',
      client_name: c.client_name || 'Client',
      client_phone: c.client_phone || clientPhoneMap.get(c.client_id) || '',
      vendeur_name: '',
      total_ttc: Math.round(Number(c.montant_total_vente) || due),
      montant_paye: Math.round(Number(c.montant_deja_paye) || 0),
      reste_a_payer: due,
      echeance: c.date_echeance || '',
      nb_paiements: Array.isArray(c.paiements) ? c.paiements.length : 0
    });
  });

  // 3. Commandes mensualités / layaways en cours avec solde restant > 0
  customerOrders.forEach(ord => {
    if (!ord || ord.statut === 'LIVRE_ET_SOLDE' || ord.statut === 'ANNULEE') return;
    const due = Math.round(Number(ord.solde_restant) || 0);
    if (due <= 0) return;
    const cliId = ord.client ? (ord.client.id || '') : '';
    const cliName = ord.client ? (ord.client.name || 'Client') : 'Client';
    const cliPhone = (ord.client && ord.client.phone) || clientPhoneMap.get(cliId) || '';
    items.push({
      kind: 'mensualite',
      id: ord.id,
      sale_id: '',
      credit_id: '',
      ref: ord.order_number || ord.id,
      date: ord.date_commande || '',
      client_id: cliId,
      client_name: cliName,
      client_phone: cliPhone,
      vendeur_name: ord.vendeur_name || '',
      total_ttc: Math.round(Number(ord.total_ttc) || due),
      montant_paye: Math.round(Number(ord.cumul_versements !== undefined ? ord.cumul_versements : ord.acompte_verse) || 0),
      reste_a_payer: due,
      echeance: ord.date_livraison_prevue || '',
      nb_paiements: Array.isArray(ord.versements) ? ord.versements.length : 0
    });
  });

  items.sort((a, b) => (b.reste_a_payer - a.reste_a_payer) || String(b.date || '').localeCompare(String(a.date || '')));

  const clientSet = new Set(items.map(it => it.client_id || it.client_name).filter(Boolean));
  const summary = {
    total_creances_fcfa: items.reduce((s, it) => s + it.reste_a_payer, 0),
    total_facture_fcfa: items.reduce((s, it) => s + it.total_ttc, 0),
    total_encaisse_fcfa: items.reduce((s, it) => s + it.montant_paye, 0),
    dossiers_count: items.length,
    clients_count: clientSet.size
  };

  res.json({ success: true, summary, items });
});

// ==========================================
// 16. MODULE SALAIRES, AVANCES & CONFIRMATION ANTI-FRAUDE
// ==========================================
const SALARY_MONTH_NAMES_FR = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'
];

function mapSalaryModeToAccount(mode) {
  const m = String(mode || '').toLowerCase().trim();
  if (m === 'momo') return { compte: 'momo', label: 'MTN Mobile Money' };
  if (m === 'orange_money') return { compte: 'orange_money', label: 'Orange Money' };
  if (m === 'virement') return { compte: 'banque_afriland', label: 'Virement Bancaire' };
  if (m === 'especes') return { compte: 'caisse_especes', label: 'Espèces' };
  return { compte: 'caisse_especes', label: 'Non précisé' };
}

function createOrUpdateSalaryAccountingEntry(salaryRec, authUser) {
  const netAmt = Math.round(Number(salaryRec.net_paye_fcfa) || 0);
  const entries = DB.getAccountingEntries ? (DB.getAccountingEntries() || []) : [];
  const company = DB.getCompany() || {};
  const eurRate = Number(company.eur_rate) || 655.957;

  const existingIdx = salaryRec.accounting_entry_id
    ? entries.findIndex(e => e.id === salaryRec.accounting_entry_id)
    : entries.findIndex(e => e.salary_id === salaryRec.id);

  if (netAmt <= 0) {
    if (existingIdx !== -1) {
      entries.splice(existingIdx, 1);
      DB.saveAccountingEntries(entries);
    }
    salaryRec.accounting_entry_id = null;
    return null;
  }

  const mIdx = Math.max(0, Math.min(11, (Number(salaryRec.month) || 1) - 1));
  const periodTxt = `${SALARY_MONTH_NAMES_FR[mIdx]} ${salaryRec.year}`;
  const isAdv = salaryRec.type === 'AVANCE';
  const libelle = isAdv
    ? `Avance sur salaire (${periodTxt}) — ${salaryRec.user_name}`
    : `Salaire ${periodTxt} — ${salaryRec.user_name}`;

  const accInfo = mapSalaryModeToAccount(salaryRec.mode_paiement);
  const notesParts = [];
  if (!isAdv) {
    notesParts.push(`Fixe: ${Number(salaryRec.salaire_fixe_fcfa || 0).toLocaleString()} F`);
    if (Number(salaryRec.prime_variable_fcfa || 0) > 0) notesParts.push(`Prime: +${Number(salaryRec.prime_variable_fcfa).toLocaleString()} F`);
    notesParts.push(`Total Brut: ${Number(salaryRec.total_salaire_brut_fcfa || 0).toLocaleString()} F`);
    if (Number(salaryRec.retenue_avance_fcfa || 0) > 0) notesParts.push(`Retenue/Avance: -${Number(salaryRec.retenue_avance_fcfa).toLocaleString()} F`);
  }
  if (salaryRec.notes) notesParts.push(salaryRec.notes);

  if (existingIdx !== -1) {
    entries[existingIdx] = {
      ...entries[existingIdx],
      date: salaryRec.date_paiement || entries[existingIdx].date,
      libelle,
      montant: netAmt,
      montant_eur: Math.round((netAmt / eurRate) * 100) / 100,
      compte: accInfo.compte,
      compte_label: accInfo.label,
      tiers: salaryRec.user_name,
      receipt_photo_url: salaryRec.preuve_photo_url || '',
      notes: notesParts.join(' • ')
    };
    DB.saveAccountingEntries(entries);
    salaryRec.accounting_entry_id = entries[existingIdx].id;
    return entries[existingIdx];
  }

  const year = new Date().getFullYear();
  const numEcriture = `ECR-${year}-${String(entries.length + 1).padStart(4, '0')}`;
  const newEntry = {
    id: `ACC-SAL-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    numero_ecriture: numEcriture,
    date: salaryRec.date_paiement || new Date().toISOString(),
    type: 'SORTIE',
    libelle,
    montant: netAmt,
    montant_eur: Math.round((netAmt / eurRate) * 100) / 100,
    compte: accInfo.compte,
    compte_label: accInfo.label,
    categorie: 'SALAIRES_AVANCES',
    categorie_label: 'Salaires & Avances',
    tiers: salaryRec.user_name,
    reference_piece: salaryRec.id,
    receipt_photo_url: salaryRec.preuve_photo_url || '',
    enregistre_par: authUser ? authUser.name : 'Direction',
    statut: 'VALIDE',
    financement_mode: 'TRESORERIE_SOCIETE',
    partner_id: null,
    salary_id: salaryRec.id,
    notes: notesParts.join(' • ')
  };
  entries.push(newEntry);
  DB.saveAccountingEntries(entries);
  salaryRec.accounting_entry_id = newEntry.id;
  return newEntry;
}

// Modifier le salaire fixe d'un employé (Directeur+ SAUF son propre salaire fixe -> réservé Partenaires / Super Admin)
app.put('/api/users/:id/salary-config', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isDirectorOrHigher(authUser)) {
    return res.status(403).json({
      success: false,
      message: "Configuration du salaire fixe réservée au Directeur, Partenaires ou Administrateur."
    });
  }

  const users = DB.getUsers() || [];
  const idx = users.findIndex(u => u.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: "Employé introuvable." });
  }

  const target = users[idx];
  const isEditingSelf = authUser && authUser.id === target.id;
  if (isEditingSelf && !isPartnerOrHigher(authUser)) {
    return res.status(403).json({
      success: false,
      message: "Un Directeur ne peut pas modifier son propre salaire fixe. Action réservée aux Partenaires / Super Admin."
    });
  }

  const rawFixe = req.body && req.body.salaire_fixe_fcfa !== undefined ? Number(req.body.salaire_fixe_fcfa) : NaN;
  if (!Number.isFinite(rawFixe) || rawFixe < 0) {
    return res.status(400).json({ success: false, message: "Veuillez saisir un montant de salaire fixe valide (≥ 0 FCFA)." });
  }

  const oldFixe = Math.round(Number(target.salaire_fixe_fcfa) || 0);
  const newFixe = Math.round(rawFixe);
  users[idx].salaire_fixe_fcfa = newFixe;
  if (req.body && req.body.poste_intitule !== undefined) {
    users[idx].poste_intitule = String(req.body.poste_intitule || '').trim();
  }
  users[idx].salary_updated_at = new Date().toISOString();
  users[idx].salary_updated_by = authUser ? authUser.name : 'Direction';
  DB.saveUsers(users);

  DB.logAudit(
    authUser,
    'CONFIG_SALAIRE_FIXE',
    `Salaire fixe de ${target.name} modifié : ${oldFixe.toLocaleString()} FCFA → ${newFixe.toLocaleString()} FCFA${users[idx].poste_intitule ? ` (Poste: ${users[idx].poste_intitule})` : ''}.`,
    'FINANCE'
  );

  res.json({
    success: true,
    user: sanitizeUser(users[idx], false),
    message: `Salaire fixe de ${target.name} mis à jour : ${newFixe.toLocaleString()} FCFA/mois.`
  });
});

// Lister les salaires & avances (Directeur+ voit toute l'équipe ; Employé voit uniquement ses propres salaires)
app.get('/api/salaries', (req, res) => {
  const realUser = getRealAuthUser(req);
  const activeUser = getAuthUser(req);
  if (!activeUser) {
    return res.status(401).json({ success: false, message: "Authentification requise." });
  }

  const allUsers = DB.getUsers() || [];
  const allSalaries = DB.getSalaries ? (DB.getSalaries() || []) : [];
  const isMgr = isDirectorOrHigher(activeUser);
  const isPartner = isPartnerOrHigher(activeUser);

  const now = new Date();
  const yearParam = Number(req.query && req.query.year) || now.getFullYear();
  const monthParam = req.query && req.query.month ? Number(req.query.month) : 0;
  const pendingOnly = String((req.query && req.query.pending_only) || '') === '1';

  // Pending confirmations belonging strictly to the real logged-in user (no impersonation, only PAYE records)
  const isImpersonatingNow = Boolean(realUser && activeUser && realUser.id !== activeUser.id);
  const pendingForMe = !isImpersonatingNow && realUser
    ? allSalaries
        .filter(s => s && s.user_id === realUser.id && s.statut_paiement !== 'BROUILLON' && (s.statut_confirmation === 'EN_ATTENTE_CONFIRMATION' || s.statut_confirmation === 'CONTESTE'))
        .sort((a, b) => String(b.date_paiement || b.created_at || '').localeCompare(String(a.date_paiement || a.created_at || '')))
    : [];

  if (pendingOnly) {
    const disputedCount = isMgr ? allSalaries.filter(s => s && s.statut_confirmation === 'CONTESTE').length : 0;
    return res.json({
      success: true,
      pending_for_me: pendingForMe,
      disputed_count: disputedCount
    });
  }

  // Personnel éligible à la paie (exclure les commerciaux externes purs sans rôle interne)
  const eligibleStaff = allUsers
    .filter(u => {
      if (!u) return false;
      if (!isMgr) return u.id === activeUser.id;
      const roles = getUserRoles(u);
      if (roles.length === 1 && roles[0] === 'commercial') return false;
      return u.active !== false || allSalaries.some(s => s.user_id === u.id);
    })
    .map(u => ({
      id: u.id,
      name: u.name,
      username: u.username,
      role: u.role,
      roles: getUserRoles(u),
      roleLabel: u.roleLabel || buildRoleLabel(getUserRoles(u)),
      poste_intitule: u.poste_intitule || '',
      phone: u.phone || '',
      active: u.active !== false,
      salaire_fixe_fcfa: Math.round(Number(u.salaire_fixe_fcfa) || 0),
      can_edit_fixed: isPartner || (isMgr && u.id !== activeUser.id)
    }));

  const visibleSalaries = allSalaries
    .filter(s => {
      if (!s) return false;
      if (!isMgr && (s.user_id !== activeUser.id || s.statut_paiement === 'BROUILLON')) return false;
      if (yearParam && Number(s.year) !== yearParam) return false;
      if (monthParam && Number(s.month) !== monthParam) return false;
      return true;
    })
    .sort((a, b) => String(b.date_paiement || b.created_at || '').localeCompare(String(a.date_paiement || a.created_at || '')));

  const allDisputed = isMgr
    ? allSalaries.filter(s => s && s.statut_confirmation === 'CONTESTE')
    : [];

  // Années disponibles pour le sélecteur
  const yearsSet = new Set([now.getFullYear(), now.getFullYear() - 1, now.getFullYear() + 1]);
  allSalaries.forEach(s => { if (s && Number(s.year)) yearsSet.add(Number(s.year)); });
  const availableYears = Array.from(yearsSet).sort((a, b) => b - a);

  res.json({
    success: true,
    year: yearParam,
    month: monthParam,
    is_manager: isMgr,
    is_partner: isPartner,
    is_impersonating: isImpersonatingNow,
    available_years: availableYears,
    staff: eligibleStaff,
    salaries: visibleSalaries,
    pending_for_me: pendingForMe,
    disputed_count: allDisputed.length,
    disputed_records: isPartner ? allDisputed : []
  });
});

// Enregistrer un paiement de salaire mensuel OU une avance sur salaire (Directeur+)
app.post('/api/salaries/pay', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isDirectorOrHigher(authUser)) {
    return res.status(403).json({
      success: false,
      message: "Le paiement des salaires et avances est réservé au Directeur, Partenaires ou Administrateur."
    });
  }

  const body = req.body || {};
  const userId = String(body.user_id || '').trim();
  const year = Number(body.year) || new Date().getFullYear();
  const month = Number(body.month) || (new Date().getMonth() + 1);
  const payType = String(body.type || 'SALAIRE').toUpperCase() === 'AVANCE' ? 'AVANCE' : 'SALAIRE';

  if (!userId || month < 1 || month > 12 || year < 2020 || year > 2100) {
    return res.status(400).json({ success: false, message: "Employé et période (mois / année) valides requis." });
  }

  const users = DB.getUsers() || [];
  const targetUser = users.find(u => u.id === userId);
  if (!targetUser) {
    return res.status(404).json({ success: false, message: "Employé introuvable." });
  }

  let cleanPhoto = '';
  if (body.preuve_photo_url && typeof body.preuve_photo_url === 'string') {
    const trimmed = body.preuve_photo_url.trim();
    if (trimmed.startsWith('data:image/') && trimmed.length <= 600000) {
      cleanPhoto = trimmed;
    } else if (trimmed.length > 600000) {
      return res.status(400).json({ success: false, message: "La photo du justificatif est trop lourde." });
    }
  }

  const salaries = DB.getSalaries ? (DB.getSalaries() || []) : [];
  const asDraft = payType === 'SALAIRE' && Boolean(body.as_draft);

  let salaireFixe = 0;
  let primeVariable = 0;
  let totalSalaireBrut = 0;
  let retenueAvance = 0;
  let netPaye = 0;
  let existingDraftIdx = -1;

  if (payType === 'AVANCE') {
    const advAmt = Math.round(Number(body.montant_avance !== undefined ? body.montant_avance : body.net_paye_fcfa) || 0);
    if (advAmt <= 0) {
      return res.status(400).json({ success: false, message: "Le montant de l'avance doit être supérieur à 0 FCFA." });
    }
    totalSalaireBrut = advAmt;
    netPaye = advAmt;
  } else {
    // Vérifier s'il existe déjà un salaire mensuel (brouillon ou déjà payé) pour cet employé ce mois-ci
    const existingMainIdx = salaries.findIndex(s => s && s.user_id === userId && Number(s.year) === year && Number(s.month) === month && s.type === 'SALAIRE');
    if (existingMainIdx !== -1) {
      const ex = salaries[existingMainIdx];
      if (ex.statut_paiement === 'BROUILLON') {
        existingDraftIdx = existingMainIdx;
      } else if (!body.allow_additional) {
        return res.status(400).json({
          success: false,
          message: `Un salaire mensuel a déjà été payé pour ${targetUser.name} en ${SALARY_MONTH_NAMES_FR[month - 1]} ${year}.`
        });
      }
    }
    const canEditTargetFixe = isPartnerOrHigher(authUser) || (targetUser.id !== authUser.id);
    const storedFixe = Math.max(0, Math.round(Number(targetUser.salaire_fixe_fcfa) || 0));
    salaireFixe = canEditTargetFixe
      ? Math.max(0, Math.round(Number(body.salaire_fixe_fcfa !== undefined ? body.salaire_fixe_fcfa : storedFixe) || 0))
      : storedFixe;
    primeVariable = Math.max(0, Math.round(Number(body.prime_variable_fcfa || 0) || 0));
    totalSalaireBrut = salaireFixe + primeVariable;
    retenueAvance = Math.max(0, Math.round(Number(body.retenue_avance_fcfa || 0) || 0));
    if (totalSalaireBrut <= 0 && !asDraft) {
      return res.status(400).json({ success: false, message: "Le Total Salaire (Fixe + Prime) doit être supérieur à 0 FCFA." });
    }
    if (retenueAvance > totalSalaireBrut) {
      return res.status(400).json({ success: false, message: "La retenue / avance ne peut pas dépasser le Total Salaire." });
    }
    netPaye = Math.max(0, totalSalaireBrut - retenueAvance);

    // Si le salaire fixe n'était pas encore configuré sur la fiche employé, l'enregistrer pour les mois suivants
    if (canEditTargetFixe && storedFixe === 0 && salaireFixe > 0) {
      const uIdx = users.findIndex(u => u.id === targetUser.id);
      if (uIdx !== -1) {
        users[uIdx].salaire_fixe_fcfa = salaireFixe;
        users[uIdx].salary_updated_at = new Date().toISOString();
        users[uIdx].salary_updated_by = authUser ? authUser.name : 'Direction';
        DB.saveUsers(users);
      }
    }
  }

  const payDateIso = asDraft
    ? null
    : (body.date_paiement
        ? new Date(String(body.date_paiement).length === 10 ? `${body.date_paiement}T12:00:00.000Z` : body.date_paiement).toISOString()
        : new Date().toISOString());

  let savedRec;
  if (existingDraftIdx !== -1) {
    // Mettre à jour le brouillon existant (ou le passer en PAYE)
    const prev = salaries[existingDraftIdx];
    savedRec = {
      ...prev,
      salaire_fixe_fcfa: salaireFixe,
      prime_variable_fcfa: primeVariable,
      motif_prime: body.motif_prime !== undefined ? String(body.motif_prime || '').trim() : (prev.motif_prime || ''),
      total_salaire_brut_fcfa: totalSalaireBrut,
      retenue_avance_fcfa: retenueAvance,
      motif_retenue: body.motif_retenue !== undefined ? String(body.motif_retenue || '').trim() : (prev.motif_retenue || ''),
      net_paye_fcfa: netPaye,
      mode_paiement: body.mode_paiement !== undefined ? String(body.mode_paiement || '').trim() : (prev.mode_paiement || ''),
      date_paiement: payDateIso,
      preuve_photo_url: cleanPhoto || prev.preuve_photo_url || '',
      notes: body.notes !== undefined ? String(body.notes || '').trim() : (prev.notes || ''),
      paye_par_id: authUser ? authUser.id : 'system',
      paye_par_name: authUser ? authUser.name : 'Direction',
      statut_paiement: asDraft ? 'BROUILLON' : 'PAYE',
      statut_confirmation: asDraft ? 'NON_PAYE' : 'EN_ATTENTE_CONFIRMATION',
      updated_at: new Date().toISOString()
    };
    if (!asDraft) {
      createOrUpdateSalaryAccountingEntry(savedRec, authUser);
    }
    salaries[existingDraftIdx] = savedRec;
  } else {
    savedRec = {
      id: `SAL-${year}${String(month).padStart(2, '0')}-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      type: payType,
      user_id: targetUser.id,
      user_name: targetUser.name,
      user_role: targetUser.role,
      poste_intitule: targetUser.poste_intitule || targetUser.roleLabel || '',
      year,
      month,
      salaire_fixe_fcfa: salaireFixe,
      prime_variable_fcfa: primeVariable,
      motif_prime: String(body.motif_prime || '').trim(),
      total_salaire_brut_fcfa: totalSalaireBrut,
      retenue_avance_fcfa: retenueAvance,
      motif_retenue: String(body.motif_retenue || '').trim(),
      net_paye_fcfa: netPaye,
      mode_paiement: String(body.mode_paiement || '').trim(),
      date_paiement: payDateIso,
      preuve_photo_url: cleanPhoto,
      notes: String(body.notes || '').trim(),
      paye_par_id: authUser ? authUser.id : 'system',
      paye_par_name: authUser ? authUser.name : 'Direction',
      statut_paiement: asDraft ? 'BROUILLON' : 'PAYE',
      statut_confirmation: asDraft ? 'NON_PAYE' : 'EN_ATTENTE_CONFIRMATION',
      confirmed_at: null,
      confirmed_by: null,
      disputed_at: null,
      montant_recu_reel: null,
      ecart_fcfa: null,
      commentaire_ecart: '',
      accounting_entry_id: null,
      created_at: new Date().toISOString()
    };

    // Déclencher automatiquement une SORTIE en Comptabilité UNIQUEMENT lors du paiement effectif (pas en brouillon)
    if (!asDraft) {
      createOrUpdateSalaryAccountingEntry(savedRec, authUser);
    }
    salaries.unshift(savedRec);
  }

  DB.saveSalaries(salaries);

  const periodTxt = `${SALARY_MONTH_NAMES_FR[month - 1]} ${year}`;
  const auditMsg = asDraft
    ? `Préparation salaire ${periodTxt} pour ${targetUser.name} (non encore payé) : Fixe ${salaireFixe.toLocaleString()} F + Prime ${primeVariable.toLocaleString()} F = Total ${totalSalaireBrut.toLocaleString()} F − Retenue ${retenueAvance.toLocaleString()} F = Net prévu ${netPaye.toLocaleString()} FCFA.`
    : (payType === 'AVANCE'
        ? `Avance sur salaire (${periodTxt}) versée à ${targetUser.name} : ${netPaye.toLocaleString()} FCFA${savedRec.notes ? ` (${savedRec.notes})` : ''}. En attente de confirmation par l'employé.`
        : `Salaire ${periodTxt} PAYÉ à ${targetUser.name} : Fixe ${salaireFixe.toLocaleString()} F + Prime ${primeVariable.toLocaleString()} F = Total ${totalSalaireBrut.toLocaleString()} F − Retenue/Avance ${retenueAvance.toLocaleString()} F = Net remis ${netPaye.toLocaleString()} FCFA. Sortie comptable créée automatiquement.`);

  DB.logAudit(authUser, asDraft ? 'PREPARATION_SALAIRE' : (payType === 'AVANCE' ? 'PAIEMENT_AVANCE_SALAIRE' : 'PAIEMENT_SALAIRE'), auditMsg, 'FINANCE');

  res.json({
    success: true,
    salary: savedRec,
    message: asDraft
      ? `Ligne salaire de ${targetUser.name} sauvegardée (${netPaye.toLocaleString()} FCFA net prévu). Aucune sortie créée tant que vous ne cliquez pas sur Payer.`
      : (payType === 'AVANCE'
          ? `Avance de ${netPaye.toLocaleString()} FCFA payée à ${targetUser.name} (Sortie enregistrée).`
          : `Salaire de ${targetUser.name} (${netPaye.toLocaleString()} FCFA net remis) payé et ajouté aux Sorties.`)
  });
});

// Confirmation de réception du salaire par l'employé concerné UNIQUEMENT (annule aussi un signalement d'écart en cas d'erreur de clic)
app.post('/api/salaries/:id/confirm', (req, res) => {
  const realUser = getRealAuthUser(req);
  const activeUser = getAuthUser(req);
  if (!realUser || !activeUser || realUser.id !== activeUser.id) {
    return res.status(403).json({
      success: false,
      message: "Confirmation impossible en mode aperçu / bascule de profil. L'employé doit confirmer depuis sa propre session."
    });
  }

  const salaries = DB.getSalaries ? (DB.getSalaries() || []) : [];
  const idx = salaries.findIndex(s => s && s.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: "Fiche de salaire introuvable." });
  }

  const rec = salaries[idx];
  if (rec.user_id !== realUser.id) {
    return res.status(403).json({
      success: false,
      message: "Seul l'employé bénéficiaire peut confirmer la réception de son propre salaire."
    });
  }

  const wasDisputed = rec.statut_confirmation === 'CONTESTE';
  const nowIso = new Date().toISOString();
  rec.statut_confirmation = 'CONFIRME';
  rec.confirmed_at = nowIso;
  rec.confirmed_by = realUser.name;
  if (wasDisputed) {
    rec.previous_dispute_cancelled_at = nowIso;
    rec.montant_recu_reel = null;
    rec.ecart_fcfa = null;
    rec.commentaire_ecart = '';
  }

  salaries[idx] = rec;
  DB.saveSalaries(salaries);

  const periodTxt = `${SALARY_MONTH_NAMES_FR[Math.max(0, (Number(rec.month) || 1) - 1)]} ${rec.year}`;
  DB.logAudit(
    realUser,
    wasDisputed ? 'ANNULATION_ECART_ET_CONFIRMATION_SALAIRE' : 'CONFIRMATION_SALAIRE',
    `${realUser.name} a ${wasDisputed ? 'annulé son signalement d\'écart et ' : ''}confirmé avoir bien reçu ${Number(rec.net_paye_fcfa || 0).toLocaleString()} FCFA (${rec.type === 'AVANCE' ? 'Avance' : 'Salaire'} ${periodTxt}).`,
    'FINANCE'
  );

  res.json({
    success: true,
    salary: rec,
    message: wasDisputed
      ? "Signalement annulé : vous avez confirmé la réception de votre paiement."
      : `Réception de ${Number(rec.net_paye_fcfa || 0).toLocaleString()} FCFA confirmée avec succès.`
  });
});

// Signalement d'écart par l'employé concerné UNIQUEMENT (Alerte rouge Partenaires / Super Admin + Audit inviolable)
app.post('/api/salaries/:id/dispute', (req, res) => {
  const realUser = getRealAuthUser(req);
  const activeUser = getAuthUser(req);
  if (!realUser || !activeUser || realUser.id !== activeUser.id) {
    return res.status(403).json({
      success: false,
      message: "Signalement impossible en mode aperçu. L'employé doit agir depuis sa propre session."
    });
  }

  const salaries = DB.getSalaries ? (DB.getSalaries() || []) : [];
  const idx = salaries.findIndex(s => s && s.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: "Fiche de salaire introuvable." });
  }

  const rec = salaries[idx];
  if (rec.user_id !== realUser.id) {
    return res.status(403).json({
      success: false,
      message: "Seul l'employé bénéficiaire peut signaler un écart sur son propre salaire."
    });
  }

  const montantRecu = req.body && req.body.montant_recu_reel !== undefined ? Number(req.body.montant_recu_reel) : NaN;
  const commentaire = String((req.body && req.body.commentaire_ecart) || '').trim();

  if (!Number.isFinite(montantRecu) || montantRecu < 0) {
    return res.status(400).json({ success: false, message: "Veuillez indiquer le montant réellement reçu en FCFA." });
  }
  if (!commentaire) {
    return res.status(400).json({ success: false, message: "Veuillez indiquer une courte explication de l'écart constaté." });
  }

  const declaredNet = Math.round(Number(rec.net_paye_fcfa) || 0);
  const actualNet = Math.round(montantRecu);
  const ecart = declaredNet - actualNet;

  rec.statut_confirmation = 'CONTESTE';
  rec.montant_recu_reel = actualNet;
  rec.ecart_fcfa = ecart;
  rec.commentaire_ecart = commentaire;
  rec.disputed_at = new Date().toISOString();

  salaries[idx] = rec;
  DB.saveSalaries(salaries);

  const periodTxt = `${SALARY_MONTH_NAMES_FR[Math.max(0, (Number(rec.month) || 1) - 1)]} ${rec.year}`;
  DB.logAudit(
    realUser,
    'ALERTE_ECART_SALAIRE',
    `⚠️ ÉCART SIGNALÉ par ${realUser.name} sur ${rec.type === 'AVANCE' ? 'Avance' : 'Salaire'} ${periodTxt} (payé par ${rec.paye_par_name}) : Déclaré ${declaredNet.toLocaleString()} FCFA vs Reçu réel ${actualNet.toLocaleString()} FCFA (Écart: ${ecart.toLocaleString()} FCFA). Explication : "${commentaire}"`,
    'SECURITY'
  );

  res.json({
    success: true,
    salary: rec,
    message: "Écart signalé avec succès. Les Partenaires / Administrateurs ont été alertés dans le Journal d'Audit."
  });
});

// Modifier un salaire déjà enregistré (Directeur tant que non confirmé, Partenaire/Super Admin toujours)
app.put('/api/salaries/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isDirectorOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Action réservée à la Direction." });
  }

  const salaries = DB.getSalaries ? (DB.getSalaries() || []) : [];
  const idx = salaries.findIndex(s => s && s.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: "Fiche de salaire introuvable." });
  }

  const rec = salaries[idx];
  if (rec.statut_confirmation === 'CONFIRME' && !isPartnerOrHigher(authUser)) {
    return res.status(403).json({
      success: false,
      message: "Ce salaire a déjà été confirmé par l'employé et est verrouillé. Seul un Partenaire ou Super Admin peut le modifier."
    });
  }

  const body = req.body || {};
  const canEditTargetFixe = isPartnerOrHigher(authUser) || (rec.user_id !== authUser.id);
  const oldNet = Math.round(Number(rec.net_paye_fcfa) || 0);

  if (rec.type === 'AVANCE') {
    const nextAdv = Math.max(0, Math.round(Number(body.montant_avance !== undefined ? body.montant_avance : rec.net_paye_fcfa) || 0));
    if (nextAdv <= 0) {
      return res.status(400).json({ success: false, message: "Le montant de l'avance doit être supérieur à 0 FCFA." });
    }
    rec.total_salaire_brut_fcfa = nextAdv;
    rec.net_paye_fcfa = nextAdv;
  } else {
    const nextFixe = (canEditTargetFixe && body.salaire_fixe_fcfa !== undefined)
      ? Math.max(0, Math.round(Number(body.salaire_fixe_fcfa) || 0))
      : Math.max(0, Math.round(Number(rec.salaire_fixe_fcfa) || 0));
    const nextPrime = body.prime_variable_fcfa !== undefined
      ? Math.max(0, Math.round(Number(body.prime_variable_fcfa) || 0))
      : Math.max(0, Math.round(Number(rec.prime_variable_fcfa) || 0));
    const nextBrut = nextFixe + nextPrime;
    const nextRetenue = body.retenue_avance_fcfa !== undefined
      ? Math.max(0, Math.round(Number(body.retenue_avance_fcfa) || 0))
      : Math.max(0, Math.round(Number(rec.retenue_avance_fcfa) || 0));

    if (nextBrut <= 0) {
      return res.status(400).json({ success: false, message: "Le Total Salaire (Fixe + Prime) doit être supérieur à 0 FCFA." });
    }
    if (nextRetenue > nextBrut) {
      return res.status(400).json({ success: false, message: "La retenue / avance ne peut pas dépasser le Total Salaire." });
    }

    rec.salaire_fixe_fcfa = nextFixe;
    rec.prime_variable_fcfa = nextPrime;
    rec.total_salaire_brut_fcfa = nextBrut;
    rec.retenue_avance_fcfa = nextRetenue;
    rec.net_paye_fcfa = Math.max(0, nextBrut - nextRetenue);
    if (body.motif_prime !== undefined) rec.motif_prime = String(body.motif_prime || '').trim();
    if (body.motif_retenue !== undefined) rec.motif_retenue = String(body.motif_retenue || '').trim();
  }

  if (body.notes !== undefined) rec.notes = String(body.notes || '').trim();
  if (body.mode_paiement !== undefined) rec.mode_paiement = String(body.mode_paiement || '').trim();

  const isDraftRec = rec.statut_paiement === 'BROUILLON';
  // Si le salaire est déjà payé et que le montant net a changé, réinitialiser la confirmation employé
  if (!isDraftRec && rec.net_paye_fcfa !== oldNet) {
    rec.statut_confirmation = 'EN_ATTENTE_CONFIRMATION';
    rec.confirmed_at = null;
    rec.confirmed_by = null;
  }
  rec.updated_at = new Date().toISOString();
  rec.updated_by = authUser ? authUser.name : 'Direction';

  // Synchroniser automatiquement la sortie comptable UNIQUEMENT si le salaire a déjà été payé
  if (!isDraftRec) {
    createOrUpdateSalaryAccountingEntry(rec, authUser);
  }

  salaries[idx] = rec;
  DB.saveSalaries(salaries);

  const periodTxt = `${SALARY_MONTH_NAMES_FR[Math.max(0, (Number(rec.month) || 1) - 1)]} ${rec.year}`;
  DB.logAudit(
    authUser,
    isDraftRec ? 'PREPARATION_SALAIRE' : 'MODIFICATION_SALAIRE',
    `Salaire ${periodTxt} de ${rec.user_name} ${isDraftRec ? 'préparé (non payé)' : 'mis à jour'} : Fixe ${Number(rec.salaire_fixe_fcfa || 0).toLocaleString()} F + Prime ${Number(rec.prime_variable_fcfa || 0).toLocaleString()} F = Total ${Number(rec.total_salaire_brut_fcfa || 0).toLocaleString()} F − Retenue ${Number(rec.retenue_avance_fcfa || 0).toLocaleString()} F = Net ${Number(rec.net_paye_fcfa || 0).toLocaleString()} FCFA${isDraftRec ? '' : ' (Sortie comptable synchronisée)'}.`,
    'FINANCE'
  );

  res.json({
    success: true,
    salary: rec,
    message: isDraftRec
      ? `Ligne de ${rec.user_name} sauvegardée (${Number(rec.net_paye_fcfa || 0).toLocaleString()} FCFA net prévu). Cliquez sur Payer pour enregistrer la sortie.`
      : `Ligne salaire de ${rec.user_name} sauvegardée (${Number(rec.net_paye_fcfa || 0).toLocaleString()} FCFA net).`
  });
});

// Supprimer une écriture de salaire (Partenaire+ toujours ; Directeur UNIQUEMENT tant que non confirmé par l'employé)
app.delete('/api/salaries/:id', (req, res) => {
  const authUser = getAuthUser(req);
  if (!isDirectorOrHigher(authUser)) {
    return res.status(403).json({ success: false, message: "Action réservée à la Direction." });
  }

  const salaries = DB.getSalaries ? (DB.getSalaries() || []) : [];
  const idx = salaries.findIndex(s => s && s.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: "Fiche de salaire introuvable." });
  }

  const rec = salaries[idx];
  if (rec.statut_confirmation === 'CONFIRME' && !isPartnerOrHigher(authUser)) {
    return res.status(403).json({
      success: false,
      message: "Ce salaire a déjà été confirmé par l'employé et est verrouillé. Seul un Partenaire ou Super Admin peut le supprimer."
    });
  }

  salaries.splice(idx, 1);
  DB.saveSalaries(salaries);

  // Supprimer automatiquement la sortie comptable liée (zéro orphelin dans Sorties)
  if (rec.accounting_entry_id) {
    const entries = DB.getAccountingEntries ? (DB.getAccountingEntries() || []) : [];
    const eIdx = entries.findIndex(e => e.id === rec.accounting_entry_id || e.salary_id === rec.id);
    if (eIdx !== -1) {
      entries.splice(eIdx, 1);
      DB.saveAccountingEntries(entries);
    }
  }

  const periodTxt = `${SALARY_MONTH_NAMES_FR[Math.max(0, (Number(rec.month) || 1) - 1)]} ${rec.year}`;
  DB.logAudit(
    authUser,
    'SUPPRESSION_SALAIRE',
    `Suppression ${rec.type === 'AVANCE' ? 'avance' : 'salaire'} ${periodTxt} de ${rec.user_name} (${Number(rec.net_paye_fcfa || 0).toLocaleString()} FCFA net) + sortie comptable associée.`,
    'FINANCE'
  );

  res.json({ success: true, message: "Paiement de salaire et sortie comptable associée supprimés." });
});

};
