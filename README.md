# BATI-GESCOM Cameroun 🇨🇲
### Logiciel Intégré de Gestion Commerciale, Stocks & Sorties Dépôt (Carreaux & Tôles)
*Inspiré de WaveSoft et GESCOM (BenSoft), taillé pour le contexte camerounais et la cogestion Associé au Pays / Associé à l'Étranger.*

---

## 🏗️ 1. Présentation & Contexte du Projet

Ce logiciel a été conçu pour répondre précisément au modèle économique et aux réalités du secteur des matériaux de construction au Cameroun, notamment le démarrage sur les **Carreaux** et les **Tôles**.

### 🌍 La dualité des deux associés :
1. **L'associé à l'étranger (Diaspora / Investisseur / Supervision) :**
   - Ne pouvant être présent physiquement au magasin ou au dépôt, il dispose d'un **Tableau de Bord Exécutif en direct** avec conversion automatique **FCFA / EUR** (taux officiel BEAC 1 EUR = 655,957 FCFA).
   - Accès au **journal d'audit inviolable** : chaque vente, remise commerciale, encaissement, décaissement de caisse, et sortie physique de stock est horodatée avec l'identité de l'opérateur.
   - Suivi en temps réel de la **trésorerie réelle** ventilée par canal : Espèces vs MTN Mobile Money vs Orange Money vs Virements bancaires (Afriland / UBA / BICEC).
   - Export en 1 clic vers **Excel / CSV** des ventes, stocks et mouvements logistiques.

2. **L'associé et l'équipe au Cameroun (Terrain / Magasin / Dépôt) :**
   - Vitesse d'exécution et ergonomie inspirée de **GESCOM** : le vendeur prépare le panier au comptoir et l'envoie à la caisse en 1 clic.
   - Séparation stricte des tâches : le vendeur ne touche pas à l'argent, la caissière n'autorise pas la sortie sans règlement, le magasinier ne délivre pas la marchandise sans le bon sécurisé.

---

## 📦 2. Cœur du Système : La Gestion des Sorties & Enlèvements Dépôt (Anti-Vol)

Dans le négoce des matériaux de construction en Afrique, **80% des pertes et coulages se produisent au portail du dépôt**. Le logiciel intègre un module de sortie ultra-sécurisé :

1. **Code de Sécurité d'Enlèvement Unique (Anti-Fraude) :**
   - Dès qu'une facture est encaissée, le système génère un **Bon de Sortie (BS)** portant un **Code PIN de retrait à 6 chiffres** (ex: `308936`).
   - Le magasinier au dépôt **ne peut pas valider la sortie physique** sans saisir et vérifier ce code, garantissant que la marchandise a été payée.

2. **Gestion des Sorties Partielles & Reliquats :**
   - Un client achète souvent un volume important (ex: 200 cartons de carreaux 60x60 = 4,5 tonnes ou 80 tôles de 6 mètres) qui ne tient pas dans un seul pick-up ou tricycle.
   - Le système trace le **commandé**, le **déjà sorti**, la **quantité du chargement courant**, et le **reste à sortir**.
   - Le Bon de Sortie passe au statut `SORTIE_PARTIELLE` jusqu'à l'enlèvement complet du solde.

3. **Traçabilité des Véhicules & Chauffeurs :**
   - À chaque sortie, enregistrement obligatoire :
     * Nom du chauffeur / transporteur
     * Téléphone
     * Type de véhicule (Camion plateau, Dyna, Tricycle cargocycle, Pick-up, etc.)
     * Numéro d'immatriculation (Plaque)
     * Visa du contrôleur de cour et observation sur l'état du lot.

4. **Sorties Exceptionnelles & Déclassements :**
   - Gestion spécifique de la **casse de carreaux** au déchargement (carreaux ébréchés) et des **avaries de tôles** (plis, rayures) avec motif obligatoire et impact direct sur la valorisation comptable du stock.

---

## 📐 3. Spécificités Techniques Matériaux (Carreaux & Tôles)

### A. Carreaux & Faïence :
- **Conversion m² / Cartons automatique :**
  * Saisie de la surface nette du chantier -> Calcul automatique du nombre exact de cartons selon le format (60x60 -> 1,44 m²/ctn ; 40x40 -> 1,60 m²/ctn ; 30x60 -> 1,44 m²/ctn).
  * Application de la **marge de sécurité de coupe de +10%** recommandée au Cameroun.
  * Estimation instantanée des sacs de colle CIMENCAM (25 kg) et des sachets de croisillons nécessaires.
