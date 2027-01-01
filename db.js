const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Initial default data generators
const DEFAULT_COMPANY = {
  name: "AFRIBAT BÂTIMENT & MATÉRIAUX SARL",
  slogan: "Spécialiste Carrelage Grand Format & Tôles Bac Alu au Cameroun",
  address: "Carrefour Ndokoti, Boulevard de l'Aviation, Douala, Cameroun",
  depot_principal: "Grand Dépôt Logistique : Bonabéri (Zone Portuaire Ouest), Douala",
  depot_secondaire: "Magasin & Showroom Comptoir : Ndokoti, Douala",
  phone: "+237 699 00 11 22 / +237 677 33 44 55",
  email: "direction@afribat-cameroun.com",
  rccm: "RC/DLA/2026/B/14589",
  niu: "M052614589210P",
  centre_impots: "CDI Douala 3ème",
  bank_name: "Afriland First Bank Cameroun",
  bank_rib: "10005 00012 34567890123 45",
  momo_merchant: "677 33 44 55 (AFRIBAT SARL)",
  om_merchant: "699 00 11 22 (AFRIBAT DOUALA)",
  tva_active: true,
  tva_rate: 19.25,
  eur_rate: 655.957,
  currency: "FCFA",
  ticket_footer: "Les marchandises enlevées ne sont ni reprises ni échangées après contrôle à la sortie du dépôt. Merci de votre confiance !",
  require_pin_for_discounts: true,
  max_discount_percent: 7.0,
  enable_partial_exits: true
};

