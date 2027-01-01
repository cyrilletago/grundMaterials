// GRUND MATERIALS — Valeurs par défaut minimales de démarrage (base vierge)
// Toutes les données métier (articles, ventes, clients, comptabilité) vivent exclusivement en base de données.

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
    'products.create_edit': true,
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

const DEFAULT_PHYSICAL_SITE = "Commissariat Barrière avant station Green Oil";

const DEFAULT_REFERENTIELS = {
  storage_locations: [
    { value: DEFAULT_PHYSICAL_SITE, label: DEFAULT_PHYSICAL_SITE }
  ],
  tile_origins: [
    { value: "Camerounais", label: "🇨🇲 Carreaux Camerounais" },
    { value: "Italien", label: "🇮🇹 Carreaux Italiens" },
    { value: "Chinois", label: "🇨🇳 Carreaux Chinois" },
    { value: "Espagnol", label: "🇪🇸 Carreaux Espagnols" },
    { value: "Indien", label: "🇮🇳 Carreaux Indiens" },
    { value: "Turc", label: "🇹🇷 Carreaux Turcs" },
    { value: "Autre", label: "Autre provenance" }
  ],
  product_units: [
    { value: "carton", label: "Carton" },
    { value: "feuille", label: "Feuille (Tôle)" },
    { value: "sac", label: "Sac (Colle/Joint)" },
    { value: "paquet", label: "Paquet (Vis/Pointes)" },
    { value: "piece", label: "Pièce" },
    { value: "mètre linéaire", label: "Mètre Linéaire" }
  ],
  loss_types: [
    { value: "CASSE_CARREAUX", label: "Casse / Bris de carreaux" },
    { value: "AVARIE_TOLE", label: "Tôle pliée / rayée / déformée" },
    { value: "USAGE_BOUTIQUE", label: "Échantillon showroom / Usage boutique" }
  ],
  tile_calc_formats: [
    { value: "1.44", label: "60x60 cm (1.44 m²/ctn - 4 pcs)" },
    { value: "1.60", label: "40x40 cm (1.60 m²/ctn - 10 pcs)" },
    { value: "1.44_faience", label: "30x60 cm Faïence (1.44 m²/ctn)" },
    { value: "1.00", label: "30x30 cm Sol (1.00 m²/ctn)" }
  ],
  payment_modes: [
    { value: "especes", label: "Espèces (Caisse boutique)" },
    { value: "momo", label: "MTN Mobile Money" },
    { value: "orange_money", label: "Orange Money" },
    { value: "virement", label: "Virement Bancaire" }
  ],
  treasury_accounts: [
    { value: "caisse_especes", label: "💵 Caisse Espèces Boutique" },
    { value: "momo", label: "📱 MTN Mobile Money" },
    { value: "orange_money", label: "🟠 Orange Money" },
    { value: "banque_afriland", label: "🏦 Afriland First Bank" },
    { value: "banque_bicec", label: "🏦 Banque BICEC" }
  ],
  cash_expense_categories: [
    { value: "Dockers / Manutention", label: "Dockers / Manutentionnaires" },
    { value: "Carburant Groupe", label: "Carburant Groupe Électrogène" },
    { value: "Transport / Logistique", label: "Transport & Déplacement" },
    { value: "Divers Boutique", label: "Fournitures / Divers Boutique" }
  ],
  accounting_income_categories: [
    { value: "VENTE_MARCHANDISES", label: "Recette Vente Marchandises (Carreaux / Tôles)" },
    { value: "RECOUVREMENT_CREANCE", label: "Recouvrement Créance / Règlement Client Antérieur" },
    { value: "REMBOURSEMENT_FOURNISSEUR", label: "Remboursement ou Avoir Fournisseur" },
    { value: "AUTRE_RECETTE", label: "Autre Recette d'Exploitation" }
  ],
  accounting_expense_categories: [
    { value: "ACHAT_STOCK", label: "📦 Achat Stock & Approvisionnement" },
    { value: "LOYER_BOUTIQUE", label: "🏢 Loyer Boutique & Dépôt" },
    { value: "FONDS_COMMERCE", label: "📜 Rachat Fonds de Commerce & Droit au Bail" },
    { value: "ECHANTILLONS_FOURNISSEUR", label: "🏗️ Échantillons & Présentoirs Usine" },
    { value: "AMENAGEMENT_BOUTIQUE", label: "🛠️ Aménagement Showroom, Rayonnage & Peinture" },
    { value: "FRAIS_ETABLISSEMENT", label: "⚖️ Frais Notaire, Statuts, RCCM & Légalisation" },
    { value: "ENERGIE_EAU", label: "⚡ Énergie / Eau (ENEO / Camwater)" },
    { value: "TRANSPORT_LOGISTIQUE", label: "🚚 Transport, Fret & Dockers" },
    { value: "SALAIRES_AVANCES", label: "👥 Salaires & Avances" },
    { value: "COMMISSIONS_APPORTEURS", label: "🤝 Commissions Apporteurs" },
    { value: "IMPOTS_TAXES", label: "🏛️ Impôts & Taxes" },
    { value: "COMMUNICATION_INTERNET", label: "📶 Communication & Internet" },
    { value: "FRAIS_DIVERS", label: "📌 Frais Divers Boutique" }
  ],
  partner_expense_categories: [
    { value: "LOYER_BOUTIQUE", label: "🏢 Loyer Boutique / Dépôt & Caution" },
    { value: "FONDS_COMMERCE", label: "📜 Rachat Fonds de Commerce & Droit au Bail" },
    { value: "ECHANTILLONS_FOURNISSEUR", label: "🏗️ Échantillons & Présentoirs Usine" },
    { value: "AMENAGEMENT_BOUTIQUE", label: "🛠️ Aménagement Showroom, Rayonnage & Peinture" },
    { value: "FRAIS_ETABLISSEMENT", label: "⚖️ Frais Juridiques, Notaire & Statuts SARL" },
    { value: "ACHAT_STOCK", label: "📦 Achat Stock & Approvisionnement Initial" },
    { value: "TRANSPORT_LOGISTIQUE", label: "🚚 Fret, Transport Camion & Manutention" },
    { value: "FRAIS_DIVERS", label: "📌 Autre Frais Partenaire" }
  ],
  quote_validities: [
    { value: "15", label: "15 jours (Standard Cameroun)" },
    { value: "30", label: "30 jours (Un mois)" },
    { value: "7", label: "7 jours (Offre promotionnelle)" }
  ]
};