- **Suivi des Nuances & Bains de Cuisson :**
  * Indication obligatoire du lot de nuance (ex: `Lot W-2026-A1`) pour éviter tout mélange de teintes chez un même client.

### B. Tôles & Toiture :
- **Critères d'épaisseur camerounais :**
  * Bac Alu 45/100, 50/100 haute résistance, Tôles ondulées galvanisées 32/100.
  * Longueurs standards (2m, 3m, 6m) ou vente au mètre linéaire.
  * Couleurs locales : Bleu Nuit, Rouge Brique, Vert Forêt, Alu Naturel.
- **Calculateur de toiture intégré :**
  * Dimensions du pan de toit -> Estimation du nombre de tôles de 6m, des faîtières crantées et des vis autoforeuses à rondelle néoprène.

---

## 💰 4. Caisse, Règlements & Billetage FCFA

1. **Modes de Règlement Locaux :**
   - **Espèces** : saisie du montant reçu avec calcul automatique instantané de la monnaie à rendre (reliquat).
   - **MTN Mobile Money & Orange Money** : saisie du numéro de téléphone débiteur et de la **référence SMS / Transaction ID** pour vérification bancaire à distance.
   - **Virements Bancaires & Chèques** (Afriland First Bank, UBA, BICEC, etc.).
   - **Comptes Clients BTP** (ventes à terme avec plafond de crédit).

2. **Situation de Caisse Journalière & Clôture :**
   - Enregistrement des décaissements d'exploitation (frais de dockers/manutentionnaires pour le déchargement des conteneurs, carburant du groupe électrogène).
   - **Grille de Billetage FCFA BEAC** : pointage des coupures (10 000, 5 000, 2 000, 1 000, 500 F) et des pièces (500, 100, 50, 25 F).
   - Calcul automatique de l'écart de caisse (Excédent / Manquant).

---

## 🚀 5. Démarrage Rapide

### Prérequis :
- Node.js (v18+)

### Lancement en local :
```bash
# Aller dans le dossier du logiciel
cd gescom-cameroun

# Lancer le serveur
node server.js
```
*Le logiciel est immédiatement disponible sur :* **`http://localhost:4000`**

### Profils Utilisateurs Pré-configurés :
Le bandeau supérieur comporte un sélecteur rapide de profil pour tester l'ensemble de la chaîne :
- **Associé Direction (Extérieur / Europe)** : Supervision financière, KPIs en direct, audit log, exports.
- **Associé Direction (Cameroun / Gérant)** : Direction des opérations terrain, validation des réceptions.
- **Alain KAMGANG (Commercial / Vendeur Showroom)** : Devis, calculateur chantier, préparation des paniers.
- **Sandrine NGO BASSOM (Caissière Principale)** : Encaissement des ventes en attente, émission factures et bons de sortie.
- **Pierre ESSOMBA (Chef de Dépôt / Magasinier)** : Validation physique des chargements de camions avec code de retrait sécurisé.

---

## 🌐 6. Accès à Distance entre l'Étranger et le Cameroun

Pour permettre à l'associé basé à l'étranger d'accéder au système installé sur le poste de travail au magasin à Douala ou Yaoundé :

### Option 1 : Cloudflare Tunnel (Recommandé, Gratuit, Sécurisé)
```bash
# Installer cloudflared sur le PC magasin au Cameroun
cloudflared tunnel --url http://localhost:4000
```
*Cloudflare génère instantanément une adresse HTTPS sécurisée (ex: `https://votre-boutique-cameroun.trycloudflare.com`) accessible partout dans le monde.*

### Option 2 : Hébergement Cloud VPS (Production)
Le dossier `gescom-cameroun` est 100% autonome et léger (Node.js + base de données JSON transactionnelle intégrée avec verrous atomiques). Il peut être déployé en 5 minutes sur n'importe quel serveur VPS (Render, Railway, DigitalOcean, Hostinger, Hetzner) avec PM2 :
```bash
npm install pm2 -g
pm2 start server.js --name "bati-gescom"
```
