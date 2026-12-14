import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase, type Banner, type Product } from '../../lib/supabase';
import { fcfa } from '../../lib/format';
import { setSeo } from '../../lib/seo';
import { Countdown, FlashBadge, Icon } from '../../components/ui';
import { PublicLayout } from './PublicLayout';
import { arrivalText, offerOf } from '../../lib/price';
import { productSearchScore } from '../../lib/categories';
import { isFresh, markFresh, readCachedProducts, readLocal, replaceCachedProducts, TTL, writeLocal } from '../../lib/publicCatalogCache';
import { trackStoreEvent, trackStoreSearch } from '../../lib/storeAnalytics';
import { shopName, shopTagline, useSettings } from '../../lib/settings';

const leftOf = (p: Product) => p.stock - p.reserved;

/** La boutique. C'est le lien à mettre sur Facebook.
 *  Ordre : annonces → meilleure promo → en vedette → tous les produits → arrive bientôt. */
export default function Home() {
  const [params, setParams] = useSearchParams();
  const src = params.get('src');
  const cat = params.get('categorie') ?? '';
  const [q, setQ] = useState('');
  const [products, setProducts] = useState<Product[] | null>(null);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [loadError, setLoadError] = useState(false);
  const link = (p: Product) => `/p/${p.slug}${src ? `?src=${encodeURIComponent(src)}` : ''}`;

  useEffect(() => {
    if (cat) setSeo({ title: `${cat} à Dakar — ventes flash | ${shopName()}`, description: `${cat} à prix cassés à Dakar. Livraison en 24 h, paiement à la livraison. Qui tarde, perd !`, path: `/?categorie=${encodeURIComponent(cat)}` });
    else setSeo({ title: `${shopName()} — ${shopTagline()} · Paiement à la livraison`, description: 'Ventes flash chaque jour à Dakar : téléphones, électroménager, beauté, mode et plus à prix cassés. Livraison en 24 h, paiement à la livraison (espèces, Wave, Orange Money). Qui tarde, perd !', path: '/' });
  }, [cat]);

  useEffect(() => {
    trackStoreEvent('page_view');
    let active = true;
    const notExpired = (list: Banner[]) => list.filter((b) => !b.ends_at || new Date(b.ends_at) > new Date());
    // 1) affichage immédiat depuis le téléphone ; 2) la base n'est consultée que si les données ont vieilli
    const load = async (force = false) => {
      const cached = await readCachedProducts().catch(() => [] as Product[]);
      if (!active) return;
      if (cached.length) {
        cached.sort((a, b) => b.created_at.localeCompare(a.created_at));
        setProducts((cur) => cur ?? cached); setLoadError(false);
        if (!force && isFresh('products', TTL.products)) return;
      }
      if (!navigator.onLine) { if (!cached.length) { setLoadError(true); setProducts([]); } return; }
      const { data, error } = await supabase.from('products').select('*').eq('active', true).order('created_at', { ascending: false });
      if (!active) return;
      if (error && !data) { if (!cached.length) { setLoadError(true); setProducts([]); } return; }
      void replaceCachedProducts((data ?? []) as Product[]).then(() => markFresh('products')).catch(() => {});
      setLoadError(false); setProducts((data ?? []) as Product[]);
    };
    const loadBanners = () => {
      const saved = readLocal<Banner[]>('banners');
      if (saved) setBanners(notExpired(saved));
      if ((saved && isFresh('banners', TTL.banners)) || !navigator.onLine) return;
      supabase.from('banners').select('*').eq('active', true).order('sort_order').order('created_at', { ascending: false })
        .then(({ data, error }) => {
          if (error || !active) return;
          writeLocal('banners', data ?? []);
          setBanners(notExpired((data ?? []) as Banner[]));
        });
    };
    void load();
    loadBanners();
    const onOnline = () => { void load(true); loadBanners(); };
    // retour sur l'onglet après un moment : on rafraîchit seulement si c'est nécessaire
    const onVisible = () => { if (document.visibilityState === 'visible') { void load(); loadBanners(); } };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    // boutique laissée ouverte : stock et prix relus au plus une fois par minute, seulement si l'écran est affiché
    const tick = window.setInterval(() => { if (document.visibilityState === 'visible') { void load(); loadBanners(); } }, 60_000);
    return () => { active = false; window.clearInterval(tick); window.removeEventListener('online', onOnline); document.removeEventListener('visibilitychange', onVisible); };
  }, []);

  const now = Date.now();
  const live = useMemo(() => (products ?? []).filter((p) => !offerOf(p, now).closed), [products]); // eslint-disable-line react-hooks/exhaustive-deps

  const categories = useMemo(() => {
    const m = new Map<string, number>();
    live.forEach((p) => m.set(p.category, (m.get(p.category) ?? 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [live]);

  const filtering = Boolean(q.trim() || cat);
  const shown = useMemo(() => live
    .filter((p) => !cat || p.category === cat)
    .map((p) => ({ product: p, score: productSearchScore(p, q) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.product), [live, cat, q]);

  // recherche comptée (anonyme) une fois que le client a fini de taper
  useEffect(() => {
    if (q.trim().length < 3 || !live.length) return;
    const t = window.setTimeout(() => trackStoreSearch(q, shown.length), 1500);
    return () => window.clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  // les sections de la vitrine
  const sections = useMemo(() => {
    const ready = live.filter((p) => p.availability !== 'bientot');
    const soon = live.filter((p) => p.availability === 'bientot');
    const inStock = ready.filter((p) => leftOf(p) > 0);
    const best = [...inStock].filter((p) => offerOf(p, now).discount > 0)
      .sort((a, b) => offerOf(b, now).discount - offerOf(a, now).discount)[0] ?? null;
    const featured = inStock.filter((p) => p.featured && p.id !== best?.id);
    const taken = new Set([best?.id, ...featured.map((p) => p.id)]);
    const rest = ready.filter((p) => !taken.has(p.id)).sort((a, b) => Number(leftOf(b) > 0) - Number(leftOf(a) > 0));
    return { best, featured, rest, soon };
  }, [live]); // eslint-disable-line react-hooks/exhaustive-deps

  // la catégorie choisie reste visible dans la rangée de pastilles (téléphone)
  const chipsRef = useRef<HTMLDivElement>(null);
  const [catOpen, setCatOpen] = useState(false);
  const settings = useSettings();
  const sloganWords = settings.slogan.trim().split(/\s+/);
  const sloganEnd = sloganWords.length > 1 ? sloganWords.pop() : '';
  useEffect(() => {
    if (!catOpen) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setCatOpen(false); };
    document.addEventListener('keydown', esc);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = ''; };
  }, [catOpen]);
  useEffect(() => {
    const row = chipsRef.current; const on = row?.querySelector<HTMLElement>('.cat-chip.on');
    if (row && on) row.scrollTo({ left: on.offsetLeft - row.clientWidth / 2 + on.offsetWidth / 2, behavior: 'smooth' });
  }, [cat, categories.length]);

  function pick(c: string) {
    const next = new URLSearchParams(params);
    if (c) next.set('categorie', c); else next.delete('categorie');
    setParams(next, { replace: true });
  }

  return (
    <PublicLayout>
      {banners.length > 0 ? <BannerCarousel banners={banners} products={products ?? []} link={link} /> : (
        <section className="hero-slim">
          <div className="wrap">
            <h1>{sloganWords.join(' ')}{sloganEnd && <> <span>{sloganEnd}</span></>}</h1>
            <p>{settings.delivery_promise} · Paiement à la livraison</p>
          </div>
        </section>
      )}

      <div className="shopbar">
        <div className="wrap shop-tools" style={{ paddingBlock: 10 }}>
          <label className="search shop-search-field">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher…" aria-label="Rechercher un produit" enterKeyHint="search" type="search" />
            {q && <button type="button" className="search-clear" onClick={() => setQ('')} aria-label="Effacer la recherche">×</button>}
          </label>
          {categories.length > 0 && <>{/* téléphone : un bouton qui ouvre la liste complète des catégories */}
          <button type="button" className="cat-picker" aria-haspopup="dialog" onClick={() => setCatOpen(true)}>
            <svg className="cat-picker-ico" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
            <b>{cat || 'Catégories'}</b>
            <span className="cat-picker-count">{cat ? categories.find(([c]) => c === cat)?.[1] ?? 0 : live.length}</span>
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" /></svg>
          </button></>}
        </div>
        {categories.length > 0 && (
          <div className="wrap">
            {catOpen && createPortal(
              <div className="cat-sheet-backdrop" onClick={() => setCatOpen(false)}>
                <div className="cat-sheet" role="dialog" aria-modal="true" aria-label="Choisir une catégorie" onClick={(e) => e.stopPropagation()}>
                  <div className="cat-sheet-head"><b>Choisir une catégorie</b><button type="button" onClick={() => setCatOpen(false)} aria-label="Fermer">×</button></div>
                  <div className="cat-sheet-list">
                    {[['', live.length] as [string, number], ...categories].map(([c, n]) => (
                      <button key={c || 'tout'} type="button" className={`cat-row ${cat === c ? 'on' : ''}`} aria-pressed={cat === c} onClick={() => { pick(c); setCatOpen(false); }}>
                        <span>{c || 'Toutes les catégories'}</span><span className="cat-row-n">{n}</span>{cat === c && <span className="cat-row-check" aria-hidden="true">✓</span>}
                      </button>
                    ))}
                  </div>
                </div>
              </div>, document.body,
            )}
            <div className="cat-chips" ref={chipsRef} role="group" aria-label="Catégories">
              <button type="button" className={`cat-chip ${!cat ? 'on' : ''}`} aria-pressed={!cat} onClick={() => pick('')}>Tout <span>{live.length}</span></button>
              {categories.map(([c, n]) => (
                <button key={c} type="button" className={`cat-chip ${cat === c ? 'on' : ''}`} aria-pressed={cat === c} onClick={() => pick(cat === c ? '' : c)}>{c} <span>{n}</span></button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="wrap shop-body">
        {products === null ? <div className="empty">Chargement…</div> : loadError ? (
          <div className="empty"><b>Catalogue indisponible hors connexion</b><p>Ce catalogue n’a pas encore été chargé sur cet appareil. Connecte-toi une première fois puis réessaie.</p></div>
        ) : live.length === 0 ? (
          <div className="empty"><b>Pas de vente en cours</b><p>La prochaine vente flash arrive bientôt. Reste connecté !</p></div>
        ) : filtering ? (
          shown.length === 0 ? (
            <div className="empty"><b>Aucun produit trouvé</b><button className="btn btn-ghost btn-sm" onClick={() => { setQ(''); pick(''); }}>Voir tous les produits</button></div>
          ) : (
            <section className="shop-section">
              <div className="section-head"><h2>{cat || 'Résultats'}</h2><span className="muted small">{shown.length} produit{shown.length > 1 ? 's' : ''}</span></div>
              <div className="shopgrid">{shown.map((p) => <ProductCard key={p.id} p={p} to={link(p)} now={now} />)}</div>
            </section>
          )
        ) : (
          <>
            {sections.best && <BestDeal p={sections.best} to={link(sections.best)} now={now} />}
            {sections.featured.length > 0 && (
              <section className="shop-section">
                <div className="section-head"><h2><span className="star" aria-hidden="true">★</span> En vedette</h2><span className="muted small">Notre sélection du moment</span></div>
                <div className="shopgrid">{sections.featured.map((p) => <ProductCard key={p.id} p={p} to={link(p)} now={now} featured />)}</div>
              </section>
            )}
            {sections.rest.length > 0 && (
              <section className="shop-section">
                <div className="section-head"><h2>{sections.best || sections.featured.length ? 'Tous nos produits' : 'Nos produits'}</h2><span className="muted small">{sections.rest.length} produit{sections.rest.length > 1 ? 's' : ''}</span></div>
                <div className="shopgrid">{sections.rest.map((p) => <ProductCard key={p.id} p={p} to={link(p)} now={now} />)}</div>
              </section>
            )}
            {sections.soon.length > 0 && (
              <section className="shop-section soon-section">
                <div className="section-head"><h2><Icon name="clock" /> Arrive bientôt</h2><span className="small">Pas encore en stock : réserve le tien, on t'appelle dès l'arrivée.</span></div>
                <div className="shopgrid">{sections.soon.map((p) => <ProductCard key={p.id} p={p} to={link(p)} now={now} />)}</div>
              </section>
            )}
          </>
        )}

        <div className="trust-row">
          <div><Icon name="wallet" /><span><b>Rien à payer en ligne</b>Tu paies à la livraison : espèces, Wave ou Orange Money.</span></div>
          <div><Icon name="phone" /><span><b>On t'appelle</b>pour confirmer chaque commande avant de livrer.</span></div>
          <div><Icon name="truck" /><span><b>Livraison en 24 h</b>partout à Dakar.</span></div>
        </div>
      </div>
    </PublicLayout>
  );
}

function ProductCard({ p, to, now, featured = false }: { p: Product; to: string; now: number; featured?: boolean }) {
  const of = offerOf(p, now);
  const left = of.preorder ? 1 : leftOf(p);
  return (
    <Link to={to} onClick={() => trackStoreEvent('product_click', p.slug)}
      className={`pcard ${of.preorder ? 'soon' : ''} ${left <= 0 ? 'out' : ''} ${featured ? 'is-featured' : ''}`}>
      <div className="ph">
        {p.photos[0] ? <img src={p.photos[0]} alt={p.name} loading="lazy" /> : <span className="muted small">Photo à venir</span>}
        {of.preorder ? <span className="soon-ribbon">Arrive bientôt</span>
          : of.flashLive && left > 0 ? <span className="tl"><FlashBadge /></span>
          : featured ? <span className="tl"><span className="badge-vedette">★ Vedette</span></span> : null}
        {!of.preorder && of.discount > 0 && <span className="tr remise">−{of.discount}&nbsp;%</span>}
        {left <= 0 && <span className="out-ribbon">Épuisé</span>}
        {p.video_url && <span className="vid" aria-label="Vidéo disponible"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg> Vidéo</span>}
      </div>
      <div className="tx">
        <span className="nm">{p.name}</span>
        {of.preorder && <span className="soon-label">Prix à la réservation</span>}
        <span className="pr tab">{fcfa(of.price)}</span>
        {of.old ? <span className="old">{fcfa(of.old)}</span> : null}
        {of.badges.length > 0 && <span className="offer-tags">{of.badges.map((b) => <span key={b} className="offer-tag">{b}</span>)}</span>}
        {of.preorder
          ? <span className="soon-when"><Icon name="clock" size={14} /> {arrivalText(p)}</span>
          : <span className="st" style={{ color: left <= 0 ? 'var(--ko)' : left <= 10 ? 'var(--braise)' : 'var(--ok)' }}>{left <= 0 ? 'Épuisé' : left <= 10 ? `Plus que ${left}` : 'En stock'}</span>}
        <span className={`card-cta ${of.preorder ? 'cta-soon' : ''}`}>{of.preorder ? 'Réserver' : left <= 0 ? 'Voir le produit' : 'Commander'}</span>
      </div>
    </Link>
  );
}

function BestDeal({ p, to, now }: { p: Product; to: string; now: number }) {
  const of = offerOf(p, now);
  const left = leftOf(p);
  return (
    <section className="best-deal" aria-label="La meilleure promo du moment">
      <Link to={to} className="best-card" onClick={() => trackStoreEvent('product_click', p.slug)}>
        <div className="best-img">
          {p.photos[0] && <img src={p.photos[0]} alt={p.name} />}
          <span className="best-off">−{of.discount}&nbsp;%</span>
        </div>
        <div className="best-tx">
          <span className="best-kicker"><Icon name="bolt" size={16} /> La plus grosse promo du moment</span>
          <b className="best-name">{p.name}</b>
          <div className="best-price"><span className="tab">{fcfa(of.price)}</span>{of.old && <s className="tab">{fcfa(of.old)}</s>}</div>
          {of.old && <span className="best-save">Tu économises {fcfa(of.old - of.price)}</span>}
          {of.badges.length > 0 && <span className="offer-tags">{of.badges.map((b) => <span key={b} className="offer-tag">{b}</span>)}</span>}
          {of.flashLive && p.flash_ends_at && <div className="best-timer"><span className="small">Se termine dans</span><Countdown until={p.flash_ends_at} /></div>}
          <span className={`small best-stock ${left <= 10 ? 'low' : ''}`}>{left <= 10 ? `Plus que ${left} en stock` : 'En stock'}</span>
          <span className="btn btn-buy best-btn">J'en profite</span>
        </div>
      </Link>
    </section>
  );
}

function BannerCarousel({ banners, products, link }: { banners: Banner[]; products: Product[]; link: (p: Product) => string }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (banners.length < 2 || paused) return;
    const t = window.setInterval(() => setI((n) => (n + 1) % banners.length), 6000);
    return () => window.clearInterval(t);
  }, [banners.length, paused]);
  const b = banners[Math.min(i, banners.length - 1)];
  const product = products.find((p) => p.id === b.product_id);
  const inner = (
    <>
      <img src={b.image_url} alt={b.title || 'Annonce'} />
      {(b.title || b.subtitle || (product && b.button_text)) && (
        <div className="banner-copy">
          {b.title && <b>{b.title}</b>}
          {b.subtitle && <span>{b.subtitle}</span>}
          {product && <em>{b.button_text || 'Je découvre'} →</em>}
        </div>
      )}
    </>
  );
  return (
    <section className="promo-band" aria-label="Annonces" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="wrap">
        <div className="promo-frame">
          {product ? <Link key={b.id} to={link(product)} className="promo-slide" onClick={() => trackStoreEvent('product_click', product.slug)}>{inner}</Link>
            : <div key={b.id} className="promo-slide">{inner}</div>}
          {banners.length > 1 && (
            <>
              <button type="button" className="promo-arrow prev" onClick={() => setI((i - 1 + banners.length) % banners.length)} aria-label="Annonce précédente">‹</button>
              <button type="button" className="promo-arrow next" onClick={() => setI((i + 1) % banners.length)} aria-label="Annonce suivante">›</button>
              <div className="promo-dots">{banners.map((x, n) => <button key={x.id} type="button" className={n === i ? 'on' : ''} onClick={() => setI(n)} aria-label={`Annonce ${n + 1}`} />)}</div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
