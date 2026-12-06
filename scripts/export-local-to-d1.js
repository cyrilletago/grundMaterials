// Script utilitaire LOCAL UNIQUEMENT pour migrer vos fichiers data/*.json vers Cloudflare D1.
// Génère .wrangler/local-seed.sql (dossier .wrangler/ ignoré par Git -> JAMAIS sur GitHub).
//
// Usage :
//   npm run d1:export-local                    (toutes les collections locales)
//   node scripts/export-local-to-d1.js --catalog-only   (UNIQUEMENT les catégories et articles locaux)
//   npx wrangler d1 execute grund-materials-db --local  --file=./.wrangler/local-seed.sql
//   npx wrangler d1 execute grund-materials-db --remote --file=./.wrangler/local-seed.sql

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const OUT_DIR = path.join(ROOT, '.wrangler');
const CATALOG_ONLY = process.argv.includes('--catalog-only');
const OUT_FILE = path.join(OUT_DIR, CATALOG_ONLY ? 'catalog-seed.sql' : 'local-seed.sql');

const ALL_COLLECTIONS = [
  'company',
  'users',
  'categories',
  'depots',
  'products',
  'clients',
  'suppliers',
  'pending_sales',
  'sales',
  'customer_orders',
  'quotes',
  'exit_orders',
  'stock_movements',
  'cash_sessions',
  'cash_expenses',
  'audit_logs',
  'accounting_entries',
  'commerciaux',
  'supplier_orders',
  'client_credits'
];
const COLLECTIONS = CATALOG_ONLY ? ['categories', 'products'] : ALL_COLLECTIONS;

if (!fs.existsSync(DATA_DIR)) {
  console.error('❌ Dossier local data/ introuvable.');
  process.exit(1);
}

if (!fs.existsSync(OUT_DIR)) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
}

const now = new Date().toISOString();
const lines = [
  '-- Import local généré automatiquement depuis data/*.json (NE PAS VERSIONNER SUR GIT)',
  'CREATE TABLE IF NOT EXISTS collections (name TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL);'
];

let count = 0;
for (const name of COLLECTIONS) {
  const filePath = path.join(DATA_DIR, `${name}.json`);
  if (!fs.existsSync(filePath)) continue;
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(raw);
  const jsonCompact = JSON.stringify(parsed).replace(/'/g, "''");
  lines.push(
    `INSERT INTO collections (name, data, updated_at) VALUES ('${name}', '${jsonCompact}', '${now}') ` +
    `ON CONFLICT(name) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at;`
  );
  count++;
}

fs.writeFileSync(OUT_FILE, lines.join('\n') + '\n', 'utf8');
const relOut = path.relative(ROOT, OUT_FILE).replace(/\\/g, '/');
console.log(`✅ ${count} collection(s) exportée(s) vers ${relOut} (ignoré par Git).`);
console.log(`👉 Pour importer dans votre D1 en ligne :`);
console.log(`   npx wrangler d1 execute grund-materials-db --remote --file=./${relOut}`);
console.log(`   npx wrangler d1 execute grund-materials-db-test --remote --file=./${relOut}`);
