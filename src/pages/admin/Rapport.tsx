import { useMemo, useState } from 'react';
import { fcfa } from '../../lib/format';
import { Icon } from '../../components/ui';
import { EmptyState, Note, PageHeader, Panel, Stat, Stats } from '../../components/kit';
import { useCostData } from '../../lib/useCosts';
import type { Order } from '../../lib/supabase';
import { shopName } from '../../lib/settings';

const DAY = 86_400_000;
const monday = (d: Date) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const fmt = (d: Date) => d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
const SOURCE: Record<string, string> = { fb: 'Facebook', ig: 'Instagram', tt: 'TikTok', wa: 'WhatsApp', direct: 'Direct' };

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

/** Variation par rapport à la semaine d'avant ; `lowerIsBetter` pour les refus */
function Delta({ a, b, lowerIsBetter = false }: { a: number; b: number; lowerIsBetter?: boolean }) {
  if (!b) return <span className="delta flat">pas de comparaison</span>;
  const d = Math.round(((a - b) / b) * 100);
  if (d === 0) return <span className="delta flat">= semaine d’avant</span>;
  const good = lowerIsBetter ? d < 0 : d > 0;
  return <span className={`delta ${good ? 'up' : 'down'}`}>{d > 0 ? '▲' : '▼'} {Math.abs(d)} %</span>;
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
  const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)} %`);
  const label = offset === 0 ? 'Cette semaine (en cours)' : offset === 1 ? 'Semaine dernière' : `Il y a ${offset} semaines`;
  const share = [
    `📊 Rapport ${shopName()} — semaine du ${fmt(start)} au ${fmt(new Date(end.getTime() - DAY))}`,
    `Commandes : ${cur.orders} · livrées : ${cur.delivered}`,
    `Ventes livrées : ${fcfa(cur.sales)}`,
    cur.marginKnown ? `Marge brute : ${fcfa(cur.margin)}` : '',
    `Taux de confirmation : ${pct(cur.confirmRate)} · refus à la livraison : ${pct(cur.failRate)}`,
    cur.top[0] ? `Meilleure vente : ${cur.top[0].name} (${cur.top[0].qty})` : '',
  ].filter(Boolean).join('\n');
  const topMax = Math.max(1, ...cur.top.map((t) => t.qty));
  const srcMax = Math.max(1, ...cur.sources.map(([, n]) => n));

  return (
    <>
      <PageHeader icon="chart" title="Rapport de la semaine" subtitle="Chaque lundi à 8 h, un résumé arrive dans ta cloche. Tu peux aussi le partager sur WhatsApp."
        actions={<a className="btn btn-primary" href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer"><Icon name="wa" size={16} /> Partager sur WhatsApp</a>} />
      <div className="weeknav">
        <button onClick={() => setOffset(offset + 1)} disabled={offset >= 7} aria-label="Semaine précédente"><Icon name="back" size={18} /></button>
        <div className="weeknav-label"><b>{label}</b><small>du {fmt(start)} au {fmt(new Date(end.getTime() - DAY))}</small></div>
        <button onClick={() => setOffset(Math.max(0, offset - 1))} disabled={offset === 0} aria-label="Semaine suivante"><Icon name="chevron" size={18} /></button>
      </div>
      {!loaded ? <EmptyState icon="chart" title="Chargement…" /> : <>
        <Stats min={190}>
          <Stat label="Commandes reçues" value={cur.orders} hint={<Delta a={cur.orders} b={prev.orders} />} />
          <Stat label="Livrées" value={cur.delivered} hint={<Delta a={cur.delivered} b={prev.delivered} />} />
          <Stat label="Ventes livrées" value={fcfa(cur.sales)} tone="accent" hint={<Delta a={cur.sales} b={prev.sales} />} />
          <Stat label="Marge brute" value={cur.marginKnown ? fcfa(cur.margin) : '—'} hint={cur.marginKnown ? <Delta a={cur.margin} b={prev.margin} /> : 'renseigne les prix d’achat'} />
          <Stat label="Taux de confirmation" value={pct(cur.confirmRate)} hint={`semaine d’avant : ${pct(prev.confirmRate)}`} />
          <Stat label="Refus à la livraison" value={pct(cur.failRate)} tone={cur.failRate !== null && cur.failRate >= 0.25 ? 'ko' : undefined} hint={`semaine d’avant : ${pct(prev.failRate)}`} />
        </Stats>
        {!cur.marginKnown && cur.delivered > 0 && <Note>La marge s’affiche quand chaque produit vendu a un prix d’achat (Catalogue › Prix et marges).</Note>}
        <div className="two-col">
          <Panel icon="up" title="Meilleures ventes" subtitle="Colis livrés cette semaine.">
            {cur.top.length === 0 ? <EmptyState icon="box" title="Aucune livraison cette semaine" /> : (
              <div className="rank">{cur.top.map((t) => (
                <div key={t.name} className="rank-row">
                  <div className="rank-meta"><b>{t.name}</b><span>{t.qty} vendu{t.qty > 1 ? 's' : ''} · {fcfa(t.sales)}</span></div>
                  <div className="rank-bar"><i style={{ width: `${(t.qty / topMax) * 100}%` }} /></div>
                </div>
              ))}</div>
            )}
          </Panel>
          <Panel icon="target" title="D’où viennent les commandes" subtitle="Grâce aux liens suivis du Kit pub.">
            {cur.sources.length === 0 ? <EmptyState icon="target" title="Aucune commande cette semaine" /> : (
              <div className="rank">{cur.sources.map(([s, n]) => (
                <div key={s} className="rank-row">
                  <div className="rank-meta"><b>{SOURCE[s] ?? s}</b><span>{n} commande{n > 1 ? 's' : ''}</span></div>
                  <div className="rank-bar"><i style={{ width: `${(n / srcMax) * 100}%` }} /></div>
                </div>
              ))}</div>
            )}
          </Panel>
        </div>
      </>}
    </>
  );
}
