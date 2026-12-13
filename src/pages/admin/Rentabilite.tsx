import { useMemo, useState } from 'react';
import { fcfa } from '../../lib/format';
import { EmptyState, PageHeader, Panel, Stat, Stats } from '../../components/kit';
import { useCostData } from '../../lib/useCosts';

/** Rentabilité par quartier : ventes, refus et marge, pour savoir où pousser la pub et où être prudent. */
export default function Rentabilite() {
  const { orders, costs, loaded } = useCostData();
  const [loss, setLoss] = useState('1000');
  const rows = useMemo(() => {
    const m = new Map<string, { zone: string; orders: number; delivered: number; fails: number; cancels: number; sales: number; margin: number; known: boolean }>();
    for (const o of orders) {
      const z = m.get(o.zone_label || '—') ?? { zone: o.zone_label || '—', orders: 0, delivered: 0, fails: 0, cancels: 0, sales: 0, margin: 0, known: true };
      z.orders++;
      if (o.status === 'echec') z.fails++;
      if (o.status === 'annulee') z.cancels++;
      if (o.status === 'livree') {
        z.delivered++; z.sales += o.unit_price * o.quantity;
        const c = costs.get(o.product_id);
        if (c && c.purchase_cost > 0) z.margin += o.unit_price * o.quantity - (c.purchase_cost + c.extra_cost + c.ad_cost) * (o.quantity + (o.free_items ?? 0));
        else z.known = false;
      }
      m.set(z.zone, z);
    }
    const l = Number(loss || 0);
    return [...m.values()].map((z) => ({ ...z, net: z.margin - z.fails * l, failRate: z.delivered + z.fails ? z.fails / (z.delivered + z.fails) : 0 }))
      .sort((a, b) => b.sales - a.sales);
  }, [orders, costs, loss]);
  const pct = (x: number) => `${Math.round(x * 100)} %`;
  const best = rows.filter((z) => z.delivered >= 3).sort((a, b) => b.sales - a.sales)[0];
  const worst = rows.filter((z) => z.delivered + z.fails >= 3).sort((a, b) => b.failRate - a.failRate)[0];
  return (
    <>
      <PageHeader icon="pin" title="Rentabilité par quartier" subtitle="60 derniers jours. Bénéfice net = marge des colis livrés − pertes des colis refusés." />
      <Stats min={200}>
        <Stat label="Quartiers servis" value={rows.length} hint="avec au moins une commande" />
        <Stat label="Meilleur quartier" value={best?.zone ?? '—'} tone={best ? 'ok' : undefined} hint={best ? `${fcfa(best.sales)} de ventes livrées` : 'pas encore assez de livraisons'} />
        <Stat label="Le plus de refus" value={worst && worst.failRate > 0 ? worst.zone : '—'} tone={worst && worst.failRate >= 0.3 ? 'ko' : undefined} hint={worst && worst.failRate > 0 ? `${pct(worst.failRate)} de refus` : 'aucun refus notable'} />
      </Stats>
      <Panel icon="pin" title="Détail par quartier" subtitle="Marge calculée avec les prix d’achat de « Prix et marges »."
        action={<label className="inline-set">Perte par colis refusé
          <span className="inp-unit"><input className="input tab" inputMode="numeric" value={loss} onChange={(e) => setLoss(e.target.value.replace(/\D/g, ''))} aria-label="Perte par colis refusé" /><em>F CFA</em></span></label>}>
        {!loaded ? <EmptyState icon="pin" title="Chargement…" /> : rows.length === 0 ? <EmptyState icon="pin" title="Pas encore de commandes">Chaque quartier apparaîtra ici dès la première commande.</EmptyState> : (
          <div className="tablewrap"><table className="t rt">
            <thead><tr><th>Quartier</th><th>Commandes</th><th>Livrées</th><th>Refus</th><th>Taux de refus</th><th>Ventes</th><th>Bénéfice net</th><th>Conseil</th></tr></thead>
            <tbody>{rows.map((z) => (
              <tr key={z.zone}>
                <td className="head"><b>{z.zone}</b></td>
                <td data-label="Commandes" className="tab">{z.orders}</td>
                <td data-label="Livrées" className="tab">{z.delivered}</td>
                <td data-label="Refus" className="tab">{z.fails}</td>
                <td data-label="Taux de refus"><span className={`risk-badge ${z.failRate >= 0.3 ? 'r-high' : z.failRate >= 0.15 ? 'r-mid' : 'r-ok'}`}>{pct(z.failRate)}</span></td>
                <td data-label="Ventes" className="tab">{fcfa(z.sales)}</td>
                <td data-label="Bénéfice net" className="tab">{z.known && z.delivered ? <span className={z.net >= 0 ? 'num-pos' : 'num-neg'}>{fcfa(z.net)}</span> : <span className="muted small">prix d’achat manquants</span>}</td>
                <td data-label="Conseil" className="small">{z.failRate >= 0.3 ? 'Confirmer avec soin, demander un acompte' : z.delivered >= 5 && z.failRate < 0.15 ? 'Bon quartier : cibler la pub ici' : <span className="muted">—</span>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Panel>
    </>
  );
}
