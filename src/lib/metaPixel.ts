/**
 * Pixel Meta (Facebook / Instagram) : mesure des publicités sur la boutique publique uniquement.
 * Aucune donnée personnelle n'est envoyée (ni nom, ni téléphone, ni quartier) : seulement les
 * étapes du parcours (page vue, produit vu, commande commencée, achat) et les montants.
 * Il ne se charge que sur le vrai site (yeexnakk.com), jamais sur les pages de l'équipe.
 */

type Fbq = ((...args: unknown[]) => void) & { callMethod?: (...a: unknown[]) => void; queue: unknown[]; loaded: boolean; version: string; push: Fbq };
declare global { interface Window { fbq?: Fbq; _fbq?: Fbq } }

const PIXEL_ID = (import.meta.env.VITE_META_PIXEL_ID as string | undefined)?.trim() || '1730083612007453';
const CURRENCY = 'XOF';

function enabledHere() {
  if (!PIXEL_ID || typeof window === 'undefined') return false;
  if (import.meta.env.VITE_META_PIXEL_FORCE === '1') return true;
  const host = window.location.hostname;
  return host === 'yeexnakk.com' || host.endsWith('.yeexnakk.com');
}

let ready = false;
function load(): Fbq | null {
  if (!enabledHere()) return null;
  if (ready && window.fbq) return window.fbq;
  if (!window.fbq) {
    // extrait officiel de Meta, réécrit sans eval
    const n = function (...args: unknown[]) {
      if (n.callMethod) n.callMethod(...args); else n.queue.push(args);
    } as Fbq;
    n.push = n; n.loaded = true; n.version = '2.0'; n.queue = [];
    window.fbq = n; window._fbq = n;
    const s = document.createElement('script');
    s.async = true; s.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.appendChild(s);
  }
  window.fbq!('init', PIXEL_ID);
  ready = true;
  return window.fbq!;
}

/** Une seule fois par session pour un même identifiant (évite les doublons au rechargement). */
function once(key: string) {
  try {
    const k = `yn-pixel:${key}`;
    if (sessionStorage.getItem(k)) return false;
    sessionStorage.setItem(k, '1');
  } catch { /* stockage bloqué : on envoie quand même */ }
  return true;
}

let lastPath = '';
export function pixelPageView(path: string) {
  if (path === lastPath) return;
  lastPath = path;
  load()?.('track', 'PageView');
}

export function pixelViewContent(p: { slug: string; name: string; price: number }) {
  load()?.('track', 'ViewContent', { content_ids: [p.slug], content_name: p.name, content_type: 'product', value: p.price, currency: CURRENCY });
}

export function pixelInitiateCheckout(p: { slug: string; name: string; value: number; quantity: number }) {
  load()?.('track', 'InitiateCheckout', { content_ids: [p.slug], content_name: p.name, content_type: 'product', value: p.value, currency: CURRENCY, num_items: p.quantity });
}

/** Commande réellement enregistrée par la plateforme : c'est le signal « Achat » des campagnes Ventes. */
export function pixelPurchase(p: { ref: string; slug: string; name: string; value: number; quantity: number; preorder?: boolean }) {
  const fbq = load();
  if (!fbq || !once(`purchase:${p.ref}`)) return;
  const data = { content_ids: [p.slug], content_name: p.name, content_type: 'product', value: p.value, currency: CURRENCY, num_items: p.quantity, order_id: p.ref };
  // une réservation (produit pas encore arrivé) n'est pas un achat : elle remonte comme « Prospect »
  fbq('track', p.preorder ? 'Lead' : 'Purchase', data, { eventID: `order-${p.ref}` });
}
