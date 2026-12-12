import type { Product } from './supabase';

export interface Offer {
  /** prix payé par le client maintenant */
  price: number;
  /** prix barré à afficher (null : pas de promo en cours) */
  old: number | null;
  /** réduction en %, 0 si aucune */
  discount: number;
  /** vente flash encore en cours (compte à rebours à afficher) */
  flashLive: boolean;
  /** plus commandable : vente flash terminée en mode « fermer » */
  closed: boolean;
  /** produit pas encore arrivé : le client réserve (précommande) */
  preorder: boolean;
  /** « Achetez X, recevez Y offerts » */
  buyGet: { buy: number; get: number } | null;
  freeDelivery: boolean;
  gift: string;
  /** libellés courts à afficher en badges */
  badges: string[];
}

/** Même règle que le serveur (place_order). */
export function offerOf(p: Product, now = Date.now()): Offer {
  const ended = Boolean(p.flash_ends_at && new Date(p.flash_ends_at).getTime() < now);
  const preorder = p.availability === 'bientot';
  const buyGet = p.offer_buy && p.offer_get ? { buy: p.offer_buy, get: p.offer_get } : null;
  const freeDelivery = Boolean(p.free_delivery);
  const gift = (p.gift_text ?? '').trim();
  const badges = [
    ...(buyGet ? [`${buyGet.buy} acheté${buyGet.buy > 1 ? 's' : ''} = ${buyGet.get} offert${buyGet.get > 1 ? 's' : ''}`] : []),
    ...(freeDelivery ? ['Livraison offerte'] : []),
    ...(gift ? [`Cadeau : ${gift}`] : []),
  ];
  const base = { preorder, buyGet, freeDelivery, gift, badges };

  if (!preorder && ended && p.flash_end_action !== 'prix_normal') {
    return { ...base, price: p.price, old: p.old_price, discount: 0, flashLive: false, closed: true };
  }
  if (ended) {
    return { ...base, price: p.old_price ?? p.price, old: null, discount: 0, flashLive: false, closed: false };
  }
  const old = p.old_price && p.old_price > p.price ? p.old_price : null;
  return {
    ...base, price: p.price, old,
    discount: old ? Math.round((1 - p.price / old) * 100) : 0,
    flashLive: Boolean(p.flash_ends_at) && !preorder, closed: false,
  };
}

/** Pièces offertes pour une quantité commandée */
export const freeItemsFor = (o: Pick<Offer, 'buyGet'>, qty: number) =>
  o.buyGet ? Math.floor(qty / o.buyGet.buy) * o.buyGet.get : 0;

/** « Arrivée prévue le 24 décembre » / « d'ici 1 à 2 semaines » */
export function arrivalText(p: Pick<Product, 'expected_date' | 'expected_note'>): string {
  const note = (p.expected_note ?? '').trim();
  if (p.expected_date) {
    const d = new Date(`${p.expected_date}T12:00:00`);
    const date = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' }).format(d);
    return note ? `Arrivée prévue le ${date} (${note})` : `Arrivée prévue le ${date}`;
  }
  return note ? `Arrivée prévue ${note}` : 'Arrivée très bientôt';
}
