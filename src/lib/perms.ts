import type { Profile, Role } from './supabase';

export type DashPerm =
  | 'tb_activite' | 'tb_argent' | 'tb_ventes' | 'tb_audience' | 'tb_installations' | 'tb_paiements' | 'tb_sources' | 'tb_stock'
  | 'tb_mes_livraisons' | 'tb_mon_argent' | 'tb_mes_gains'
  | 'tb_file_appels' | 'tb_mes_appels' | 'tb_mes_ventes';
export type Perm = 'tableau_de_bord' | 'commandes' | 'appels' | 'livraison' | 'produits' | 'seo' | 'zones' | 'equipe' | 'tendances' | 'fournisseurs' | 'analyses' | 'abonnement' | 'boutique' | 'notifs_clients' | 'credits' | DashPerm;

export type DashGroup = 'boutique' | 'livreur' | 'appels';
export const DASH_GROUPS: { key: DashGroup; label: string; help: string }[] = [
  { key: 'boutique', label: 'Vue d’ensemble de la boutique', help: 'Chiffres de toute la boutique : à réserver aux personnes de confiance.' },
  { key: 'livreur', label: 'Pour un livreur', help: 'Uniquement ses propres livraisons et son propre argent.' },
  { key: 'appels', label: 'Pour un téléconseiller', help: 'La file d’appels et ses propres résultats.' },
];

/** Ce que contient le tableau de bord, bloc par bloc : chaque bloc se donne séparément */
export const DASH_BLOCKS: { key: DashPerm; group: DashGroup; label: string; help: string; money?: boolean }[] = [
  { key: 'tb_activite', group: 'boutique', label: 'Activité du jour', help: 'Commandes reçues, à appeler, en livraison, livrées, taux de confirmation.' },
  { key: 'tb_argent', group: 'boutique', label: 'Argent encaissé', help: "Montant encaissé aujourd'hui et argent à récupérer chez chaque livreur.", money: true },
  { key: 'tb_ventes', group: 'boutique', label: 'Ventes de la semaine', help: 'Chiffre de la semaine, encaissements par jour, meilleures ventes.', money: true },
  { key: 'tb_paiements', group: 'boutique', label: 'Frais à verser aux livreurs', help: 'Ce que la boutique doit à chaque livreur.', money: true },
  { key: 'tb_audience', group: 'boutique', label: 'Audience de la boutique', help: 'Visites et produits les plus consultés.' },
  { key: 'tb_installations', group: 'boutique', label: 'Installations de l’application', help: 'Combien de personnes ont installé l’application (téléphone, iPhone, ordinateur) et acceptent les alertes.' },
  { key: 'tb_sources', group: 'boutique', label: "D'où viennent les commandes", help: 'Facebook, WhatsApp, TikTok, lien direct…' },
  { key: 'tb_stock', group: 'boutique', label: 'Stock bas', help: 'Produits bientôt épuisés.' },
  { key: 'tb_mes_livraisons', group: 'livreur', label: 'Mes livraisons', help: "Colis à livrer maintenant, en route, livrés aujourd'hui et cette semaine." },
  { key: 'tb_mon_argent', group: 'livreur', label: 'Argent à remettre', help: "Ce qu'il a encaissé aujourd'hui, ce qu'il a déjà remis et ce qu'il doit encore remettre.", money: true },
  { key: 'tb_mes_gains', group: 'livreur', label: 'Mes frais de livraison', help: "Ce qu'il a gagné aujourd'hui et cette semaine, et ce que la boutique lui doit encore.", money: true },
  { key: 'tb_file_appels', group: 'appels', label: "File d'appels", help: 'Clients à appeler, à rappeler, échecs de livraison et appels en retard.' },
  { key: 'tb_mes_appels', group: 'appels', label: 'Mes résultats du jour', help: "Commandes qu'il a confirmées ou annulées, son taux de confirmation, ses commandes livrées." },
  { key: 'tb_mes_ventes', group: 'appels', label: 'Mon chiffre confirmé', help: "Montant des commandes qu'il a confirmées et qui ont été livrées.", money: true },
];
export const ALL_DASH: DashPerm[] = DASH_BLOCKS.map((b) => b.key);

