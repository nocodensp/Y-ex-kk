import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase, type Product } from '../../lib/supabase';
import { fcfa } from '../../lib/format';
import { FlashBadge, Icon } from '../../components/ui';
import { PublicLayout } from './PublicLayout';

/** La boutique : tous les produits en ligne, filtrables par catégorie. C'est le lien à mettre sur Facebook. */
export default function Home() {
  const [params, setParams] = useSearchParams();
  const src = params.get('src');
  const cat = params.get('categorie') ?? '';
  const [q, setQ] = useState('');
  const [products, setProducts] = useState<Product[] | null>(null);

  useEffect(() => {
    document.title = 'Yéex Ñàkk — Ventes flash à Dakar';
    supabase.from('products').select('*').eq('active', true).order('created_at', { ascending: false })
      .then(({ data }) => setProducts((data ?? []) as Product[]));
  }, []);

  const now = Date.now();
  const live = useMemo(() => (products ?? [])
    .filter((p) => !(p.flash_ends_at && new Date(p.flash_ends_at).getTime() < now))
    // produits disponibles d'abord, épuisés à la fin
    .sort((a, b) => Number(b.stock - b.reserved > 0) - Number(a.stock - a.reserved > 0)), [products]); // eslint-disable-line react-hooks/exhaustive-deps

  const categories = useMemo(() => {
    const m = new Map<string, number>();
    live.forEach((p) => m.set(p.category, (m.get(p.category) ?? 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [live]);

  const needle = q.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const shown = live.filter((p) => (!cat || p.category === cat)
    && (!needle || `${p.name} ${p.category}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(needle)));

  function pick(c: string) {
    const next = new URLSearchParams(params);
    if (c) next.set('categorie', c); else next.delete('categorie');
    setParams(next, { replace: true });
  }

  return (
    <PublicLayout>
      <section style={{ background: 'var(--nuit)', color: '#fff' }}>
        <div className="wrap" style={{ paddingBlock: '26px 22px', display: 'grid', gap: 8 }}>
          <h1 style={{ color: '#fff', fontStyle: 'italic', fontWeight: 800, fontSize: 'clamp(28px, 7vw, 44px)' }}>
            Qui tarde, <span style={{ color: 'var(--orange)' }}>perd.</span>
          </h1>
          <p style={{ color: '#E4D7FF', fontSize: 14.5 }}>Ventes flash chaque jour · Livraison 24 h à Dakar · Paiement à la livraison</p>
        </div>
      </section>

      <div className="shopbar">
        <div className="wrap stack" style={{ gap: 10, paddingBlock: 12 }}>
          <label className="search">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un produit" aria-label="Rechercher un produit" />
          </label>
          {categories.length > 1 && (
            <div className="cats" role="tablist" aria-label="Catégories">
              <button role="tab" aria-selected={!cat} className={`chip ${!cat ? 'on' : ''}`} onClick={() => pick('')}>Tout <span className="n">{live.length}</span></button>
              {categories.map(([c, n]) => (
                <button key={c} role="tab" aria-selected={cat === c} className={`chip ${cat === c ? 'on' : ''}`} onClick={() => pick(c)}>{c} <span className="n">{n}</span></button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="wrap" style={{ paddingBlock: '16px 40px' }}>
        {products === null ? <div className="empty">Chargement…</div> : live.length === 0 ? (
          <div className="empty"><b>Pas de vente en cours</b><p>La prochaine vente flash arrive bientôt. Reste connecté !</p></div>
        ) : shown.length === 0 ? (
          <div className="empty"><b>Aucun produit trouvé</b><button className="btn btn-ghost btn-sm" onClick={() => { setQ(''); pick(''); }}>Voir tous les produits</button></div>
        ) : (
          <div className="shopgrid">
            {shown.map((p) => {
              const left = p.stock - p.reserved;
              const off = p.old_price && p.old_price > p.price ? Math.round((1 - p.price / p.old_price) * 100) : 0;
              return (
                <Link key={p.id} to={`/p/${p.slug}${src ? `?src=${encodeURIComponent(src)}` : ''}`} className={`pcard ${left <= 0 ? 'out' : ''}`}>
                  <div className="ph">
                    {p.photos[0] ? <img src={p.photos[0]} alt="" loading="lazy" /> : <span className="muted small">Photo à venir</span>}
                    {p.flash_ends_at && left > 0 && <span className="tl"><FlashBadge /></span>}
                    {off > 0 && <span className="tr remise">−{off}&nbsp;%</span>}
                    {p.video_url && <span className="vid" aria-label="Vidéo disponible"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg> Vidéo</span>}
                  </div>
                  <div className="tx">
                    <span className="nm">{p.name}</span>
                    <span className="pr tab">{fcfa(p.price)}</span>
                    {p.old_price ? <span className="old">{fcfa(p.old_price)}</span> : null}
                    <span className="st" style={{ color: left <= 0 ? 'var(--ko)' : left <= 10 ? 'var(--braise)' : 'var(--ok)' }}>
                      {left <= 0 ? 'Épuisé' : left <= 10 ? `Plus que ${left}` : 'En stock'}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
        <div className="trust" style={{ marginTop: 28, padding: 16, background: '#fff', borderRadius: 'var(--r-lg)' }}>
          <div><Icon name="wallet" /><span><b>Rien à payer en ligne.</b> Tu paies à la livraison : espèces, Wave ou Orange Money.</span></div>
          <div><Icon name="phone" /><span>On t'appelle pour confirmer chaque commande.</span></div>
          <div><Icon name="truck" /><span>Livraison en 24 h à Dakar.</span></div>
        </div>
      </div>
    </PublicLayout>
  );
}
