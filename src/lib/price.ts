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
}

/** Même règle que le serveur (place_order) : à la fin d'une promo, soit on ferme, soit on revient au prix normal. */
export function offerOf(p: Product, now = Date.now()): Offer {
  const ended = Boolean(p.flash_ends_at && new Date(p.flash_ends_at).getTime() < now);
  if (ended && p.flash_end_action !== 'prix_normal') {
    return { price: p.price, old: p.old_price, discount: 0, flashLive: false, closed: true };
  }
  if (ended) {
    return { price: p.old_price ?? p.price, old: null, discount: 0, flashLive: false, closed: false };
  }
  const old = p.old_price && p.old_price > p.price ? p.old_price : null;
  return {
    price: p.price, old,
    discount: old ? Math.round((1 - p.price / old) * 100) : 0,
    flashLive: Boolean(p.flash_ends_at), closed: false,
  };
}
