// Cloudflare Pages Function — référencement (Google, Bing…) et aperçus des liens (Facebook, WhatsApp…)
//
// L'application est écrite en JavaScript : sans aide, un moteur de recherche reçoit une page vide.
// Ici, côté serveur, on remplit la page AVANT de l'envoyer, pour tout le monde (visiteurs et robots,
// même contenu) :
//   • /              → titre, description, liste des produits (liens), données structurées de la boutique
//   • /?categorie=X  → page catégorie : titre, description, produits de la catégorie
//   • /p/<produit>   → titre, description, prix, photo, texte du produit, données structurées « Product »
//   • /sitemap.xml   → plan du site généré automatiquement : chaque nouveau produit y apparaît seul
// Les visiteurs qui ont déjà l'application sont servis par le téléphone (hors ligne) : rien ne passe ici.

interface Env { VITE_SUPABASE_URL?: string; VITE_SUPABASE_ANON_KEY?: string }
interface Ctx { request: Request; next: () => Promise<Response>; env: Env }

const SITE = 'https://yeexnakk.com';
const SUPABASE_URL = 'https://sieacvqdlrrpbnyjdhfa.supabase.co';
const SUPABASE_KEY = 'sb_publishable_dGAkSwEFj3MuYwfYHJlQew_oSnyQ2CB'; // clé publique (lecture des produits en ligne seulement)

interface Product {
  slug: string; name: string; description: string; usage_notes: string; category: string;
  price: number; old_price: number | null; stock: number; reserved: number; photos: string[];
  flash_ends_at: string | null; flash_end_action: string; availability: string; expected_note: string;
  offer_buy: number | null; offer_get: number | null; free_delivery: boolean; gift_text: string;
  created_at: string; updated_at?: string | null; archived_at?: string | null;
}
interface Settings { shop_name: string; whatsapp: string | null; call_phone: string | null; address: string; delivery_promise: string; facebook_url: string | null; tiktok_url: string | null }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fcfa = (n: number) => `${new Intl.NumberFormat('fr-FR').format(n).replace(/\s/g, ' ')} F CFA`;
const clean = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/[\s,;:.!?-]+\S*$/, '')}…`);
const paras = (s: string) => (s || '').split(/\n{2,}|\r\n\r\n/).map(clean).filter(Boolean);
const catUrl = (c: string) => `${SITE}/?categorie=${encodeURIComponent(c)}`;
// les balises JSON-LD ne doivent jamais pouvoir fermer le <script>
const ld = (o: unknown) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

async function rest<T>(env: Env, query: string, ttl = 60): Promise<T[] | null> {
  const base = env.VITE_SUPABASE_URL || SUPABASE_URL;
  const key = env.VITE_SUPABASE_ANON_KEY || SUPABASE_KEY;
  try {
    const r = await fetch(`${base}/rest/v1/${query}`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, cf: { cacheTtl: ttl, cacheEverything: true } } as RequestInit);
    return r.ok ? ((await r.json()) as T[]) : null;
  } catch { return null; }
}
const COLS = 'slug,name,description,usage_notes,category,price,old_price,stock,reserved,photos,flash_ends_at,flash_end_action,availability,expected_note,offer_buy,offer_get,free_delivery,gift_text,created_at,updated_at,archived_at';
const listProducts = (env: Env) => rest<Product>(env, `products?active=eq.true&archived_at=is.null&select=${COLS}&order=created_at.desc&limit=500`);
const oneProduct = (env: Env, slug: string) => rest<Product>(env, `products?slug=eq.${encodeURIComponent(slug)}&active=eq.true&archived_at=is.null&select=${COLS}&limit=1`);
const getSettings = async (env: Env) => (await rest<Settings>(env, 'settings?id=eq.1&select=shop_name,whatsapp,call_phone,address,delivery_promise,facebook_url,tiktok_url', 600))?.[0] ?? null;

/** Prix affiché et état réel (vente flash terminée, rupture, réservation). */
function state(p: Product) {
  const ended = !!p.flash_ends_at && new Date(p.flash_ends_at).getTime() < Date.now();
  const closed = ended && p.flash_end_action !== 'prix_normal';
  const price = ended && p.flash_end_action === 'prix_normal' && p.old_price ? p.old_price : p.price;
  const promo = !ended && p.old_price && p.old_price > p.price ? p.old_price : null;
  const left = Math.max(0, (p.stock ?? 0) - (p.reserved ?? 0));
  const availability = p.availability === 'bientot' ? 'PreOrder' : closed || left <= 0 ? 'SoldOut' : 'InStock';
  return { ended, closed, price, promo, left, availability };
}
const intlPhone = (s: string | null) => { const d = (s || '').replace(/\D/g, ''); return d ? `+${d.length === 9 ? `221${d}` : d}` : undefined; };

function storeLd(s: Settings | null) {
  const phone = intlPhone(s?.call_phone || s?.whatsapp || null);
  return {
    '@context': 'https://schema.org', '@type': 'OnlineStore', '@id': `${SITE}/#boutique`,
    name: s?.shop_name || 'Yéex Ñàkk', alternateName: 'Yeex Nakk', url: `${SITE}/`, logo: `${SITE}/icons/icon-512.png`, image: `${SITE}/og-boutique.jpg`,
    slogan: 'Qui tarde, perd.', description: 'Ventes flash à Dakar : produits à prix cassés, commande en 30 secondes, livraison en 24 h, paiement à la livraison.',
    address: { '@type': 'PostalAddress', addressLocality: 'Dakar', addressCountry: 'SN' },
    areaServed: { '@type': 'City', name: 'Dakar' }, currenciesAccepted: 'XOF', paymentAccepted: 'Espèces, Wave, Orange Money',
    ...(phone ? { telephone: phone, contactPoint: { '@type': 'ContactPoint', telephone: phone, contactType: 'customer service', areaServed: 'SN', availableLanguage: ['fr', 'wo'] } } : {}),
    sameAs: [s?.facebook_url, s?.tiktok_url, s?.whatsapp ? `https://wa.me/${intlPhone(s.whatsapp)?.slice(1)}` : null].filter(Boolean),
  };
}