export const PERMS: { key: Perm; label: string; help: string; path: string; nav: string }[] = [
  { key: 'tableau_de_bord', label: 'Tableau de bord', help: 'Ouvre le tableau de bord. Les blocs visibles se choisissent un par un.', path: '/admin', nav: 'Tableau de bord' },
  { key: 'commandes', label: 'Toutes les commandes', help: "Voit toutes les commandes et attribue les livreurs. Donne aussi les paiements des livreurs et les clients à surveiller.", path: '/admin/commandes', nav: 'Commandes' },
  { key: 'appels', label: 'Appels clients', help: 'Rappelle les clients, confirme ou annule les commandes.', path: '/appels', nav: 'Appels' },
  { key: 'credits', label: 'Crédits clients', help: 'Note les produits donnés à crédit, les dates de paiement promises, les remboursements, et envoie les rappels.', path: '/admin/credits', nav: 'Crédits clients' },
  { key: 'livraison', label: 'Livraisons', help: 'Voit uniquement ses colis et les marque livrés et payés.', path: '/livraison', nav: 'Mes livraisons' },
  { key: 'produits', label: 'Produits et stock', help: 'Crée et modifie les produits, prix, photos et stock.', path: '/admin/produits', nav: 'Produits et stock' },
  { key: 'seo', label: 'SEO et référencement', help: 'Voit le score SEO des produits, les positions sur Google, l’autorité du site et les concurrents.', path: '/admin/seo', nav: 'SEO' },
  { key: 'zones', label: 'Zones de livraison', help: 'Modifie les quartiers et les frais de livraison.', path: '/admin/zones', nav: 'Zones' },
  { key: 'tendances', label: 'Tendances et analyse IA', help: 'Produits tendance par pays, calendrier des fêtes et saisons, recherches des clients, analyses IA.', path: '/admin/tendances', nav: 'Tendances' },
  { key: 'fournisseurs', label: 'Fournisseurs, achats et marges', help: 'Voit les prix d’achat, les fournisseurs, le stock à commander et les marges.', path: '/admin/fournisseurs', nav: 'Fournisseurs' },
  { key: 'analyses', label: 'Analyses et rapports', help: 'Rapport de la semaine et rentabilité par quartier (chiffre, marges, refus). Voit les prix d’achat pour calculer les marges.', path: '/admin/rapport', nav: 'Rapport' },
  { key: 'abonnement', label: 'Abonnement IA', help: 'Choisit la formule d’analyse IA, valide les paiements et relie le service.', path: '/admin/abonnement', nav: 'Abonnement IA' },
  { key: 'boutique', label: 'Personnaliser la boutique', help: 'Change le nom, les phrases, le logo, l’icône, les couleurs, le contact et les horaires du site.', path: '/admin/boutique', nav: 'Personnalisation' },
  { key: 'notifs_clients', label: 'Notifications clients', help: 'Écrit, programme et envoie les notifications aux clients qui ont installé l’application.', path: '/admin/notifications', nav: 'Notifications clients' },
  { key: 'equipe', label: "Gestion de l'équipe", help: 'Invite des membres et modifie leurs droits. Seul toi peux accorder ce droit.', path: '/admin/equipe', nav: 'Équipe' },
];

export const ROLE_LABEL: Record<Role, string> = { admin: 'Administrateur', agent: 'Téléconseiller', livreur: 'Livreur' };

export const ROLE_PRESET: Record<Role, Perm[]> = {
  admin: ['tableau_de_bord', ...DASH_BLOCKS.filter((b) => b.group === 'boutique').map((b) => b.key), 'commandes', 'appels', 'produits', 'seo', 'zones', 'tendances', 'fournisseurs', 'analyses', 'credits'],
  agent: ['appels', 'tableau_de_bord', 'tb_file_appels', 'tb_mes_appels', 'tb_mes_ventes'],
  livreur: ['livraison', 'tableau_de_bord', 'tb_mes_livraisons', 'tb_mon_argent', 'tb_mes_gains'],
};

/** Compte créé avec un lien, que personne n'a encore validé */
export const isPending = (p: Profile | null | undefined) => Boolean(p && !p.is_owner && !p.approved_at);

export const can = (p: Profile | null | undefined, perm: Perm) =>
  Boolean(p && p.active && (p.is_owner || (p.approved_at && p.permissions.includes(perm))));

