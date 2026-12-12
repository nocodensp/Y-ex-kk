import type { Profile, Role } from './supabase';

export type Perm = 'tableau_de_bord' | 'commandes' | 'appels' | 'livraison' | 'produits' | 'zones' | 'equipe';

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
  admin: ['tableau_de_bord', 'commandes', 'appels', 'produits', 'zones'],
  agent: ['appels'],
  livreur: ['livraison'],
};

export const can = (p: Profile | null | undefined, perm: Perm) =>
  Boolean(p && p.active && (p.is_owner || p.permissions.includes(perm)));

/** Première page à laquelle la personne a accès */
export function homeFor(p: Profile | null | undefined): string {
  if (!p) return '/connexion';
  return PERMS.find((x) => can(p, x.key))?.path ?? '/connexion';
}