const DEFAULT_USERS = [
  {
    id: "usr_employe_1",
    name: "Béatrice FOTSO",
    username: "employe",
    password: "123",
    role: "employe",
    roleLabel: "Employée Boutique (Ventes, Commandes & Stock)",
    pin: "1111",
    active: true
  },
  {
    id: "usr_admin_eu",
    name: "Associé Direction (Extérieur / Europe)",
    username: "associe.eu",
    password: "Password2026!",
    role: "admin",
    roleLabel: "Associé Co-fondateur (Supervision & Finance)",
    pin: "8888",
    active: true
  },
  {
    id: "usr_admin_cm",
    name: "Associé Direction (Cameroun / Gérant)",
    username: "associe.cm",
    password: "Password2026!",
    role: "admin",
    roleLabel: "Associé Gérant Opérations Cameroun",
    pin: "9999",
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
  { id: "DEP-BONABERI", name: "Grand Dépôt Bonabéri (Entrepôt Central)", type: "depot", is_default_exit: true },
  { id: "DEP-NDOKOTI", name: "Showroom Comptoir Ndokoti", type: "magasin", is_default_exit: false }
];

const DEFAULT_PRODUCTS = [
  // --- CARREAUX ---
  {
    id: "ART-CAR-001",
    code: "CAR-6060-BLC",
    barcode: "237000101",
    name: "Carreau Grès Cérame 60x60 Poli Super White",
    category_id: "cat_carreaux_sol",
    type: "carreau",
    format: "60x60 cm",
    pieces_par_carton: 4,
    surface_par_carton_m2: 1.44,
    unite_stock: "carton",
    unite_vente: "carton",
    prix_achat_ht: 5500,
    prix_vente_ht: 7500,
    prix_vente_ttc: 8944,
    prix_vente_m2_indicatif: 6211,
    nuance: "Lot W-2026-A1",
    origine: "Import Espagne",
    stock_actuel: 340, // 340 cartons = 489.60 m²
    stock_mini: 50,
    depot_id: "DEP-BONABERI"
  },
  {
    id: "ART-CAR-002",
    code: "CAR-6060-GRIS",
    barcode: "237000102",
    name: "Carreau Grès Cérame 60x60 Mat Béton Gris Anthracite",
    category_id: "cat_carreaux_sol",
    type: "carreau",
    format: "60x60 cm",
    pieces_par_carton: 4,
    surface_par_carton_m2: 1.44,
    unite_stock: "carton",
    unite_vente: "carton",
    prix_achat_ht: 5200,
    prix_vente_ht: 7200,
    prix_vente_ttc: 8586,
    prix_vente_m2_indicatif: 5963,
    nuance: "Lot G-44-B",
    origine: "Import Italie",
    stock_actuel: 210, // 302.40 m²
    stock_mini: 40,
    depot_id: "DEP-BONABERI"
  },
  {
    id: "ART-CAR-003",
    code: "CAR-4040-BEIGE",
    barcode: "237000103",
    name: "Carreau Sol Salon 40x40 Marbré Crème Beige",
    category_id: "cat_carreaux_sol",
    type: "carreau",
    format: "40x40 cm",
    pieces_par_carton: 10,
    surface_par_carton_m2: 1.60,
    unite_stock: "carton",
    unite_vente: "carton",
    prix_achat_ht: 4000,
    prix_vente_ht: 5500,
    prix_vente_ttc: 6559,
    prix_vente_m2_indicatif: 4099,
    nuance: "Lot CR-89",
    origine: "Import Chine",
    stock_actuel: 180,
    stock_mini: 30,
    depot_id: "DEP-BONABERI"
  },
  {
    id: "ART-CAR-004",
    code: "FAI-3060-BLC",
    barcode: "237000104",
    name: "Faïence Murale Cuisine/Douche 30x60 Vague Blanc Lumineux",
    category_id: "cat_faience_mur",
    type: "carreau",
    format: "30x60 cm",
    pieces_par_carton: 8,
    surface_par_carton_m2: 1.44,
    unite_stock: "carton",
    unite_vente: "carton",
    prix_achat_ht: 4500,
    prix_vente_ht: 6200,
    prix_vente_ttc: 7394,
    prix_vente_m2_indicatif: 5134,
    nuance: "Lot F-12",
    origine: "Import Inde",
    stock_actuel: 125,
    stock_mini: 25,
    depot_id: "DEP-BONABERI"
  },
  {
    id: "ART-CAR-005",
    code: "CAR-EXT-3030",
    barcode: "237000105",
    name: "Carreau Extérieur Antidérapant 30x30 Pavé Pierre R11",
    category_id: "cat_carreaux_exterieur",
    type: "carreau",
    format: "30x30 cm",
    pieces_par_carton: 11,
    surface_par_carton_m2: 1.00,
    unite_stock: "carton",
    unite_vente: "carton",
    prix_achat_ht: 3300,
    prix_vente_ht: 4800,
    prix_vente_ttc: 5724,
    prix_vente_m2_indicatif: 5724,
    nuance: "Lot EX-90",
    origine: "Import Espagne",
    stock_actuel: 95,
    stock_mini: 20,
    depot_id: "DEP-BONABERI"
  },
  // --- ACCESSOIRES CARREAUX ---
  {
    id: "ART-ACC-001",
    code: "COLLE-C2TE-25",
    barcode: "237000201",
    name: "Mortier Colle à Carreaux CIMENCAM C2TE Sac 25kg",
    category_id: "cat_accessoires_pose",
    type: "accessoire",
    format: "Sac 25kg",
    unite_stock: "sac",
    unite_vente: "sac",
    prix_achat_ht: 3200,
    prix_vente_ht: 4500,
    prix_vente_ttc: 5366,
    stock_actuel: 450,
    stock_mini: 60,
    depot_id: "DEP-BONABERI"
  },
  {
    id: "ART-ACC-002",
    code: "JOINT-BLC-5KG",
    barcode: "237000202",
    name: "Ciment Joint Blanc Fin Hydrofuge Sac 5kg",
    category_id: "cat_accessoires_pose",
    type: "accessoire",
    format: "Sac 5kg",
    unite_stock: "sac",
    unite_vente: "sac",
    prix_achat_ht: 1100,
    prix_vente_ht: 1800,
    prix_vente_ttc: 2147,
    stock_actuel: 140,
    stock_mini: 30,
    depot_id: "DEP-NDOKOTI"
  },
  {
    id: "ART-ACC-003",
    code: "CROIS-2MM",
    barcode: "237000203",
    name: "Croisillons 2.0 mm (Sachet de 250 pièces)",
    category_id: "cat_accessoires_pose",
    type: "accessoire",
    format: "Sachet 250 pcs",
    unite_stock: "sachet",
    unite_vente: "sachet",
    prix_achat_ht: 650,
    prix_vente_ht: 1200,
    prix_vente_ttc: 1431,
    stock_actuel: 200,
    stock_mini: 40,
    depot_id: "DEP-NDOKOTI"
  },

  // --- TÔLES ---
  {
    id: "ART-TOL-001",
    code: "TOL-ALU-45-BL6M",
    barcode: "237000301",
    name: "Tôle Bac Alu 45/100 Bleu Nuit 6.00m (Largeur 1.05m)",
    category_id: "cat_toles_alu",
    type: "tole",
    epaisseur: "45/100 (0.45mm)",
    longueur_m: 6.0,
    largeur_m: 1.05,
    couleur: "Bleu Nuit",
    profil: "Bac Trapézoïdal 1000",
    unite_stock: "feuille",
    unite_vente: "feuille",
    prix_achat_ht: 11200,
    prix_vente_ht: 14500,
    prix_vente_ttc: 17291,
    prix_metre_lineaire_indicatif: 2882,
    stock_actuel: 320,
    stock_mini: 40,
    depot_id: "DEP-BONABERI"
  },
  {
    id: "ART-TOL-002",
    code: "TOL-ALU-45-RG6M",
    barcode: "237000302",
    name: "Tôle Bac Alu 45/100 Rouge Brique 6.00m (Largeur 1.05m)",
    category_id: "cat_toles_alu",
    type: "tole",
    epaisseur: "45/100 (0.45mm)",
    longueur_m: 6.0,
    largeur_m: 1.05,
    couleur: "Rouge Brique",
    profil: "Bac Trapézoïdal 1000",
    unite_stock: "feuille",
    unite_vente: "feuille",
    prix_achat_ht: 11200,
    prix_vente_ht: 14500,
    prix_vente_ttc: 17291,
    prix_metre_lineaire_indicatif: 2882,
    stock_actuel: 280,
    stock_mini: 40,
    depot_id: "DEP-BONABERI"
  },
  {
    id: "ART-TOL-003",
    code: "TOL-ALU-50-VT6M",
    barcode: "237000303",
    name: "Tôle Bac Alu 50/100 Vert Forêt 6.00m Haute Épaisseur",
    category_id: "cat_toles_alu",
    type: "tole",
    epaisseur: "50/100 (0.50mm)",
    longueur_m: 6.0,
    largeur_m: 1.05,
    couleur: "Vert Forêt",
    profil: "Bac Trapézoïdal 1000",
    unite_stock: "feuille",
    unite_vente: "feuille",
    prix_achat_ht: 13500,
    prix_vente_ht: 17500,
    prix_vente_ttc: 20869,
    prix_metre_lineaire_indicatif: 3478,
    stock_actuel: 190,
    stock_mini: 30,
    depot_id: "DEP-BONABERI"
  },
  {
    id: "ART-TOL-004",
    code: "TOL-ALU-45-NAT3M",
    barcode: "237000304",
    name: "Tôle Bac Alu 45/100 Naturel Non Laqué 3.00m",
    category_id: "cat_toles_alu",
    type: "tole",
    epaisseur: "45/100 (0.45mm)",
    longueur_m: 3.0,
    largeur_m: 1.05,
    couleur: "Alu Naturel Brillant",
    profil: "Bac Trapézoïdal",
    unite_stock: "feuille",
    unite_vente: "feuille",
    prix_achat_ht: 5400,
    prix_vente_ht: 7200,
    prix_vente_ttc: 8586,
    prix_metre_lineaire_indicatif: 2862,
    stock_actuel: 140,
    stock_mini: 25,
    depot_id: "DEP-BONABERI"
  },
  {
    id: "ART-TOL-005",
    code: "TOL-OND-32-2M",
    barcode: "237000305",
    name: "Tôle Ondulée Galvanisée Zinc 32/100 2.00m",
    category_id: "cat_toles_ondulees",
    type: "tole",
    epaisseur: "32/100 (0.32mm)",
    longueur_m: 2.0,
    largeur_m: 0.90,
    couleur: "Galva Zinc",
    profil: "Ondulé Classique",
    unite_stock: "feuille",
    unite_vente: "feuille",
    prix_achat_ht: 2600,
    prix_vente_ht: 3800,
    prix_vente_ttc: 4532,
    prix_metre_lineaire_indicatif: 2266,
    stock_actuel: 260,
    stock_mini: 50,
    depot_id: "DEP-BONABERI"
  },
  // --- ACCESSOIRES TOITURE ---
  {
    id: "ART-TOIL-001",
    code: "FAIT-ALU-BL-2M",
    barcode: "237000401",
    name: "Faîtière Crantée Bac Alu 45/100 Bleu Nuit Longueur 2.00m",
    category_id: "cat_accessoires_toiture",
    type: "accessoire",
    format: "2.00m",
    unite_stock: "piece",
    unite_vente: "piece",
    prix_achat_ht: 2200,
    prix_vente_ht: 3400,
    prix_vente_ttc: 4055,
    stock_actuel: 85,
    stock_mini: 15,
    depot_id: "DEP-BONABERI"
  },
  {
    id: "ART-TOIL-002",
    code: "VIS-TOLE-100",
    barcode: "237000402",
    name: "Vis Tôle Autoforeuse 4.8x38 avec Rondelle Néoprène (Paquet 100 pcs)",
    category_id: "cat_accessoires_toiture",
    type: "accessoire",
    format: "Paquet 100 pcs",
    unite_stock: "paquet",
    unite_vente: "paquet",
    prix_achat_ht: 2100,
    prix_vente_ht: 3200,
    prix_vente_ttc: 3816,
    stock_actuel: 175,
    stock_mini: 30,
    depot_id: "DEP-NDOKOTI"
  }
];

const DEFAULT_CLIENTS = [
  {
    id: "CLI-001",
    name: "Client Comptoir Particulier",
    phone: "699000000",
    city: "Douala",
    address: "Comptoir Ndokoti",
    credit_limit: 0,
    solde: 0,
    is_default: true
  },
  {
    id: "CLI-002",
    name: "BATIPRO Cameroun SARL (M. TCHOUPO)",
    phone: "+237 675 12 34 56",
    niu: "M101812345678B",
    city: "Douala",
    address: "Zone Industrielle Bonabéri",
    credit_limit: 5000000,
    solde: 0
  },
  {
    id: "CLI-003",
    name: "Ingénieur Jean-Paul NGAKO (Chantier Logpom)",
    phone: "+237 694 88 77 66",
    city: "Douala",
    address: "Carrefour Bassong Logpom",
    credit_limit: 1500000,
    solde: 0
  },
  {
    id: "CLI-004",
    name: "Quincaillerie de l'Espoir Bafoussam (Revendeur)",
    phone: "+237 671 22 33 44",
    city: "Bafoussam",
    address: "Marché A, Bafoussam",
    credit_limit: 10000000,
    solde: 0
  }
];

const DEFAULT_SUPPLIERS = [
  {
    id: "FOURN-001",
    name: "ALUCAM / SOCATRAL (Laminoir Édéa)",
    phone: "+237 233 46 11 00",
    city: "Édéa / Douala",
    category: "Bobines et Tôles Aluminium"
  },
  {
    id: "FOURN-002",
    name: "CIMENCAM (LafargeHolcim Cameroun)",
    phone: "+237 233 42 12 34",
    city: "Douala",
    category: "Colles, Ciments Spéciaux"
  },
  {
    id: "FOURN-003",
    name: "Guangdong Ceramics Export Ltd (Chine)",
    phone: "+86 757 8888 9999",
    city: "Foshan, Chine",
    category: "Conteneurs Carreaux Grès Cérame"
  }
];

const DEFAULT_ACCOUNTING_ENTRIES = [
  {
    id: "ACC-001",
    numero_ecriture: "ECR-2026-0001",
    date: "2026-11-01T08:00:00.000Z",
    type: "ENTREE",
    libelle: "Apport en compte courant d'associé (Fondateur Diaspora / Europe)",
    montant: 5000000,
    montant_eur: 7622.45,
    compte: "banque_afriland",
    compte_label: "Afriland First Bank Cameroun",
    categorie: "APPORT_ASSOCIE",
    categorie_label: "Apport Associé / Capital",
    tiers: "Associé Diaspora",
    reference_piece: "VIR-EU-2026-8894",
    enregistre_par: "Associé Direction (Extérieur / Europe)",
    statut: "VALIDE",
    notes: "Fonds de roulement initial pour démarrage activité carrelage et tôles"
  },
  {
    id: "ACC-002",
    numero_ecriture: "ECR-2026-0002",
    date: "2026-11-03T10:30:00.000Z",
    type: "SORTIE",
    libelle: "Paiement loyer boutique et dépôt Ndokoti (Avance 3 mois + caution)",
    montant: 900000,
    montant_eur: 1372.04,
    compte: "banque_afriland",
    compte_label: "Afriland First Bank Cameroun",
    categorie: "LOYER_BOUTIQUE",
    categorie_label: "Loyer & Charges Locatives",
    tiers: "Bailleur SCI Ndokoti",
    reference_piece: "QUITT-LOY-001",
    enregistre_par: "Associé Direction (Cameroun / Gérant)",
    statut: "VALIDE",
    notes: "Contrat de bail commercial enregistré"
  },
  {
    id: "ACC-003",
    numero_ecriture: "ECR-2026-0003",
    date: "2026-11-05T14:15:00.000Z",
    type: "SORTIE",
    libelle: "Approvisionnement initial tôles bac alu chez ALUCAM / SOCATRAL",
    montant: 2500000,
    montant_eur: 3811.23,
    compte: "banque_afriland",
    compte_label: "Afriland First Bank Cameroun",
    categorie: "ACHAT_STOCK",
    categorie_label: "Achat Stock & Marchandises",
    tiers: "ALUCAM / SOCATRAL",
    reference_piece: "FAC-ALU-9921",
    enregistre_par: "Associé Direction (Cameroun / Gérant)",
    statut: "VALIDE",
    notes: "Tôles Bac Alu 45/100 et 50/100"
  },
  {
    id: "ACC-004",
    numero_ecriture: "ECR-2026-0004",
    date: "2026-11-10T11:00:00.000Z",
    type: "SORTIE",
    libelle: "Facture Eneo électricité boutique Ndokoti",
    montant: 45000,
    montant_eur: 68.60,
    compte: "orange_money",
    compte_label: "Orange Money",
    categorie: "ENERGIE_EAU",
    categorie_label: "Énergie & Eau (ENEO/Camwater)",
    tiers: "ENEO Cameroun",
    reference_piece: "REC-OM-ENEO-4412",
    enregistre_par: "Béatrice FOTSO",
    statut: "VALIDE",
    notes: "Paiement via Orange Money boutique"
  },
  {
    id: "ACC-005",
    numero_ecriture: "ECR-2026-0005",
    date: "2026-11-15T16:20:00.000Z",
    type: "SORTIE",
    libelle: "Manutention et déchargement camion tôles (dockers)",
    montant: 30000,
    montant_eur: 45.73,
    compte: "caisse_especes",
    compte_label: "Caisse Espèces Boutique",
    categorie: "TRANSPORT_LOGISTIQUE",
    categorie_label: "Transport, Fret & Manutention",
    tiers: "Équipe Dockers Ndokoti",
    reference_piece: "BON-MANUT-01",
    enregistre_par: "Béatrice FOTSO",
    statut: "VALIDE",
    notes: "6 dockers pour déchargement et rangement magasin"
  }
];

const DEFAULT_COMMERCIAUX = [
  {
    id: "com_1",
    name: "Jean-Pierre TCHOUA",
    phone: "+237 671 22 33 44",
    profession: "Charpentier & Couvreur BTP",
    code_promo: "TCHOUA-TOLE",
    taux_commission: 3.0,
    statut: "actif",
    notes: "Spécialiste toitures villas et hangars Bonabéri & Ndokoti",
    date_creation: "2026-11-20T10:00:00.000Z"
  },
  {
    id: "com_2",
    name: "Alain NGOUPAYOU",
    phone: "+237 699 55 66 77",
    profession: "Maître Carreleur",
    code_promo: "CARRO-ALAIN",
    taux_commission: 4.0,
    statut: "actif",
    notes: "Chantiers carrelage grand format Akwa / Bonapriso / Kotto",
    date_creation: "2026-11-20T10:00:00.000Z"
  },
  {
    id: "com_3",
    name: "Cabinet ARCHIBAT Douala",
    phone: "+237 655 88 99 00",
    profession: "Architecte & Maître d'Œuvre",
    code_promo: "ARCHIBAT-DLA",
    taux_commission: 5.0,
    statut: "actif",
    notes: "Prescription matériaux chantiers immeubles et résidences",
    date_creation: "2026-11-20T10:00:00.000Z"
  }
];

const DEFAULT_SUPPLIER_ORDERS = [
  {
    id: "CMD-FOURN-202611-001",
    supplier_id: "sup_1",
    supplier_name: "ALUCAM & SOCATRAL",
    date_commande: "2026-11-20T14:30:00.000Z",
    statut: "RECU",
    motif: "Réapprovisionnement Tôles Bac Alu 45/100 et 50/100",
    articles: [
      { product_id: "prod_tole_bac_alu_045_nat", name: "Tôle Bac Alu 45/100 Naturel", quantite: 150, prix_achat_unitaire: 3800 },
      { product_id: "prod_tole_bac_alu_050_bleu", name: "Tôle Bac Alu 50/100 Bleu Roi", quantite: 80, prix_achat_unitaire: 4600 }
    ],
    total_ht: 938000,
    livraison_prevue: "2026-11-22",
    date_reception: "2026-11-22T11:00:00.000Z",
    besoins_clients_inclus: []
  }
];

// Helper to safely load or initialize JSON files
function loadTable(filename, defaultData) {
  const filePath = path.join(DATA_DIR, filename);
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify(defaultData, null, 2), 'utf8');
    return defaultData;
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    console.error(`Error reading ${filename}, recreating default:`, err);
    fs.writeFileSync(filePath, JSON.stringify(defaultData, null, 2), 'utf8');
    return defaultData;
  }
}

