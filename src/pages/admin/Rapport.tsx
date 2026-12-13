import { useMemo, useState } from 'react';
import { fcfa } from '../../lib/format';
import { Icon } from '../../components/ui';
import { useCostData } from '../../lib/useCosts';
import type { Order } from '../../lib/supabase';

const DAY = 86_400_000;
const monday = (d: Date) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const fmt = (d: Date) => d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

function stats(orders: Order[], from: Date, to: Date, cost: (pid: string) => number | null) {
  const list = orders.filter((o) => { const t = new Date(o.created_at).getTime(); return t >= from.getTime() && t < to.getTime(); });
  const delivered = list.filter((o) => o.status === 'livree');
  const sales = delivered.reduce((s, o) => s + o.unit_price * o.quantity, 0);
  let margin = 0; let known = true;
  for (const o of delivered) { const c = cost(o.product_id); if (c === null) known = false; else margin += o.unit_price * o.quantity - c * (o.quantity + (o.free_items ?? 0)); }
  const handled = list.filter((o) => ['confirmee', 'en_route', 'livree', 'echec', 'annulee'].includes(o.status)).length;
  const confirmed = list.filter((o) => ['confirmee', 'en_route', 'livree', 'echec'].includes(o.status)).length;
  const fails = list.filter((o) => o.status === 'echec').length;
  const byProduct = new Map<string, { name: string; qty: number; sales: number }>();
  delivered.forEach((o) => { const p = byProduct.get(o.product_id) ?? { name: o.product_name, qty: 0, sales: 0 }; p.qty += o.quantity; p.sales += o.unit_price * o.quantity; byProduct.set(o.product_id, p); });
  const bySource = new Map<string, number>();
  list.forEach((o) => bySource.set(o.source || 'direct', (bySource.get(o.source || 'direct') ?? 0) + 1));
  return {
    orders: list.length, delivered: delivered.length, sales, margin, marginKnown: known && delivered.length > 0,
    confirmRate: handled ? confirmed / handled : null, failRate: confirmed ? fails / confirmed : null,
    top: [...byProduct.values()].sort((a, b) => b.qty - a.qty).slice(0, 5),
    sources: [...bySource.entries()].sort((a, b) => b[1] - a[1]),
  };
}

/** Rapport de la semaine : chiffres clés comparés à la semaine précédente, à partager sur WhatsApp. */
export default function Rapport() {
  const { orders, costs, loaded } = useCostData();
  const [offset, setOffset] = useState(1);
  const start = useMemo(() => new Date(monday(new Date()).getTime() - offset * 7 * DAY), [offset]);
  const end = new Date(start.getTime() + 7 * DAY);
  const prevStart = new Date(start.getTime() - 7 * DAY);
  const cost = (pid: string) => { const c = costs.get(pid); return c && c.purchase_cost > 0 ? c.purchase_cost + c.extra_cost + c.ad_cost : null; };
  const cur = useMemo(() => stats(orders, start, end, cost), [orders, costs, start]); // eslint-disable-line react-hooks/exhaustive-deps
  const prev = useMemo(() => stats(orders, prevStart, start, cost), [orders, costs, start]); // eslint-disable-line react-hooks/exhaustive-deps
  const delta = (a: number, b: number) => (b ? `${a >= b ? '▲' : '▼'} ${Math.abs(Math.round(((a - b) / b) * 100))} % vs semaine d’avant` : 'pas de comparaison');
  const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)} %`);
  const label = offset === 0 ? 'Cette semaine (en cours)' : offset === 1 ? 'Semaine dernière' : `Semaine du ${fmt(start)}`;
  const share = [
    `📊 Rapport Yéex Ñàkk — semaine du ${fmt(start)} au ${fmt(new Date(end.getTime() - DAY))}`,
    `Commandes : ${cur.orders} · livrées : ${cur.delivered}`,
    `Ventes livrées : ${fcfa(cur.sales)}`,
    cur.marginKnown ? `Marge brute : ${fcfa(cur.margin)}` : '',
    `Taux de confirmation : ${pct(cur.confirmRate)} · refus à la livraison : ${pct(cur.failRate)}`,
    cur.top[0] ? `Meilleure vente : ${cur.top[0].name} (${cur.top[0].qty})` : '',
  ].filter(Boolean).join('\n');

  return (
    <>
      <div className="page-head"><div><h1>Rapport de la semaine</h1><p className="muted small">Chaque lundi à 8 h, un résumé arrive dans ta cloche. Tu peux aussi le partager sur WhatsApp.</p></div>
        <a className="btn btn-primary" href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer"><Icon name="wa" size={16} /> Partager sur WhatsApp</a></div>
      <div className="row" style={{ marginBottom: 12 }}>
        <button className="btn btn-soft btn-sm" onClick={() => setOffset(offset + 1)} aria-label="Semaine précédente">←</button>
        <b>{label}</b> <span className="muted small">du {fmt(start)} au {fmt(new Date(end.getTime() - DAY))}</span>
        <button className="btn btn-soft btn-sm" onClick={() => setOffset(Math.max(0, offset - 1))} disabled={offset === 0} aria-label="Semaine suivante">→</button>
      </div>
      {!loaded ? <div className="empty">Chargement…</div> : offset > 7 ? <div className="alert alert-warn">Le rapport couvre les 8 dernières semaines.</div> : <>
        <div className="kpis">
          <div className="kpi"><span className="l">Commandes reçues</span><span className="v">{cur.orders}</span><span className="s">{delta(cur.orders, prev.orders)}</span></div>
          <div className="kpi"><span className="l">Livrées</span><span className="v">{cur.delivered}</span><span className="s">{delta(cur.delivered, prev.delivered)}</span></div>
          <div className="kpi"><span className="l">Ventes livrées</span><span className="v">{fcfa(cur.sales)}</span><span className="s">{delta(cur.sales, prev.sales)}</span></div>
          <div className="kpi"><span className="l">Marge brute</span><span className="v">{cur.marginKnown ? fcfa(cur.margin) : '—'}</span><span className="s">{cur.marginKnown ? delta(cur.margin, prev.margin) : 'renseigne les prix d’achat (Prix et marges)'}</span></div>
          <div className="kpi"><span className="l">Taux de confirmation</span><span className="v">{pct(cur.confirmRate)}</span><span className="s">semaine d’avant : {pct(prev.confirmRate)}</span></div>
          <div className="kpi"><span className="l">Refus à la livraison</span><span className="v">{pct(cur.failRate)}</span><span className="s">semaine d’avant : {pct(prev.failRate)}</span></div>
        </div>
        <div className="grid2">
          <div className="card"><h3>Meilleures ventes</h3>
            {cur.top.length === 0 ? <p className="muted small">Aucune livraison cette semaine.</p> :
              <ol className="small">{cur.top.map((t) => <li key={t.name}><b>{t.name}</b> · {t.qty} vendu(s) · {fcfa(t.sales)}</li>)}</ol>}</div>
          <div className="card"><h3>D’où viennent les commandes</h3>
            {cur.sources.length === 0 ? <p className="muted small">Aucune commande.</p> :
              <ul className="small">{cur.sources.map(([s, n]) => <li key={s}><b>{({ fb: 'Facebook', ig: 'Instagram', tt: 'TikTok', wa: 'WhatsApp', direct: 'Direct' } as Record<string, string>)[s] ?? s}</b> : {n}</li>)}</ul>}</div>
        </div>
      </>}
    </>
  );
}
