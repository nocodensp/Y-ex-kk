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

Toute la logique sensible (prix, stock, statuts, droits et suivi des règlements livreurs) est côté serveur, dans les migrations Supabase `0001` à `0015`. Les règles d'accès (RLS) empêchent un livreur de voir autre chose que ses colis.

## Mise en route

### 1. Supabase
1. Sur supabase.com, crée un projet (offre **Free**, région **Paris / eu-west-3**, la plus proche de Dakar).
2. Dans **SQL Editor**, exécute les fichiers de `supabase/migrations/` dans l'ordre : `0001_init.sql` à `0015_installations_notifications_clients.sql`.
   - Si `0001_init.sql` est déjà appliqué, ne le relance pas : exécute seulement les migrations suivantes qui manquent, toujours dans l'ordre.
3. **Authentication → Sign In / Providers → Email** : désactive **Confirm email**. Les membres de l'équipe sont invités par un lien à usage unique, pas besoin d'e-mail de confirmation (l'offre gratuite n'en envoie que 2 par heure).
4. **Project Settings → API** : renseigne l'URL du projet et la clé `anon` (publique) dans le fichier `.env` local.

### 2. En local
```
npm install
copy .env.example .env      (si .env n'existe pas encore, puis remplis les valeurs)
npm run dev
```
Vite affiche l'adresse locale dans le terminal (par défaut http://localhost:5173/). Ouvre `/` pour la boutique ou `/connexion` pour l'espace équipe. Le premier compte créé devient **administrateur** si les migrations sont appliquées et si la confirmation par e-mail est désactivée.

Le fichier `.env` doit contenir `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` et, si le numéro n'est pas défini dans les réglages Supabase, `VITE_SHOP_WHATSAPP` (9 chiffres, sans indicatif).

### Cache et commandes hors connexion
La PWA met en cache l'interface, les produits actifs, les zones, les réglages publics et les photos déjà consultées. Les réponses de commandes, comptes d'équipe et tableaux de bord ne sont jamais mises en cache. Les pages produit doivent avoir été ouvertes au moins une fois en ligne pour être disponibles hors connexion.

Une commande remplie sans réseau est conservée dans l'outbox locale du navigateur. Elle part dès que le réseau revient si Background Sync est disponible, sinon au retour dans l'application avec internet. Le client voit explicitement qu'elle est encore en attente ; le stock et le total sont recalculés côté serveur à l'envoi. La migration `0007_commandes_hors_ligne.sql` rend les reprises automatiques idempotentes, même si la réponse réseau initiale s'est perdue.

Cloudflare Pages sert les fichiers statiques de l'application ; les requêtes de données restent sur Supabase. Le fichier `public/_headers` configure les fichiers versionnés en cache long et l'application/service worker en revalidation pour que les nouvelles versions soient prises en compte.

### Notifications push serveur
Pour chaque projet Supabase, déploie la fonction `notify` (`supabase functions deploy notify`) et définis le secret `NOTIFY_WEBHOOK_SECRET` dans les secrets de fonctions Supabase. Utilise une valeur aléatoire longue (au moins 32 caractères). En SQL Editor, enregistre la même valeur et l'URL de la fonction dans la table privée :
```sql
insert into public.app_secrets (name, value)
values ('notify_config', jsonb_build_object(
  'url', 'https://<PROJECT_REF>.supabase.co/functions/v1/notify',
  'secret', '<SAME_SECRET_AS_NOTIFY_WEBHOOK_SECRET>'
))
on conflict (name) do update set value = excluded.value;
```
Remplace les deux valeurs entre chevrons par celles de ce projet. Sans cette configuration, l'application continue de fonctionner, mais les notifications push serveur ne partent pas.

### 3. Mise en ligne (Cloudflare Pages)
1. Cloudflare → **Workers & Pages → Create → Pages → Connect to Git** → ce dépôt.
2. Build command : `npm run build` · Output directory : `dist`
3. Variables d'environnement : aucune obligatoire (le projet Supabase et sa clé publique sont déjà dans le code). Facultatif : `VITE_SHOP_WHATSAPP`.

## Utilisation au quotidien

1. **Admin → Produits** : crée le produit, ajoute les photos (compressées automatiquement), puis **Lien** pour copier le lien Facebook, Instagram, WhatsApp ou TikTok.
2. **Admin → Équipe** : « Inviter quelqu'un », choisis le rôle (et les zones pour un livreur), envoie le lien par WhatsApp.
3. **Admin → Caisse et règlements** : chaque soir, confirme pour chaque livraison l'argent réellement remis par le livreur (explique tout écart), puis marque séparément les frais de livraison versés au livreur.
4. Chaque membre ouvre son lien, crée son accès, puis **ajoute l'application à l'écran d'accueil** de son téléphone et autorise les notifications.

## Évolutions possibles (v2)

- SMS / WhatsApp automatiques au client
- Export Excel des commandes, remises et versements
- Variantes (taille, couleur), codes promo
- Sauvegarde automatique des données (l'offre Free n'en fait pas)
