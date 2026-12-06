// GRUND MATERIALS — Valeurs par défaut de démarrage (base vide D1 ou local)
// Catalogue initial générique (53 articles matériaux) chargé une seule fois si D1 est vide.
const { DEFAULT_PRODUCTS } = require('./default-catalog');

const DEFAULT_ROLE_PERMISSIONS = {
  partenaire: {
    'products.create_edit': true,
    'products.delete': true,
    'stock.entry': true,
    'stock.loss': true,
    'stock.history': true,
    'categories.manage': true,
    'pos.sell': true,
    'pos.discount': true,
    'caisse.manage': true,
    'quotes.manage': true,
    'clients.manage': true,
    'clients.delete': true,
    'credits.collect': true,
    'orders.manage': true,
    'commerciaux.manage': true,
    'dashboard.view': true,
    'accounting.view': true,
    'accounting.write': true,
    'actionnariat.view': true,
    'audit.view': true,
    'settings.company': true,
    'users.manage': true
  },
  directeur: {
    'products.create_edit': true,
    'products.delete': false,
    'stock.entry': true,
    'stock.loss': true,
    'stock.history': true,
    'categories.manage': true,
    'pos.sell': true,
    'pos.discount': true,
    'caisse.manage': true,
    'quotes.manage': true,
    'clients.manage': true,
    'clients.delete': false,
    'credits.collect': true,
    'orders.manage': true,
    'commerciaux.manage': true,
    'dashboard.view': true,
    'accounting.view': false,
    'accounting.write': false,
    'actionnariat.view': false,
    'audit.view': false,
    'settings.company': true,
    'users.manage': false
  },
  employe: {
    'products.create_edit': false,
    'products.delete': false,
    'stock.entry': true,
    'stock.loss': false,
    'stock.history': false,
    'categories.manage': false,
    'pos.sell': true,
    'pos.discount': true,
    'caisse.manage': true,
    'quotes.manage': true,
    'clients.manage': true,
    'clients.delete': false,
    'credits.collect': true,
    'orders.manage': true,
    'commerciaux.manage': false,
    'dashboard.view': false,
    'accounting.view': false,
    'accounting.write': false,
    'actionnariat.view': false,
    'audit.view': false,
    'settings.company': false,
    'users.manage': false
  },
  commercial: {
    'products.create_edit': false,
    'products.delete': false,
    'stock.entry': false,
    'stock.loss': false,
    'stock.history': false,
    'categories.manage': false,
    'pos.sell': false,
    'pos.discount': false,
    'caisse.manage': false,
    'quotes.manage': false,
    'clients.manage': false,
    'clients.delete': false,
    'credits.collect': false,
    'orders.manage': false,
    'commerciaux.manage': false,
    'dashboard.view': false,
    'accounting.view': false,
    'accounting.write': false,
    'actionnariat.view': false,
    'audit.view': false,
    'settings.company': false,
    'users.manage': false
  }
};

const DEFAULT_COMPANY = {
  name: "GRUND MATERIALS",
  slogan: "Spécialiste Carrelage Grand Format & Tôles Bac Alu au Cameroun",
  address: "Douala, Cameroun",
  depot_principal: "Dépôt Principal",
  depot_secondaire: "Showroom & Comptoir",
  phone: "+237 699 00 11 22",
  email: "direction@grundmaterials.com",
  rccm: "",
  niu: "",
  centre_impots: "",
  bank_name: "Afriland First Bank Cameroun",
  bank_rib: "",
  momo_merchant: "GRUND MATERIALS",
  om_merchant: "GRUND MATERIALS",
  tva_active: true,
  tva_rate: 19.25,
  eur_rate: 655.957,
  currency: "FCFA",
  ticket_footer: "Les marchandises enlevées ne sont ni reprises ni échangées après contrôle à la sortie du dépôt. Merci de votre confiance !",
  require_pin_for_discounts: true,
  max_discount_percent: 7.0,
  enable_partial_exits: true,
  capital_social_fcfa: 5000000,
  role_permissions: DEFAULT_ROLE_PERMISSIONS,
  partners: [
    {
      id: "partner_1",
      name: "Partenaire 1",
      role: "Partenaire / Actionnaire",
      phone: "",
      email: "",
      share_percent: 50,
      motif_ajustement: "",
      capital_souscrit_fcfa: 2500000,
      cca_account: "cca_partner_1"
    },
    {
      id: "partner_2",
      name: "Partenaire 2",
      role: "Partenaire / Actionnaire",
      phone: "",
      email: "",
      share_percent: 50,
      motif_ajustement: "",
      capital_souscrit_fcfa: 2500000,
      cca_account: "cca_partner_2"
    }
  ]
};