function productLd(p: Product, url: string) {
  const st = state(p);
  const until = p.flash_ends_at && !st.ended ? p.flash_ends_at.slice(0, 10) : undefined;
  const desc = clean(`${p.description} ${p.usage_notes}`) || `${p.name} à ${fcfa(st.price)}, livré à Dakar en 24 h, paiement à la livraison.`;
  return {
    '@context': 'https://schema.org', '@type': 'Product', '@id': `${url}#produit`,
    name: p.name, description: cut(desc, 5000), sku: p.slug, category: p.category || undefined,
    image: p.photos?.length ? p.photos : [`${SITE}/og-boutique.jpg`],
    offers: {
      '@type': 'Offer', url, priceCurrency: 'XOF', price: st.price, ...(until ? { priceValidUntil: until } : {}),
      availability: `https://schema.org/${st.availability}`, itemCondition: 'https://schema.org/NewCondition',
      seller: { '@id': `${SITE}/#boutique` },
      shippingDetails: {
        '@type': 'OfferShippingDetails',
        shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'SN', addressRegion: 'Dakar' },
        deliveryTime: { '@type': 'ShippingDeliveryTime',
          handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 1, unitCode: 'DAY' },
          transitTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 1, unitCode: 'DAY' } },
      },
    },
  };
}

const crumbs = (items: [string, string][]) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })),
});

/** Carte produit lisible sans JavaScript (remplacée par l'application dès son chargement). */
const card = (p: Product) => {
  const st = state(p);
  return `<li><a href="/p/${esc(p.slug)}">${p.photos?.[0] ? `<img src="${esc(p.photos[0])}" alt="${esc(p.name)}" width="160" height="160" loading="lazy">` : ''}<strong>${esc(p.name)}</strong> — ${fcfa(st.price)}${st.promo ? ` <s>${fcfa(st.promo)}</s>` : ''}${p.availability === 'bientot' ? ' (bientôt disponible)' : ''}</a></li>`;
};
const PRE_CSS = '<style>.seo-pre{max-width:1000px;margin:0 auto;padding:16px;font-family:system-ui,sans-serif;color:#2A0545}.seo-pre ul{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px}.seo-pre img{max-width:100%;height:auto;display:block;border-radius:12px}.seo-pre a{color:inherit}</style>';

