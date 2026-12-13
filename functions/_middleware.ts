// Cloudflare Pages Function — aperçu des liens (Facebook, WhatsApp, Instagram, TikTok…)
// Les réseaux ne lisent pas le JavaScript de l'application : quand ils ouvrent un lien
// /p/<produit>, on ajoute ici, côté serveur, le titre, le prix et la photo du produit
// dans les balises « Open Graph » de la page. Pour la boutique (/), on met le visuel de la marque.

interface Env { VITE_SUPABASE_URL?: string; VITE_SUPABASE_ANON_KEY?: string }
interface Ctx { request: Request; next: () => Promise<Response>; env: Env }

const SUPABASE_URL = 'https://sieacvqdlrrpbnyjdhfa.supabase.co';
const SUPABASE_KEY = 'sb_publishable_dGAkSwEFj3MuYwfYHJlQew_oSnyQ2CB'; // clé publique (lecture des produits en ligne seulement)

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fcfa = (n: number) => `${new Intl.NumberFormat('fr-FR').format(n).replace(/\s/g, ' ')} F CFA`;

interface Product { name: string; price: number; old_price: number | null; photos: string[]; description: string; flash_ends_at: string | null; flash_end_action: string;
  availability?: string; expected_note?: string; offer_buy?: number | null; offer_get?: number | null; free_delivery?: boolean; gift_text?: string }

async function product(env: Env, slug: string): Promise<Product | null> {
  const base = env.VITE_SUPABASE_URL || SUPABASE_URL;
  const key = env.VITE_SUPABASE_ANON_KEY || SUPABASE_KEY;
  const r = await fetch(`${base}/rest/v1/products?slug=eq.${encodeURIComponent(slug)}&active=eq.true&select=*&limit=1`,
    { headers: { apikey: key, Authorization: `Bearer ${key}` }, cf: { cacheTtl: 60 } } as RequestInit);
  if (!r.ok) return null;
  const rows = (await r.json()) as Product[];
  return rows[0] ?? null;
}

// Robots qui lisent les aperçus (Facebook, WhatsApp, TikTok…). Les vrais visiteurs ne déclenchent
// aucune requête à la base ici : la page leur est servie telle quelle (puis par le téléphone, hors ligne).
const PREVIEW_BOTS = /facebookexternalhit|facebot|whatsapp|twitterbot|telegrambot|slackbot|linkedinbot|discordbot|pinterest|snapchat|tiktok|bytespider|instagram|skypeuripreview|googlebot|bingbot|applebot|embedly|vkshare|redditbot|viber|signal|line\//i;

export const onRequest = async ({ request, next, env }: Ctx) => {
  const res = await next();
  if (!PREVIEW_BOTS.test(request.headers.get('user-agent') || '')) return res;
  if (!(res.headers.get('content-type') || '').includes('text/html')) return res;

  const url = new URL(request.url);
  let title = 'Yéex Ñàkk — Ventes flash à Dakar';
  let description = 'Qui tarde, perd. Ventes flash chaque jour, livraison 24 h à Dakar, paiement à la livraison.';
  let image = `${url.origin}/og-boutique.jpg`;
  let type = 'website';

  const m = url.pathname.match(/^\/p\/([a-z0-9-]+)\/?$/);
  if (m) {
    try {
      const p = await product(env, m[1]);
      if (p) {
        const ended = p.flash_ends_at && new Date(p.flash_ends_at).getTime() < Date.now();
        const price = ended && p.flash_end_action === 'prix_normal' && p.old_price ? p.old_price : p.price;
        const promo = !ended && p.old_price && p.old_price > p.price ? ` au lieu de ${fcfa(p.old_price)} (−${Math.round((1 - p.price / p.old_price) * 100)} %)` : '';
        title = `${p.name} — ${fcfa(price)}`;
        const extras = [
          p.offer_buy && p.offer_get ? `${p.offer_buy} acheté = ${p.offer_get} offert` : '',
          p.free_delivery ? 'Livraison offerte' : '',
          p.gift_text ? `Cadeau : ${p.gift_text}` : '',
        ].filter(Boolean).join(' · ');
        description = p.availability === 'bientot'
          ? `Bientôt disponible${p.expected_note ? ` (${p.expected_note})` : ''} : réserve le tien sans rien payer. ${fcfa(price)}${promo}.${extras ? ` ${extras}.` : ''} Qui tarde, perd !`
          : `${fcfa(price)}${promo}.${extras ? ` ${extras}.` : ''} Paiement à la livraison, livraison 24 h à Dakar. Qui tarde, perd !`;
        if (p.photos?.[0]) image = p.photos[0];
        type = 'product';
      }
    } catch { /* aperçu par défaut */ }
  }

  const tags = [
    ['og:site_name', 'Yéex Ñàkk'], ['og:type', type], ['og:title', title], ['og:description', description],
    ['og:url', url.origin + url.pathname], ['og:image', image], ['og:locale', 'fr_FR'],
  ].map(([p, c]) => `<meta property="${p}" content="${esc(c)}">`).join('')
    + `<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}">`
    + `<meta name="twitter:description" content="${esc(description)}"><meta name="twitter:image" content="${esc(image)}">`;

  return new HTMLRewriter()
    .on('meta[property^="og:"], meta[name^="twitter:"]', { element(e) { e.remove(); } })
    .on('title', { element(e) { e.setInnerContent(title); } })
    .on('meta[name="description"]', { element(e) { e.setAttribute('content', description); } })
    .on('head', { element(e) { e.append(tags, { html: true }); } })
    .transform(res);
};
