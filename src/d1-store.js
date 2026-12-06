// GRUND MATERIALS — Store Cloudflare D1 scopé par requête (zéro état global partagé)
// Charge toutes les collections en 1 requête SQLite et sauvegarde toutes les mutations
// de façon atomique via env.DB.batch([...]) avant l'envoi de la réponse HTTP.

const { DEFAULT_COLLECTIONS, cloneDefault } = require('./defaults');

function generateLogId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return 'LOG-' + crypto.randomUUID().slice(0, 12);
  }
  return 'LOG-' + Date.now() + '-' + Math.floor(Math.random() * 10000);
}

async function createD1Store(d1) {
  if (!d1) {
    throw new Error("Binding Cloudflare D1 'DB' introuvable dans env.");
  }

  // Sécurité : s'assurer que la table existe même si schema.sql n'a pas encore été lancé
  await d1.prepare(
    'CREATE TABLE IF NOT EXISTS collections (name TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL)'
  ).run();

  const { results } = await d1.prepare('SELECT name, data FROM collections').all();

  const cache = new Map();
  const dirty = new Set();

  for (const row of (results || [])) {
    try {
      cache.set(row.name, JSON.parse(row.data));
    } catch (_err) {
      cache.set(row.name, cloneDefault(row.name));
      dirty.add(row.name);
    }
  }

  // Si la base D1 est vierge, préparer automatiquement les collections de démarrage
  const isFreshDb = cache.size === 0;
  for (const key of Object.keys(DEFAULT_COLLECTIONS)) {
    if (!cache.has(key)) {
      cache.set(key, cloneDefault(key));
      if (isFreshDb) {
        dirty.add(key);
      }
    }
  }

  // Préremplissage UNIQUE (une seule fois) du catalogue de 53 articles si la base D1 n'a encore aucun article
  const compObj = cache.get('company');
  const prodsObj = cache.get('products');
  if (compObj && !compObj._catalog_seeded_v1 && (!Array.isArray(prodsObj) || prodsObj.length === 0)) {
    cache.set('products', cloneDefault('products'));
    compObj._catalog_seeded_v1 = true;
    cache.set('company', compObj);
    dirty.add('products');
    dirty.add('company');
  }

  function get(key) {
    if (!cache.has(key)) {
      cache.set(key, cloneDefault(key));
    }
    return cache.get(key);
  }

  function save(key, data) {
    cache.set(key, data);
    dirty.add(key);
  }

  const DB = {
    getCompany: () => get('company'),
    saveCompany: (data) => save('company', data),

    getUsers: () => get('users'),
    saveUsers: (data) => save('users', data),

    getCategories: () => get('categories'),
    saveCategories: (data) => save('categories', data),

    getDepots: () => get('depots'),
    saveDepots: (data) => save('depots', data),

    getProducts: () => get('products'),
    saveProducts: (data) => save('products', data),

    getClients: () => get('clients'),
    saveClients: (data) => save('clients', data),

    getSuppliers: () => get('suppliers'),
    saveSuppliers: (data) => save('suppliers', data),

    getPendingSales: () => get('pending_sales'),
    savePendingSales: (data) => save('pending_sales', data),

    getSales: () => get('sales'),
    saveSales: (data) => save('sales', data),

    getCustomerOrders: () => get('customer_orders'),
    saveCustomerOrders: (data) => save('customer_orders', data),

    getQuotes: () => get('quotes'),
    saveQuotes: (data) => save('quotes', data),

    getExitOrders: () => get('exit_orders'),
    saveExitOrders: (data) => save('exit_orders', data),

    getStockMovements: () => get('stock_movements'),
    saveStockMovements: (data) => save('stock_movements', data),

    getCashSessions: () => get('cash_sessions'),
    saveCashSessions: (data) => save('cash_sessions', data),

    getCashExpenses: () => get('cash_expenses'),
    saveCashExpenses: (data) => save('cash_expenses', data),

    getAuditLogs: () => get('audit_logs'),
    saveAuditLogs: (data) => save('audit_logs', data),

    getAccountingEntries: () => get('accounting_entries'),
    saveAccountingEntries: (data) => save('accounting_entries', data),

    getCommerciaux: () => get('commerciaux'),
    saveCommerciaux: (data) => save('commerciaux', data),

    getSupplierOrders: () => get('supplier_orders'),
    saveSupplierOrders: (data) => save('supplier_orders', data),

    getClientCredits: () => get('client_credits'),
    saveClientCredits: (data) => save('client_credits', data),

    logAudit: (user, action, details, category = 'SYSTEM') => {
      const logs = DB.getAuditLogs();
      const entry = {
        id: generateLogId(),
        timestamp: new Date().toISOString(),
        user_id: user ? user.id : 'system',
        user_name: user ? user.name : 'Système',
        user_role: user ? user.role : 'system',
        action,
        category,
        details
      };
      logs.unshift(entry);
      if (logs.length > 5000) logs.pop();
      DB.saveAuditLogs(logs);
      return entry;
    }
  };

  async function flush() {
    if (dirty.size === 0) return;
    const now = new Date().toISOString();
    const stmt = d1.prepare(
      'INSERT INTO collections (name, data, updated_at) VALUES (?, ?, ?) ' +
      'ON CONFLICT(name) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at'
    );
    const statements = [];
    for (const key of dirty) {
      statements.push(stmt.bind(key, JSON.stringify(cache.get(key)), now));
    }
    await d1.batch(statements);
    dirty.clear();
  }

  return { DB, flush };
}

module.exports = { createD1Store };
