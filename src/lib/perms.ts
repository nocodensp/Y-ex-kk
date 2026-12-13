import type { Profile, Role } from './supabase';

export type DashPerm = 'tb_activite' | 'tb_argent' | 'tb_ventes' | 'tb_audience' | 'tb_paiements' | 'tb_sources' | 'tb_stock';
export type Perm = 'tableau_de_bord' | 'commandes' | 'appels' | 'livraison' | 'produits' | 'zones' | 'equipe' | DashPerm;

/** Ce que contient le tableau de bord, bloc par bloc : chaque bloc se donne séparément */
export const DASH_BLOCKS: { key: DashPerm; label: string; help: string; money?: boolean }[] = [
  { key: 'tb_activite', label: 'Activité du jour', help: 'Commandes reçues, à appeler, en livraison, livrées, taux de confirmation.' },
  { key: 'tb_argent', label: 'Argent encaissé', help: "Montant encaissé aujourd'hui et argent à récupérer chez chaque livreur.", money: true },
  { key: 'tb_ventes', label: 'Ventes de la semaine', help: 'Chiffre de la semaine, encaissements par jour, meilleures ventes.', money: true },
  { key: 'tb_paiements', label: 'Frais à verser aux livreurs', help: 'Ce que la boutique doit à chaque livreur.', money: true },
  { key: 'tb_audience', label: 'Audience de la boutique', help: 'Visites et produits les plus consultés.' },
  { key: 'tb_sources', label: "D'où viennent les commandes", help: 'Facebook, WhatsApp, TikTok, lien direct…' },
  { key: 'tb_stock', label: 'Stock bas', help: 'Produits bientôt épuisés.' },
];
export const ALL_DASH: DashPerm[] = DASH_BLOCKS.map((b) => b.key);

export const PERMS: { key: Perm; label: string; help: string; path: string; nav: string }[] = [
  { key: 'tableau_de_bord', label: 'Tableau de bord', help: "Voit les chiffres du jour et l'argent chez les livreurs.", path: '/admin', nav: 'Tableau de bord' },
  { key: 'commandes', label: 'Toutes les commandes', help: "Voit toutes les commandes, leur historique, et attribue les livreurs.", path: '/admin/commandes', nav: 'Commandes' },
  { key: 'appels', label: 'Appels clients', help: 'Rappelle les clients, confirme ou annule les commandes.', path: '/appels', nav: 'Appels' },
  { key: 'livraison', label: 'Livraisons', help: 'Voit uniquement ses colis et les marque livrés et payés.', path: '/livraison', nav: 'Mes livraisons' },
  { key: 'produits', label: 'Produits et stock', help: 'Crée et modifie les produits, prix, photos et stock.', path: '/admin/produits', nav: 'Produits et stock' },
  { key: 'zones', label: 'Zones de livraison', help: 'Modifie les quartiers et les frais de livraison.', path: '/admin/zones', nav: 'Zones' },
  { key: 'equipe', label: "Gestion de l'équipe", help: 'Invite des membres et modifie leurs droits. Seul toi peux accorder ce droit.', path: '/admin/equipe', nav: 'Espace de travail' },
];

export const ROLE_LABEL: Record<Role, string> = { admin: 'Administrateur', agent: 'Téléconseiller', livreur: 'Livreur' };

export const ROLE_PRESET: Record<Role, Perm[]> = {
  admin: ['tableau_de_bord', ...ALL_DASH, 'commandes', 'appels', 'produits', 'zones'],
  agent: ['appels'],
  livreur: ['livraison'],
};

/** Compte créé avec un lien, que personne n'a encore validé */
export const isPending = (p: Profile | null | undefined) => Boolean(p && !p.is_owner && !p.approved_at);

export const can = (p: Profile | null | undefined, perm: Perm) =>
  Boolean(p && p.active && (p.is_owner || (p.approved_at && p.permissions.includes(perm))));

/** Première page à laquelle la personne a accès */
export function homeFor(p: Profile | null | undefined): string {
  if (!p) return '/connexion';
  if (isPending(p) && p.active) return '/en-attente';
  return PERMS.find((x) => can(p, x.key))?.path ?? '/connexion';
}