function sitemap(products: Product[]) {
  const cats = [...new Set(products.map((p) => clean(p.category)).filter(Boolean))];
  const last = products.reduce((m, p) => ((p.updated_at || p.created_at) > m ? (p.updated_at || p.created_at) : m), '2026-01-01');
  const urls = [
    `<url><loc>${SITE}/</loc><lastmod>${last.slice(0, 10)}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>`,
    ...cats.map((c) => `<url><loc>${esc(catUrl(c))}</loc><lastmod>${last.slice(0, 10)}</lastmod><changefreq>daily</changefreq><priority>0.7</priority></url>`),
    ...products.map((p) => `<url><loc>${SITE}/p/${esc(p.slug)}</loc><lastmod>${(p.updated_at || p.created_at).slice(0, 10)}</lastmod><changefreq>daily</changefreq><priority>0.9</priority>${
      (p.photos || []).slice(0, 5).map((src) => `<image:image><image:loc>${esc(src)}</image:loc></image:image>`).join('')}</url>`),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join('\n')}\n</urlset>\n`;
}

interface Page { title: string; description: string; canonical: string; image: string; type: string; robots: string; head: string; body: string; status?: number }

export const onRequest = async ({ request, next, env }: Ctx) => {
  const url = new URL(request.url);

  // www.yeexnakk.com → yeexnakk.com (une seule adresse pour Google)
  if (url.hostname === 'www.yeexnakk.com') return Response.redirect(`${SITE}${url.pathname}${url.search}`, 301);

  if (url.pathname === '/sitemap.xml') {
    const products = await listProducts(env);
    if (!products) return new Response('Plan du site momentanément indisponible', { status: 503, headers: { 'Retry-After': '300' } });
    return new Response(sitemap(products), { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=900' } });
  }

  const res = await next();
  if (!(res.headers.get('content-type') || '').includes('text/html')) return res;

  const settings = await getSettings(env);
  const promise = settings?.delivery_promise || 'Livraison en 24 h à Dakar';
  let page: Page = {
    title: 'Yéex Ñàkk — Ventes flash à Dakar · Paiement à la livraison',
    description: `Ventes flash chaque jour à Dakar : téléphones, électroménager, beauté, mode et plus à prix cassés. ${promise}, paiement à la livraison (espèces, Wave, Orange Money). Qui tarde, perd !`,
    canonical: `${SITE}/`, image: `${SITE}/og-boutique.jpg`, type: 'website', robots: 'index, follow, max-image-preview:large', head: '', body: '',
  };

  const m = url.pathname.match(/^\/p\/([a-z0-9-]+)\/?$/);
  if (m) {
    const rows = await oneProduct(env, m[1]);
    const p = rows?.[0];
    if (rows && !p) {
      // produit retiré ou inexistant : vraie page 404 (Google le retire de ses résultats)
      page = { ...page, title: 'Produit introuvable — Yéex Ñàkk', description: 'Ce produit n’est plus disponible. Découvre les ventes flash du moment sur Yéex Ñàkk.', robots: 'noindex, follow', canonical: `${SITE}${url.pathname}`, status: 404 };
    } else if (p) {
      const st = state(p);
      const canonical = `${SITE}/p/${p.slug}`;
      const pct = st.promo ? Math.round((1 - st.price / st.promo) * 100) : 0;
      const extras = [
        p.offer_buy && p.offer_get ? `${p.offer_buy} acheté = ${p.offer_get} offert` : '',
        p.free_delivery ? 'livraison offerte' : '', p.gift_text ? `cadeau : ${p.gift_text}` : '',
      ].filter(Boolean).join(', ');
      const lead0 = cut(clean(p.description), 90);
      const lead = lead0 && !/[.!?…]$/.test(lead0) ? `${lead0}.` : lead0;
      page = {
        ...page, canonical, type: 'product', image: p.photos?.[0] || page.image,
        title: `${p.name} à ${fcfa(st.price)}${pct ? ` (−${pct} %)` : ''} — Dakar | Yéex Ñàkk`,
        description: cut(p.availability === 'bientot'
          ? `${p.name} bientôt disponible à Dakar : réserve le tien sans rien payer. ${fcfa(st.price)}. ${lead}`
          : `${p.name} à ${fcfa(st.price)}${st.promo ? ` au lieu de ${fcfa(st.promo)}` : ''}${extras ? ` (${extras})` : ''}. ${lead ? `${lead} ` : ''}${promise}, paiement à la livraison.`, 160),
        head: ld(productLd(p, canonical)) + ld(crumbs([['Boutique', `${SITE}/`], ...(p.category ? [[p.category, catUrl(p.category)] as [string, string]] : []), [p.name, canonical]])),
        body: `${PRE_CSS}<main class="seo-pre"><nav><a href="/">Yéex Ñàkk</a>${p.category ? ` › <a href="/?categorie=${encodeURIComponent(p.category)}">${esc(p.category)}</a>` : ''}</nav>`
          + `<h1>${esc(p.name)}</h1>${(p.photos || []).slice(0, 4).map((src, i) => `<img src="${esc(src)}" alt="${esc(i ? `${p.name} — photo ${i + 1}` : p.name)}" width="480" height="480"${i ? ' loading="lazy"' : ''}>`).join('')}`
          + `<p><strong>${fcfa(st.price)}</strong>${st.promo ? ` au lieu de <s>${fcfa(st.promo)}</s> (−${pct} %)` : ''}${extras ? ` · ${esc(extras)}` : ''}</p>`
          + `<p>${p.availability === 'bientot' ? `Bientôt disponible${p.expected_note ? ` (${esc(p.expected_note)})` : ''} : réserve le tien, on t’appelle dès l’arrivée.` : st.availability === 'SoldOut' ? 'Vente terminée.' : 'En stock.'} ${esc(promise)}. Paiement à la livraison : espèces, Wave ou Orange Money.</p>`
          + `${paras(p.description).length ? `<h2>Description</h2>${paras(p.description).map((t) => `<p>${esc(t)}</p>`).join('')}` : ''}`
          + `${paras(p.usage_notes).length ? `<h2>Comment l’utiliser</h2>${paras(p.usage_notes).map((t) => `<p>${esc(t)}</p>`).join('')}` : ''}</main>`,
      };
    }
  } else if (url.pathname === '/') {
    const all = await listProducts(env);
    const cat = clean(url.searchParams.get('categorie') || '');
    if (cat) {
      const list = (all || []).filter((p) => clean(p.category).toLowerCase() === cat.toLowerCase());
      const name = list[0]?.category || cat;
      page = {
        ...page, canonical: catUrl(name), robots: list.length || !all ? page.robots : 'noindex, follow',
        title: `${name} à Dakar — ventes flash | Yéex Ñàkk`,
        description: cut(`${name} à prix cassés à Dakar${list.length ? ` : ${list.slice(0, 3).map((p) => p.name).join(', ')}` : ''}. ${promise}, paiement à la livraison. Qui tarde, perd !`, 160),
        head: ld(crumbs([['Boutique', `${SITE}/`], [name, catUrl(name)]]))
          + ld({ '@context': 'https://schema.org', '@type': 'ItemList', name, itemListElement: list.slice(0, 50).map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/p/${p.slug}`, name: p.name })) }),
        body: `${PRE_CSS}<main class="seo-pre"><nav><a href="/">Yéex Ñàkk</a> › ${esc(name)}</nav><h1>${esc(name)} à Dakar</h1><p>${esc(promise)}, paiement à la livraison.</p><ul>${list.map(card).join('')}</ul></main>`,
      };
    } else {
      const list = all || [];
      const cats = [...new Set(list.map((p) => clean(p.category)).filter(Boolean))];
      page = {
        ...page,
        head: ld(storeLd(settings)) + ld({ '@context': 'https://schema.org', '@type': 'WebSite', '@id': `${SITE}/#site`, name: 'Yéex Ñàkk', alternateName: 'Yeex Nakk', url: `${SITE}/`, inLanguage: 'fr-SN', publisher: { '@id': `${SITE}/#boutique` } })
          + (list.length ? ld({ '@context': 'https://schema.org', '@type': 'ItemList', name: 'Ventes flash du moment', itemListElement: list.slice(0, 50).map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/p/${p.slug}`, name: p.name })) }) : ''),
        body: `${PRE_CSS}<main class="seo-pre"><h1>Yéex Ñàkk — ventes flash à Dakar</h1><p>Qui tarde, perd. Chaque jour, des produits à prix cassés. ${esc(promise)}, paiement à la livraison : espèces, Wave ou Orange Money.</p>`
          + `${cats.length ? `<nav><h2>Catégories</h2>${cats.map((c) => `<a href="/?categorie=${encodeURIComponent(c)}">${esc(c)}</a>`).join(' · ')}</nav>` : ''}`
          + `${list.length ? `<h2>Ventes flash du moment</h2><ul>${list.map(card).join('')}</ul>` : ''}</main>`,
      };
    }
  } else {
    return res;
  }

  const tags = [
    ['og:site_name', 'Yéex Ñàkk'], ['og:type', page.type], ['og:title', page.title], ['og:description', page.description],
    ['og:url', page.canonical], ['og:image', page.image], ['og:locale', 'fr_FR'],
  ].map(([p, c]) => `<meta property="${p}" content="${esc(c)}">`).join('')
    + `<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(page.title)}">`
    + `<meta name="twitter:description" content="${esc(page.description)}"><meta name="twitter:image" content="${esc(page.image)}">`
    + `<link rel="canonical" href="${esc(page.canonical)}"><meta name="robots" content="${page.robots}">` + page.head;

  let rw = new HTMLRewriter()
    .on('meta[property^="og:"], meta[name^="twitter:"], link[rel="canonical"], meta[name="robots"]', { element(e) { e.remove(); } })
    .on('title', { element(e) { e.setInnerContent(page.title); } })
    .on('meta[name="description"]', { element(e) { e.setAttribute('content', page.description); } })
    .on('head', { element(e) { e.append(tags, { html: true }); } });
  if (page.body) rw = rw.on('#root', { element(e) { e.setInnerContent(page.body, { html: true }); } });
  const out = rw.transform(res);
  if (!page.status) return out;
  return new Response(out.body, { status: page.status, headers: out.headers });
};