/** Première page à laquelle la personne a accès */
export function homeFor(p: Profile | null | undefined): string {
  if (!p) return '/connexion';
  if (isPending(p) && p.active) return '/en-attente';
  // un livreur arrive sur ses livraisons, un téléconseiller sur ses appels
  if (p.role === 'livreur' && can(p, 'livraison')) return '/livraison';
  if (p.role === 'agent' && can(p, 'appels')) return '/appels';
  return PERMS.find((x) => can(p, x.key))?.path ?? '/connexion';
}

/** Menu regroupé par thème : chaque groupe s'ouvre sur ses pages (menu déroulant sur ordinateur, panneau sur téléphone). */
export type NavGroupKey = 'accueil' | 'ventes' | 'catalogue' | 'croissance' | 'reglages';
export const NAV_GROUPS: { key: NavGroupKey; label: string; icon: 'home' | 'cart' | 'box' | 'chart' | 'gear' }[] = [
  { key: 'accueil', label: 'Accueil', icon: 'home' },
  { key: 'ventes', label: 'Ventes', icon: 'cart' },
  { key: 'catalogue', label: 'Catalogue', icon: 'box' },
  { key: 'croissance', label: 'Croissance', icon: 'chart' },
  { key: 'reglages', label: 'Réglages', icon: 'gear' },
];
export const NAV_LINKS: { group: NavGroupKey; perm: Perm; path: string; label: string; help: string }[] = [
  { group: 'accueil', perm: 'tableau_de_bord', path: '/admin', label: 'Tableau de bord', help: 'Les chiffres du jour' },
  { group: 'ventes', perm: 'commandes', path: '/admin/commandes', label: 'Commandes', help: 'Toutes les commandes et les livreurs' },
  { group: 'ventes', perm: 'appels', path: '/appels', label: 'Appels', help: 'Confirmer les commandes par téléphone' },
  { group: 'ventes', perm: 'livraison', path: '/livraison', label: 'Mes livraisons', help: 'Mes colis à livrer' },
  { group: 'ventes', perm: 'commandes', path: '/admin/carte-livreurs', label: 'Carte des livreurs', help: 'Où sont les livreurs, en direct' },
  { group: 'ventes', perm: 'commandes', path: '/admin/paiements', label: 'Paiements livreurs', help: 'Frais dus et argent remis' },
  { group: 'ventes', perm: 'credits', path: '/admin/credits', label: 'Crédits clients', help: 'Qui doit payer, quand, rappels' },
  { group: 'ventes', perm: 'commandes', path: '/admin/clients', label: 'Clients à surveiller', help: 'Refus répétés, numéros bloqués' },
  { group: 'catalogue', perm: 'produits', path: '/admin/produits', label: 'Produits et stock', help: 'Fiches, prix, photos, kit pub' },
  { group: 'catalogue', perm: 'fournisseurs', path: '/admin/fournisseurs', label: 'Fournisseurs et achats', help: 'Stock à commander, achats, fournisseurs' },
  { group: 'catalogue', perm: 'fournisseurs', path: '/admin/marges', label: 'Prix et marges', help: 'Calculateur et bénéfice par produit' },
  { group: 'croissance', perm: 'tendances', path: '/admin/tendances', label: 'Tendances', help: 'Quoi vendre, quand, analyse IA' },
  { group: 'croissance', perm: 'seo', path: '/admin/seo', label: 'SEO', help: 'Référencement sur Google' },
  { group: 'croissance', perm: 'analyses', path: '/admin/rapport', label: 'Rapport de la semaine', help: 'Chiffre, marge, meilleures ventes' },
  { group: 'croissance', perm: 'analyses', path: '/admin/rentabilite', label: 'Rentabilité par quartier', help: 'Où tu gagnes, où tu perds' },
  { group: 'reglages', perm: 'zones', path: '/admin/zones', label: 'Zones de livraison', help: 'Quartiers et frais' },
  { group: 'reglages', perm: 'boutique', path: '/admin/boutique', label: 'Personnalisation', help: 'Nom, logo, couleurs, contact' },
  { group: 'reglages', perm: 'notifs_clients', path: '/admin/notifications', label: 'Notifications clients', help: 'Messages envoyés aux clients' },
  { group: 'reglages', perm: 'equipe', path: '/admin/equipe', label: 'Équipe', help: 'Membres, invitations, droits' },
  { group: 'reglages', perm: 'abonnement', path: '/admin/abonnement', label: 'Abonnement IA', help: 'Formule, paiements, connexion' },
];