const DEFAULT_USERS = [
  {
    id: "usr_platform_admin",
    name: "Administrateur Plateforme",
    username: "admin",
    password: "GrundAdmin2026!",
    role: "super_admin",
    roleLabel: "Administrateur de Plateforme (Gestion Actionnaires & Système)",
    phone: "",
    pin: "0000",
    active: true
  },
  {
    id: "usr_partner_1",
    name: "Partenaire 1",
    username: "partenaire1",
    password: "Partenaire2026!",
    role: "partenaire",
    roleLabel: "Partenaire / Actionnaire",
    partner_id: "partner_1",
    phone: "",
    pin: "8888",
    active: true
  },
  {
    id: "usr_partner_2",
    name: "Partenaire 2",
    username: "partenaire2",
    password: "Partenaire2026!",
    role: "partenaire",
    roleLabel: "Partenaire / Actionnaire",
    partner_id: "partner_2",
    phone: "",
    pin: "9999",
    active: true
  },
  {
    id: "usr_directeur_1",
    name: "Directeur Boutique",
    username: "directeur",
    password: "Directeur2026!",
    role: "directeur",
    roleLabel: "Directeur / Gérant Opérations Boutique",
    phone: "",
    pin: "7777",
    active: true
  },
  {
    id: "usr_employe_1",
    name: "Employé Boutique",
    username: "employe",
    password: "Employe2026!",
    role: "employe",
    roleLabel: "Employé(e) Boutique (Caisse, Ventes & Stock)",
    phone: "",
    pin: "1111",
    active: true
  }
];

const DEFAULT_CATEGORIES = [
  { id: "cat_carreaux_sol", name: "Carreaux Grès Cérame & Sol", type: "carreau" },
  { id: "cat_faience_mur", name: "Faïence Murale & Douche", type: "carreau" },
  { id: "cat_carreaux_exterieur", name: "Carreaux Extérieurs & Antidérapants", type: "carreau" },
  { id: "cat_accessoires_pose", name: "Colles, Joints & Accessoires Carrelage", type: "accessoire" },
  { id: "cat_toles_alu", name: "Tôles Bac Alu (35/100, 45/100, 50/100)", type: "tole" },
  { id: "cat_toles_ondulees", name: "Tôles Ondulées Galvanisées & Zinc", type: "tole" },
  { id: "cat_toles_tuiles", name: "Tôles Façon Tuiles (Aluzinc)", type: "tole" },
  { id: "cat_accessoires_toiture", name: "Faîtières, Vis & Fixations Tôles", type: "accessoire" }
];

const DEFAULT_DEPOTS = [
  { id: "DEP-BONABERI", name: "Grand Dépôt Principal", type: "depot", is_default_exit: true },
  { id: "DEP-NDOKOTI", name: "Showroom Comptoir", type: "magasin", is_default_exit: false }
];

const DEFAULT_CLIENTS = [
  {
    id: "CLI-001",
    name: "Client Comptoir Particulier",
    phone: "",
    city: "Douala",
    address: "Comptoir",
    credit_limit: 0,
    solde: 0,
    is_default: true
  }
];

const DEFAULT_COLLECTIONS = {
  company: DEFAULT_COMPANY,
  users: DEFAULT_USERS,
  categories: DEFAULT_CATEGORIES,
  depots: DEFAULT_DEPOTS,
  products: DEFAULT_PRODUCTS,
  clients: DEFAULT_CLIENTS,
  suppliers: [],
  pending_sales: [],
  sales: [],
  customer_orders: [],
  quotes: [],
  exit_orders: [],
  stock_movements: [],
  cash_sessions: [],
  cash_expenses: [],
  audit_logs: [],
  accounting_entries: [],
  commerciaux: [],
  supplier_orders: [],
  client_credits: []
};

function cloneDefault(key) {
  const val = Object.prototype.hasOwnProperty.call(DEFAULT_COLLECTIONS, key)
    ? DEFAULT_COLLECTIONS[key]
    : [];
  return JSON.parse(JSON.stringify(val));
}

module.exports = {
  DEFAULT_ROLE_PERMISSIONS,
  DEFAULT_COLLECTIONS,
  cloneDefault
};
