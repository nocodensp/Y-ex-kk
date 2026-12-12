import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, type Order, type Product, type Profile } from '../../lib/supabase';
import { useOrders } from '../../lib/useOrders';
import { fcfa, SOURCE_LABEL, startOfToday } from '../../lib/format';
import { Spinner } from '../../components/ui';

export default function Dashboard() {
  const today = startOfToday();
  const { orders, loading } = useOrders({
    build: (q) => q.gte('created_at', today).order('created_at', { ascending: false }),
    alertWhen: (o, prev) => (!prev ? `Nouvelle commande : ${o.customer_name} — ${o.product_name}` : null),
    deps: [today],
  });
  const delivered = useOrders({ build: (q) => q.eq('status', 'livree').gte('delivered_at', today), deps: [today] });
  const [products, setProducts] = useState<Product[]>([]);
  const [drivers, setDrivers] = useState<Profile[]>([]);
  useEffect(() => {
    supabase.from('products').select('*').eq('active', true).then(({ data }) => setProducts((data ?? []) as Product[]));
    supabase.from('profiles').select('*').then(({ data }) => setDrivers((data ?? []) as Profile[]));
  }, []);

  const s = useMemo(() => {
    const count = (st: string[]) => orders.filter((o) => st.includes(o.status)).length;
    const handled = orders.filter((o) => !['nouvelle', 'a_rappeler'].includes(o.status));
    const confirmed = orders.filter((o) => ['confirmee', 'en_route', 'livree', 'echec'].includes(o.status) || o.confirmed_at);
    const bySource: Record<string, number> = {};
    const byProduct: Record<string, number> = {};
    orders.forEach((o) => {
      bySource[o.source] = (bySource[o.source] ?? 0) + 1;
      if (o.status !== 'annulee') byProduct[o.product_name] = (byProduct[o.product_name] ?? 0) + o.quantity;
    });
    return {
      received: orders.length,
      toCall: count(['nouvelle', 'a_rappeler', 'echec']),
      inDelivery: count(['confirmee', 'en_route']),
      cancelled: count(['annulee']),
      confirmRate: handled.length ? Math.round((confirmed.length / handled.length) * 100) : null,
      revenue: delivered.orders.reduce((t, o) => t + o.total, 0),
      deliveredCount: delivered.orders.length,
      bySource: Object.entries(bySource).sort((a, b) => b[1] - a[1]),
      byProduct: Object.entries(byProduct).sort((a, b) => b[1] - a[1]).slice(0, 5),
      unassigned: orders.filter((o: Order) => o.status === 'confirmee' && !o.driver_id).length,
    };
  }, [orders, delivered.orders]);

  const cashByDriver = drivers.map((d) => {
    const rows = delivered.orders.filter((o) => o.driver_id === d.id);
    const due = rows.filter((o) => !o.cash_remitted_at);
    const returned = rows.filter((o) => o.cash_remitted_at);
    return { d, total: due.reduce((t, o) => t + o.total, 0), n: due.length,
      returned: returned.reduce((t, o) => t + (o.cash_remitted_amount ?? 0), 0) };
  }).filter((x) => x.n > 0 || x.returned > 0);
  const feesByDriver = drivers.map((d) => {
    const rows = delivered.orders.filter((o) => o.driver_id === d.id);
    return { d, total: rows.filter((o) => !o.driver_fee_paid_at).reduce((sum, o) => sum + o.delivery_fee, 0), n: rows.filter((o) => !o.driver_fee_paid_at).length };
  }).filter((x) => x.n > 0);
  const lowStock = products.filter((p) => p.stock - p.reserved <= p.low_stock_alert);

  if (loading) return <Spinner />;
  return (
    <>
      <div className="page-head">
        <div><h1>Aujourd'hui</h1><p className="muted small">Mis à jour en direct.</p></div>
        <Link className="btn btn-buy btn-sm" to="/admin/produits">+ Nouveau produit</Link>
      </div>
      <div className="kpis">
        <div className="kpi"><span className="l">Commandes reçues</span><span className="v">{s.received}</span><span className="s">{s.cancelled} annulée{s.cancelled > 1 ? 's' : ''}</span></div>
        <div className="kpi"><span className="l">À appeler</span><span className="v" style={{ color: s.toCall ? 'var(--braise)' : undefined }}>{s.toCall}</span><span className="s"><Link to="/appels">Ouvrir les appels</Link></span></div>
        <div className="kpi"><span className="l">En livraison</span><span className="v">{s.inDelivery}</span><span className="s">{s.unassigned ? <span style={{ color: 'var(--ko)' }}>{s.unassigned} sans livreur</span> : 'tous attribués'}</span></div>
        <div className="kpi"><span className="l">Livrées et payées</span><span className="v">{s.deliveredCount}</span><span className="s">aujourd'hui</span></div>
        <div className="kpi"><span className="l">Encaissé</span><span className="v" style={{ fontSize: 22 }}>{fcfa(s.revenue)}</span><span className="s">chez les livreurs</span></div>
        <div className="kpi"><span className="l">Taux de confirmation</span><span className="v">{s.confirmRate === null ? '—' : `${s.confirmRate} %`}</span><span className="s">des commandes traitées</span></div>
      </div>

      <div className="grid2">
        <div className="card stack">
          <h2 style={{ fontSize: 17 }}>Argent à récupérer</h2>
          {cashByDriver.length === 0 ? <p className="muted small">Aucune livraison encaissée aujourd'hui.</p> : cashByDriver.map(({ d, total, n, returned }) => (
            <div key={d.id} className="row" style={{ justifyContent: 'space-between' }}>
              <span>{d.full_name} <span className="muted small">({n} livraison{n > 1 ? 's' : ''} à remettre · {fcfa(returned)} déjà remis)</span></span>
              <b className="tab">{fcfa(total)}</b>
            </div>
          ))}
        </div>
        <div className="card stack">
          <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ fontSize: 17 }}>À verser aux livreurs</h2><Link className="small" to="/admin/paiements">Détail et règlements</Link></div>
          {feesByDriver.length === 0 ? <p className="muted small">Aucun frais de livraison en attente aujourd'hui.</p> : feesByDriver.map(({ d, total, n }) => (
            <div key={d.id} className="row" style={{ justifyContent: 'space-between' }}><span>{d.full_name} <span className="muted small">({n} non réglée{n > 1 ? 's' : ''})</span></span><b className="tab">{fcfa(total)}</b></div>
          ))}
        </div>
        <div className="card stack">
          <h2 style={{ fontSize: 17 }}>D'où viennent les commandes</h2>
          {s.bySource.length === 0 ? <p className="muted small">Pas encore de commande aujourd'hui.</p> : s.bySource.map(([src, n]) => (
            <div key={src} className="stack" style={{ gap: 4 }}>
              <div className="row small" style={{ justifyContent: 'space-between' }}><span>{SOURCE_LABEL[src] ?? src}</span><b>{n}</b></div>
              <div className="rail" style={{ background: 'var(--lavande)' }}><i style={{ width: `${(n / s.received) * 100}%`, background: 'var(--violet)' }} /></div>
            </div>
          ))}
        </div>
        <div className="card stack">
          <h2 style={{ fontSize: 17 }}>Produits les plus commandés</h2>
          {s.byProduct.length === 0 ? <p className="muted small">—</p> : s.byProduct.map(([name, q]) => (
            <div key={name} className="row small" style={{ justifyContent: 'space-between' }}><span>{name}</span><b>{q} pièce{q > 1 ? 's' : ''}</b></div>
          ))}
        </div>
        <div className="card stack">
          <h2 style={{ fontSize: 17 }}>Stock bas</h2>
          {lowStock.length === 0 ? <p className="muted small">Tous les produits ont du stock.</p> : lowStock.map((p) => (
            <div key={p.id} className="row small" style={{ justifyContent: 'space-between' }}>
              <span>{p.name}</span><b style={{ color: 'var(--ko)' }}>{Math.max(0, p.stock - p.reserved)} dispo</b>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
