import { useMemo, useState } from 'react';
import { supabase, errorMessage, type Product } from '../../lib/supabase';
import { fcfa } from '../../lib/format';
import { Icon, Modal } from '../../components/ui';
import { DangerConfirm, EmptyState, ModalFoot, ModalHead, Note, NumField, PageHeader, Panel, Stat, Stats } from '../../components/kit';
import { refusalRate, unitProfit, useCostData, type ProductCost, type Supplier } from '../../lib/useCosts';

const num = (s: string) => Number(s.replace(/\D/g, '') || 0);
const pct = (x: number) => `${Math.round(x * 100)} %`;

export default function Marges() {
  const data = useCostData();
  const known = refusalRate(data.orders);
  const globalRefusal = known ?? 0.15;
  const [loss, setLoss] = useState('1000');
  const [edit, setEdit] = useState<Product | null>(null);
  const rows = useMemo(() => data.products.map((p) => {
    const c = data.costs.get(p.id);
    const r = refusalRate(data.orders, p.id) ?? globalRefusal;
    return { p, c, r, u: c && c.purchase_cost > 0 ? unitProfit(p.price, c, r, num(loss)) : null };
  }), [data.products, data.costs, data.orders, globalRefusal, loss]);
  const missing = rows.filter((x) => !x.u).length;
  const withCost = rows.filter((x) => x.u);
  const avgPct = withCost.length ? withCost.reduce((s, x) => s + x.u!.pct, 0) / withCost.length : null;
  const losing = withCost.filter((x) => x.u!.real <= 0).length;

  return (
    <>
      <PageHeader icon="tag" title="Prix et marges" subtitle="Ce que tu gagnes vraiment sur chaque vente, refus compris, et le bon prix pour un nouveau produit." />
      <Calculator refusal={globalRefusal} />

      <Panel icon="chart" title="Bénéfice par produit" subtitle="Bénéfice réel = marge − part des colis refusés (livraison payée pour rien)."
        action={<label className="inline-set">Perte par colis refusé
          <span className="inp-unit"><input className="input tab" inputMode="numeric" value={loss} onChange={(e) => setLoss(e.target.value.replace(/\D/g, ''))} aria-label="Perte par colis refusé" /><em>F CFA</em></span></label>}>
        <Stats min={170}>
          <Stat label="Taux de refus" value={pct(globalRefusal)} hint={known === null ? 'estimation : pas encore assez de livraisons' : '60 derniers jours'} />
          <Stat label="Marge moyenne" value={avgPct === null ? '—' : pct(avgPct)} hint="produits avec prix d’achat" />
          <Stat label="Produits à perte" value={losing} tone={losing ? 'ko' : undefined} hint="bénéfice réel nul ou négatif" />
          <Stat label="Prix d’achat manquants" value={missing} tone={missing ? 'warn' : undefined} hint="touche « Coûts » pour compléter" />
        </Stats>
        {!data.loaded ? <EmptyState icon="tag" title="Chargement…" /> : rows.length === 0
          ? <EmptyState icon="box" title="Aucun produit">Ajoute tes produits dans Catalogue › Produits et stock.</EmptyState>
          : (
            <div className="tablewrap"><table className="t rt">
              <thead><tr><th>Produit</th><th>Prix de vente</th><th>Coût complet</th><th>Marge</th><th>Refus</th><th>Bénéfice réel / vente</th><th></th></tr></thead>
              <tbody>{rows.map(({ p, r, u }) => (
                <tr key={p.id}>
                  <td className="head"><b>{p.name}</b></td>
                  <td data-label="Prix" className="tab">{fcfa(p.price)}</td>
                  <td data-label="Coût" className="tab">{u ? fcfa(u.cost) : <span className="muted">—</span>}</td>
                  <td data-label="Marge" className="tab">{u ? <>{fcfa(u.margin)} <span className="muted small">{pct(u.pct)}</span></> : <span className="muted">—</span>}</td>
                  <td data-label="Refus" className="tab">{pct(r)}</td>
                  <td data-label="Bénéfice réel" className="tab">{u ? <span className={u.real > 0 ? 'num-pos' : 'num-neg'}>{fcfa(u.real)}</span> : <span className="risk-badge r-mid">prix d’achat ?</span>}</td>
                  <td className="acts"><button className="btn btn-ghost btn-sm" onClick={() => setEdit(p)}><Icon name="edit" size={15} /> Coûts</button></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
      </Panel>
      {edit && <CostEdit p={edit} c={data.costs.get(edit.id)} suppliers={data.suppliers} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void data.reload(); }} />}
    </>
  );
}

function Calculator({ refusal }: { refusal: number }) {
  const [f, setF] = useState({ buy: '', extra: '', ad: '', loss: '1000', refusal: String(Math.round(refusal * 100)), margin: '30', price: '' });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const r = Math.min(90, num(f.refusal)) / 100;
  const cost = num(f.buy) + num(f.extra) + num(f.ad);
  const lossPerSale = (r / (1 - r)) * num(f.loss);
  // prix conseillé : couvre le coût, les refus et la marge voulue (marge en % du prix de vente)
  const m = Math.min(90, num(f.margin)) / 100;
  const advised = cost > 0 ? Math.ceil((cost + lossPerSale) / (1 - m) / 100) * 100 : 0;
  const price = num(f.price) || advised;
  const profit = Math.round(price - cost - lossPerSale);
  return (
    <Panel icon="target" title="Calculateur de prix" subtitle="Pour un nouveau produit : entre tes coûts, le calculateur te donne le prix à afficher.">
      <div className="calc">
        <div className="fgrid c2">
          <NumField label="Prix d’achat unitaire" unit="F CFA" value={f.buy} onChange={set('buy')} />
          <NumField label="Transport et emballage" unit="F CFA" value={f.extra} onChange={set('extra')} hint="par unité, douane comprise" />
          <NumField label="Publicité par vente" unit="F CFA" value={f.ad} onChange={set('ad')} hint="budget pub ÷ ventes obtenues" />
          <NumField label="Perte par colis refusé" unit="F CFA" value={f.loss} onChange={set('loss')} hint="livraison payée pour rien" />
          <NumField label="Taux de refus" unit="%" value={f.refusal} onChange={set('refusal')} hint={`ta boutique : ${pct(refusal)}`} />
          <NumField label="Marge voulue" unit="%" value={f.margin} onChange={set('margin')} hint="en % du prix de vente" />
        </div>
        <div className="calc-res" aria-live="polite">
          <span className="eyebrow">Prix conseillé</span>
          <span className="calc-big">{advised ? fcfa(advised) : '—'}</span>
          <div className="calc-lines">
            <div><span>Coût complet</span><b>{fcfa(cost)}</b></div>
            <div><span>Coût des refus par vente</span><b>{fcfa(Math.round(lossPerSale))}</b></div>
            <div className="tot"><span>Bénéfice par vente{num(f.price) ? ' au prix testé' : ''}</span><b className={profit > 0 ? 'pos' : 'neg'}>{cost ? fcfa(profit) : '—'}</b></div>
          </div>
          <NumField label="Tester un autre prix (facultatif)" unit="F CFA" value={f.price} onChange={set('price')} />
        </div>
      </div>
    </Panel>
  );
}

function CostEdit({ p, c, suppliers, onClose, onSaved }: { p: Product; c?: ProductCost; suppliers: Supplier[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ purchase_cost: String(c?.purchase_cost ?? ''), extra_cost: String(c?.extra_cost ?? ''), ad_cost: String(c?.ad_cost ?? ''), lead_days: c?.lead_days == null ? '' : String(c.lead_days), supplier_id: c?.supplier_id ?? '' });
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  async function save() {
    const { error } = await supabase.from('product_costs').upsert({
      product_id: p.id, purchase_cost: num(f.purchase_cost), extra_cost: num(f.extra_cost), ad_cost: num(f.ad_cost),
      lead_days: f.lead_days === '' ? null : Math.min(365, num(f.lead_days)), supplier_id: f.supplier_id || null, updated_at: new Date().toISOString(),
    });
    if (error) setErr(errorMessage(error)); else onSaved();
  }
  async function remove() { const { error } = await supabase.from('product_costs').delete().eq('product_id', p.id); if (error) setErr(errorMessage(error)); else onSaved(); }
  return (
    <Modal label={`Coûts de ${p.name}`} onClose={onClose}>
      <ModalHead icon="tag" title={p.name} subtitle="Ces chiffres restent privés : jamais visibles par les clients." />
      <div className="fgrid c2">
        <NumField label="Prix d’achat unitaire" unit="F CFA" value={f.purchase_cost} onChange={set('purchase_cost')} />
        <NumField label="Transport et emballage" unit="F CFA" value={f.extra_cost} onChange={set('extra_cost')} />
        <NumField label="Publicité par vente" unit="F CFA" value={f.ad_cost} onChange={set('ad_cost')} />
        <NumField label="Délai de réassort" unit="jours" value={f.lead_days} onChange={set('lead_days')} hint="vide : celui du fournisseur" />
        <label className="field full"><span>Fournisseur</span>
          <select className="input" value={f.supplier_id} onChange={(e) => setF({ ...f, supplier_id: e.target.value })}>
            <option value="">— Aucun —</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select></label>
      </div>
      {err && <Note tone="ko">{err}</Note>}
      <ModalFoot>
        {c && <DangerConfirm label="Effacer les coûts" question={`Effacer les coûts de « ${p.name} » ? Le produit lui-même n’est pas touché.`} confirmLabel="Oui, effacer" onConfirm={remove} />}
        <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" onClick={save}>Enregistrer</button>
      </ModalFoot>
    </Modal>
  );
}
