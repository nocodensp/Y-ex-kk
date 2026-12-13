import type { Order, OrderStatus } from './supabase';

const nf = new Intl.NumberFormat('fr-FR');

/** 24900 → « 24 900 F CFA » (espace insécable entre milliers) */
export const fcfa = (n: number) => `${nf.format(n).replace(/ |\s/g, ' ')} F CFA`;

/** 771234567 → « 77 123 45 67 » */
export const phone = (p: string) => p.replace(/^(\d{2})(\d{3})(\d{2})(\d{2})$/, '$1 $2 $3 $4');

/** Validation côté client, identique à la règle serveur */
export function normalizePhone(input: string): string | null {
  let d = input.replace(/\D/g, '');
  if (d.startsWith('00221')) d = d.slice(5);
  else if (d.startsWith('221') && d.length === 12) d = d.slice(3);
  return /^7[05678]\d{7}$/.test(d) ? d : null;
}

export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "à l'instant";
  const m = Math.round(s / 60);
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `il y a ${h} h`;
  return `il y a ${Math.round(h / 24)} j`;
}

export const minutesSince = (iso: string) => (Date.now() - new Date(iso).getTime()) / 60000;

export const STATUS_LABEL: Record<OrderStatus, string> = {
  precommande: 'Réservée (bientôt dispo)',
  nouvelle: 'Nouvelle',
  a_rappeler: 'À rappeler',
  confirmee: 'Confirmée',
  en_route: 'En route',
  livree: 'Livrée et payée',
  annulee: 'Annulée',
  echec: 'Échec de livraison',
};

export const PAYMENT_LABEL: Record<string, string> = {
  especes: 'Espèces',
  wave: 'Wave',
  orange_money: 'Orange Money',
  autre: 'Autre',
};

export const SOURCE_LABEL: Record<string, string> = {
  fb: 'Facebook', ig: 'Instagram', tt: 'TikTok', wa: 'WhatsApp', direct: 'Direct',
};

export function slugify(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

export function startOfToday(): string {
  const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString();
}

/** Lien WhatsApp vers un numéro sénégalais */
export const waLink = (p: string, text = '') => `https://wa.me/221${p}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
export const telLink = (p: string) => `tel:+221${p}`;

/** « Ventilateur × 2 + 2 offerts » */
export const itemsLabel = (o: Pick<Order, 'product_name' | 'quantity' | 'free_items'>) =>
  `${o.product_name} × ${o.quantity}${o.free_items > 0 ? ` + ${o.free_items} offert${o.free_items > 1 ? 's' : ''}` : ''}`;

/** Adresse officielle de la boutique : les liens partagés (produits, invitations) l'utilisent toujours, même ouverts depuis l'ancienne adresse. */
export const SITE_URL = 'https://yeexnakk.com';
export const publicOrigin = () => (/^(localhost|127\.|\[::1\])/.test(location.hostname) ? location.origin : SITE_URL);