function saveTable(filename, data) {
  const filePath = path.join(DATA_DIR, filename);
  const tempPath = path.join(DATA_DIR, `${filename}.tmp`);
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tempPath, filePath);
}

// Database Manager
const DB = {
  getCompany: () => loadTable('company.json', DEFAULT_COMPANY),
  saveCompany: (data) => saveTable('company.json', data),

  getUsers: () => loadTable('users.json', DEFAULT_USERS),
  saveUsers: (data) => saveTable('users.json', data),

  getCategories: () => loadTable('categories.json', DEFAULT_CATEGORIES),
  saveCategories: (data) => saveTable('categories.json', data),

  getDepots: () => loadTable('depots.json', DEFAULT_DEPOTS),
  saveDepots: (data) => saveTable('depots.json', data),

  getProducts: () => loadTable('products.json', DEFAULT_PRODUCTS),
  saveProducts: (data) => saveTable('products.json', data),

  getClients: () => loadTable('clients.json', DEFAULT_CLIENTS),
  saveClients: (data) => saveTable('clients.json', data),

  getSuppliers: () => loadTable('suppliers.json', DEFAULT_SUPPLIERS),
  saveSuppliers: (data) => saveTable('suppliers.json', data),

  getPendingSales: () => loadTable('pending_sales.json', []),
  savePendingSales: (data) => saveTable('pending_sales.json', data),

  getSales: () => loadTable('sales.json', []),
  saveSales: (data) => saveTable('sales.json', data),

  getCustomerOrders: () => loadTable('customer_orders.json', []),
  saveCustomerOrders: (data) => saveTable('customer_orders.json', data),

  getQuotes: () => loadTable('quotes.json', []),
  saveQuotes: (data) => saveTable('quotes.json', data),

  getExitOrders: () => loadTable('exit_orders.json', []),
  saveExitOrders: (data) => saveTable('exit_orders.json', data),

  getStockMovements: () => loadTable('stock_movements.json', []),
  saveStockMovements: (data) => saveTable('stock_movements.json', data),

  getCashSessions: () => loadTable('cash_sessions.json', []),
  saveCashSessions: (data) => saveTable('cash_sessions.json', data),

  getCashExpenses: () => loadTable('cash_expenses.json', []),
  saveCashExpenses: (data) => saveTable('cash_expenses.json', data),

  getAuditLogs: () => loadTable('audit_logs.json', []),
  saveAuditLogs: (data) => saveTable('audit_logs.json', data),

  getAccountingEntries: () => loadTable('accounting_entries.json', DEFAULT_ACCOUNTING_ENTRIES),
  saveAccountingEntries: (data) => saveTable('accounting_entries.json', data),

  getCommerciaux: () => loadTable('commerciaux.json', DEFAULT_COMMERCIAUX),
  saveCommerciaux: (data) => saveTable('commerciaux.json', data),

  getSupplierOrders: () => loadTable('supplier_orders.json', DEFAULT_SUPPLIER_ORDERS),
  saveSupplierOrders: (data) => saveTable('supplier_orders.json', data),

  getClientCredits: () => loadTable('client_credits.json', []),
  saveClientCredits: (data) => saveTable('client_credits.json', data),

  getSalaries: () => loadTable('salaries.json', []),
  saveSalaries: (data) => saveTable('salaries.json', data),

  // Log an audit event
  logAudit: (user, action, details, category = 'SYSTEM') => {
    const logs = DB.getAuditLogs();
    const entry = {
      id: "LOG-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
      timestamp: new Date().toISOString(),
      user_id: user ? user.id : 'system',
      user_name: user ? user.name : 'Système',
      user_role: user ? user.role : 'system',
      action: action,
      category: category,
      details: details
    };
    logs.unshift(entry);
    // Keep max 5000 audit logs
    if (logs.length > 5000) logs.pop();
    DB.saveAuditLogs(logs);
    return entry;
  }
};

// Initialize all tables on startup
DB.getCompany();
DB.getUsers();
DB.getCategories();
DB.getDepots();
DB.getProducts();
DB.getClients();
DB.getSuppliers();
DB.getPendingSales();
DB.getSales();
DB.getQuotes();
DB.getExitOrders();
DB.getStockMovements();
DB.getCashSessions();
DB.getCashExpenses();
DB.getAuditLogs();
DB.getAccountingEntries();
DB.getCommerciaux();
DB.getSupplierOrders();
DB.getClientCredits();
DB.getSalaries();

module.exports = DB;
