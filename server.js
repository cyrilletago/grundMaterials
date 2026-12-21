const express = require('express');
const cors = require('cors');
const path = require('path');
const DB = require('./db');
const registerApiRoutes = require('./src/api-routes');

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('sw.js')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Service-Worker-Allowed', '/');
    } else if (filePath.endsWith('.webmanifest')) {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

// Enregistrer toutes les routes API (même code que le Worker Cloudflare)
registerApiRoutes(app, DB, {
  sessionSecret: process.env.SESSION_SECRET || null,
  environment: process.env.APP_ENV || 'local'
});

// SPA Fallback
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start Server
app.listen(PORT, () => {
  console.log(`=======================================================`);
  console.log(`🚀 GRUND MATERIALS — Gestion Boutique & Matériaux`);
  console.log(`📡 Serveur local actif sur : http://localhost:${PORT}`);
  console.log(`💾 Mode local : fichiers data/*.json (Cloudflare D1 via wrangler dev/deploy)`);
  console.log(`=======================================================`);
});
