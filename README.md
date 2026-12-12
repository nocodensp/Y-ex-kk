# Yéex Ñàkk — PWA de commandes

Gestion des ventes flash sans paiement en ligne : le client commande depuis un lien produit, un téléconseiller l'appelle pour confirmer, le livreur de la zone livre et encaisse.

## Ce que fait la version 1

| Espace | Adresse | Pour qui |
|---|---|---|
| Boutique | `/` et `/p/<produit>` | Clients, sans compte. Formulaire court, pop-up « Tu confirmes ta commande ? », paiement à la livraison |
| Appels | `/appels` | Téléconseillers : nouvelles commandes avec alerte sonore, Confirmée / Pas de réponse / Annuler |
| Livraison | `/livraison` | Livreurs : colis de leurs zones, montant à encaisser, Livré et payé / Échec |
| Admin | `/admin` | Tableau de bord du jour, commandes, produits et stock, équipe, zones |

Règles intégrées : numéro sénégalais vérifié, anti-doublon (même numéro et même produit en moins de 10 min), 5 commandes par numéro et par 24 h maximum, stock réservé dès la commande puis déduit à la livraison, annulation automatique après 3 appels sans réponse, historique par numéro, attribution automatique au livreur de la zone le moins chargé.

## Technique

- React 19 + Vite + TypeScript, installable sur téléphone (PWA)
- Supabase (offre Free) : base de données, comptes de l'équipe, temps réel, photos
- Hébergement : Cloudflare Pages (gratuit, usage commercial autorisé)

Toute la logique sensible (prix, stock, statuts, droits) est côté serveur, dans `supabase/migrations/0001_init.sql`. Les règles d'accès (RLS) empêchent un livreur de voir autre chose que ses colis.

## Mise en route

### 1. Supabase
1. Sur supabase.com, crée un projet (offre **Free**, région **Paris / eu-west-3**, la plus proche de Dakar).
2. **SQL Editor** → colle le contenu de `supabase/migrations/0001_init.sql` → **Run**.
3. **Authentication → Sign In / Providers → Email** : désactive **Confirm email**. Les membres de l'équipe sont invités par un lien à usage unique, pas besoin d'e-mail de confirmation (l'offre gratuite n'en envoie que 2 par heure).
4. **Project Settings → API** : note l'URL du projet et la clé `anon` (publique).

### 2. En local
```
npm install
copy .env.example .env      (puis remplis les deux valeurs)
npm run dev
```
Ouvre http://localhost:5173/connexion : le premier compte créé devient **administrateur**.

### 3. Mise en ligne (Cloudflare Pages)
1. Cloudflare → **Workers & Pages → Create → Pages → Connect to Git** → ce dépôt.
2. Build command : `npm run build` · Output directory : `dist`
3. Variables d'environnement : `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SHOP_WHATSAPP` (numéro WhatsApp de la boutique, 9 chiffres).

## Utilisation au quotidien

1. **Admin → Produits** : crée le produit, ajoute les photos (compressées automatiquement), puis **Lien** pour copier le lien Facebook, Instagram, WhatsApp ou TikTok.
2. **Admin → Équipe** : « Inviter quelqu'un », choisis le rôle (et les zones pour un livreur), envoie le lien par WhatsApp.
3. Chaque membre ouvre son lien, crée son accès, puis **ajoute l'application à l'écran d'accueil** de son téléphone et autorise les notifications.

## Prévu ensuite (v1.1 et v2)

- Notifications push même application fermée (fonction Supabase + Web Push)
- SMS / WhatsApp automatiques au client
- Remise de caisse des livreurs validée par l'admin, export Excel
- Variantes (taille, couleur), codes promo
- Sauvegarde automatique des données (l'offre Free n'en fait pas)