const DEFAULT_WHATSAPP_CONFIG = {
  catalog_intro: "Bonjour {CLIENT} 👋,\nVoici notre sélection disponible chez *{ENTREPRISE}* ({SITE}) :",
  catalog_footer: "💬 Répondez-nous directement ici pour négocier votre commande ou recevoir un devis !\n— *{ENTREPRISE}* • {TELEPHONE}",
  campaign_subject: "🔥 Offre Spéciale Matériaux de Construction — {ENTREPRISE}",
  campaign_body: "Bonjour {CLIENT} 👋,\n\n🔥 NOUVEL ARRIVAGE & PROMOTION chez *{ENTREPRISE}* ({SITE}) !\nProfitez de nos meilleurs tarifs sur nos Carreaux (Camerounais, Italiens, Chinois), Tôles Bac Alu et Accessoires de toiture.\n\n📍 Passez en boutique ou répondez directement à ce message pour votre devis personnalisé.\nÀ très vite !",
  templates: [
    {
      id: "welcome",
      icon: "👋",
      title: "Bienvenue & Présentation",
      desc: "Présenter la boutique et nos gammes de matériaux.",
      subject: "Bienvenue chez {ENTREPRISE}",
      body: "Bonjour {CLIENT} 👋,\n\nMerci de votre intérêt pour *{ENTREPRISE}* ({SITE}) !\nNous proposons des *Carreaux* (Camerounais, Italiens, Chinois, Espagnols), des *Tôles Bac Alu / Ondulées / Tuiles* et tous les *Accessoires de pose & toiture*.\n\nDites-nous ce dont vous avez besoin pour votre chantier, nous vous répondons immédiatement."
    },
    {
      id: "availability",
      icon: "✅",
      title: "Article Disponible en Boutique",
      desc: "Confirmer la disponibilité et inviter le client.",
      subject: "Disponibilité de vos matériaux — {ENTREPRISE}",
      body: "Bonjour {CLIENT} ✅,\n\nBonne nouvelle ! Les matériaux que vous recherchez sont actuellement *disponibles* chez *{ENTREPRISE}* ({SITE}).\n\nNous pouvons vous réserver votre quantité dès maintenant ou vous établir une facture proforma.\nQuand souhaitez-vous passer en boutique ?"
    },
    {
      id: "delivery",
      icon: "🚚",
      title: "Commande Prête / Livraison",
      desc: "Informer que la commande est prête ou en route.",
      subject: "Votre commande est prête — {ENTREPRISE}",
      body: "Bonjour {CLIENT} 🚚,\n\nVotre commande chez *{ENTREPRISE}* ({SITE}) est prête pour le retrait / la livraison sur chantier.\n\nMerci de nous confirmer votre disponibilité ou la localisation précise du chantier.\nCordialement,\n*{ENTREPRISE}* ({TELEPHONE})"
    },
    {
      id: "credit_reminder",
      icon: "💳",
      title: "Rappel Courtois Échéance",
      desc: "Relancer en douceur un crédit ou une mensualité.",
      subject: "Rappel d'échéance — {ENTREPRISE}",
      body: "Bonjour {CLIENT},\n\nNous espérons que votre chantier avance bien ! 🏗️\nSauf erreur de notre part, une échéance arrive à terme sur votre compte chez *{ENTREPRISE}*.\n\nVous pouvez régler en boutique ({SITE}), par MTN MoMo ou Orange Money.\nMerci pour votre confiance !"
    },
    {
      id: "promo_arrival",
      icon: "🔥",
      title: "Promo & Nouvel Arrivage",
      desc: "Annoncer un arrivage de carreaux ou tôles en promo.",
      subject: "🔥 Nouvel Arrivage & Promo — {ENTREPRISE}",
      body: "Bonjour {CLIENT} 🔥,\n\n*NOUVEL ARRIVAGE* chez *{ENTREPRISE}* ({SITE}) !\n🧱 Nouveaux carreaux 60x60, 40x40 & faïences (Camerounais, Italiens, Chinois)\n🏗️ Tôles Bac Alu & Accessoires toiture à prix usine\n\nProfitez de nos tarifs promotionnels cette semaine. Répondez à ce message pour recevoir les photos et prix !"
    },
    {
      id: "thanks_referral",
      icon: "🙏",
      title: "Merci & Parrainage 1%",
      desc: "Remercier après achat et présenter la commission 1%.",
      subject: "Merci pour votre achat — {ENTREPRISE}",
      body: "Bonjour {CLIENT} 🙏,\n\nMerci beaucoup pour votre achat chez *{ENTREPRISE}* !\n💡 *Astuce :* Recommandez un proche ou un chantier et recevez automatiquement *1% de commission* en avoir ou espèces sur chaque vente réalisée grâce à vous.\n\nBon chantier et à très bientôt !"
    }
  ]
};

