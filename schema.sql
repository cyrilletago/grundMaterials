-- GRUND MATERIALS — Schéma Cloudflare D1 (SQLite)
-- Stockage transactionnel de toutes les collections métier sans fichiers JSON

CREATE TABLE IF NOT EXISTS collections (
  name TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_collections_updated_at ON collections (updated_at);
