import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, type Product } from '../../lib/supabase';
import { fcfa } from '../../lib/format';
import { FlashBadge } from '../../components/ui';
import { PublicLayout } from './PublicLayout';

export default function Home() {
  const [products, setProducts] = useState<Product[] | null>(null);
  useEffect(() => {
    supabase.from('products').select('*').eq('active', true).order('created_at', { ascending: false })
      .then(({ data }) => setProducts((data ?? []) as Product[]));
  }, []);

  const now = Date.now();
  const visible = (products ?? []).filter((p) => !(p.flash_ends_at && new Date(p.flash_ends_at).getTime() < now));

  return (
    <PublicLayout>
      <section style={{ background: 'var(--nuit)', color: '#fff' }}>
        <div className="wrap" style={{ paddingBlock: 34, display: 'grid', gap: 10 }}>
          <h1 style={{ color: '#fff', fontStyle: 'italic', fontWeight: 800, fontSize: 'clamp(30px, 7vw, 48px)' }}>
            Qui tarde, <span style={{ color: 'var(--orange)' }}>perd.</span>
          </h1>
          <p style={{ color: '#E4D7FF' }}>Ventes flash chaque jour · Livraison 24 h à Dakar · Paiement à la livraison</p>
        </div>
      </section>
      <div className="wrap" style={{ paddingBlock: 24 }}>
        {products === null ? <div className="empty">Chargement…</div> : visible.length === 0 ? (
          <div className="empty"><b>Pas de vente en cours</b><p>La prochaine vente flash arrive bientôt. Reste connecté !</p></div>
        ) : (
          <div className="grid2">
            {visible.map((p) => {
              const left = p.stock - p.reserved;
              return (
                <Link key={p.id} to={`/p/${p.slug}`} className="card" style={{ textDecoration: 'none', color: 'inherit', display: 'grid', gap: 10, padding: 0, overflow: 'hidden' }}>
                  <div style={{ aspectRatio: '4/3', background: 'var(--lavande)', position: 'relative', display: 'grid', placeItems: 'center' }}>
                    {p.photos[0] ? <img src={p.photos[0]} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : <span className="muted small">Photo à venir</span>}
                    {p.flash_ends_at && <span style={{ position: 'absolute', left: 10, top: 10 }}><FlashBadge /></span>}
                  </div>
                  <div style={{ padding: '0 14px 14px', display: 'grid', gap: 6 }}>
                    <b style={{ fontWeight: 600 }}>{p.name}</b>
                    <div className="row" style={{ alignItems: 'baseline', gap: 8 }}>
                      <span className="price" style={{ fontSize: 22 }}>{fcfa(p.price)}</span>
                      {p.old_price ? <span className="old">{fcfa(p.old_price)}</span> : null}
                    </div>
                    <span className="small" style={{ color: left > 0 ? 'var(--braise)' : 'var(--ko)', fontWeight: 600 }}>
                      {left <= 0 ? 'Épuisé' : left <= 10 ? `Plus que ${left} en stock` : 'En stock'}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </PublicLayout>
  );
}