const DEFAULT_COMPANY = {
  name: "GRUND MATERIALS",
  slogan: "Spécialiste Carrelage Grand Format & Tôles Bac Alu au Cameroun",
  address: "Douala, Cameroun",
  physical_site: DEFAULT_PHYSICAL_SITE,
  depot_principal: DEFAULT_PHYSICAL_SITE,
  depot_secondaire: "",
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
  referentiels: DEFAULT_REFERENTIELS,
  whatsapp_config: DEFAULT_WHATSAPP_CONFIG,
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
  { id: DEFAULT_PHYSICAL_SITE, name: DEFAULT_PHYSICAL_SITE, type: "magasin", is_default_exit: true }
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
  products: [],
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
  client_credits: [],
  salaries: []
};

function cloneDefault(key) {
  const val = Object.prototype.hasOwnProperty.call(DEFAULT_COLLECTIONS, key)
    ? DEFAULT_COLLECTIONS[key]
    : [];
  return JSON.parse(JSON.stringify(val));
}

module.exports = {
  DEFAULT_PHYSICAL_SITE,
  DEFAULT_REFERENTIELS,
  DEFAULT_WHATSAPP_CONFIG,
  DEFAULT_ROLE_PERMISSIONS,
  DEFAULT_COLLECTIONS,
  cloneDefault
};
