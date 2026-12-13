import { useMemo, useState } from 'react';
import { supabase, errorMessage, type Product } from '../../lib/supabase';
import { fcfa } from '../../lib/format';
import { Empty, Modal } from '../../components/ui';
import { refusalRate, unitProfit, useCostData, type ProductCost, type Supplier } from '../../lib/useCosts';

const num = (s: string) => Number(s.replace(/\D/g, '') || 0);
const pct = (x: number) => `${Math.round(x * 100)} %`;

export default function Marges() {
  const data = useCostData();
  const globalRefusal = refusalRate(data.orders) ?? 0.15;
  const [loss, setLoss] = useState('1000');
  const [edit, setEdit] = useState<Product | null>(null);
  const rows = useMemo(() => data.products.map((p) => {
    const c = data.costs.get(p.id);
    const r = refusalRate(data.orders, p.id) ?? globalRefusal;
    return { p, c, r, u: c ? unitProfit(p.price, c, r, num(loss)) : null };
  }), [data.products, data.costs, data.orders, globalRefusal, loss]);
  const missing = rows.filter((x) => !x.c || x.c.purchase_cost === 0).length;

  return (
    <>
      <div className="page-head"><div><h1>Prix et marges</h1><p className="muted small">Ce que tu gagnes vraiment sur chaque vente, refus compris, et le bon prix pour un nouveau produit.</p></div></div>
      <Calculator refusal={globalRefusal} />
      <h2 className="section-title">Bénéfice par produit</h2>
      <div className="card row small">
        <span>Taux de refus de la boutique (60 jours) : <b>{pct(globalRefusal)}</b>{refusalRate(data.orders) === null ? ' (estimation, pas encore assez de livraisons)' : ''}.</span>
        <label className="row" style={{ gap: 6 }}>Perte par colis refusé (transport, livreur) <input className="input tab" style={{ width: 110 }} inputMode="numeric" value={loss} onChange={(e) => setLoss(e.target.value.replace(/\D/g, ''))} /> F</label>
      </div>
      {missing > 0 && <div className="alert alert-warn">{missing} produit(s) sans prix d’achat : touche « Coûts » pour le renseigner (ou il se remplit tout seul à la réception d’une commande d’achat).</div>}
      {!data.loaded ? <div className="empty">Chargement…</div> : rows.length === 0 ? <Empty title="Aucun produit" /> : (
        <div className="tablewrap"><table className="t rt">
          <thead><tr><th>Produit</th><th>Prix de vente</th><th>Coût complet</th><th>Marge</th><th>Refus</th><th>Bénéfice réel / vente</th><th></th></tr></thead>
          <tbody>{rows.map(({ p, r, u }) => (
            <tr key={p.id}>
              <td className="head">{p.name}</td>
              <td data-label="Prix" className="tab">{fcfa(p.price)}</td>
              <td data-label="Coût" className="tab">{u ? fcfa(u.cost) : '—'}</td>
              <td data-label="Marge" className="tab">{u ? <>{fcfa(u.margin)} <span className="muted small">({pct(u.pct)})</span></> : '—'}</td>
              <td data-label="Refus">{pct(r)}</td>
              <td data-label="Bénéfice réel" className="tab">{u ? <b style={{ color: u.real > 0 ? 'var(--ok)' : 'var(--ko)' }}>{fcfa(u.real)}</b> : '—'}</td>
              <td><button className="btn btn-ghost btn-sm" onClick={() => setEdit(p)}>Coûts</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {edit && <CostEdit p={edit} c={data.costs.get(edit.id)} suppliers={data.suppliers} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void data.reload(); }} />}
    </>
  );
}

function Calculator({ refusal }: { refusal: number }) {
  const [f, setF] = useState({ buy: '', extra: '', ad: '', loss: '1000', refusal: String(Math.round(refusal * 100)), margin: '30', price: '' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value.replace(/\D/g, '') });
  const r = Math.min(90, num(f.refusal)) / 100;
  const cost = num(f.buy) + num(f.extra) + num(f.ad);
  const lossPerSale = (r / (1 - r)) * num(f.loss);
  // prix conseillé : couvre le coût, les refus et la marge voulue (marge en % du prix de vente)
  const m = Math.min(90, num(f.margin)) / 100;
  const advised = cost > 0 ? Math.ceil((cost + lossPerSale) / (1 - m) / 100) * 100 : 0;
  const price = num(f.price) || advised;
  const profit = Math.round(price - cost - lossPerSale);
  const field = (k: keyof typeof f, label: string, help?: string) => (
    <label className="field"><span>{label}</span><input className="input tab" inputMode="numeric" value={f[k]} onChange={set(k)} />{help && <small>{help}</small>}</label>
  );
  return (
    <div className="card">
      <h2>Calculateur de prix</h2>
      <p className="small muted">Pour un nouveau produit : entre tes coûts, le calculateur te donne le prix à afficher.</p>
      <div className="grid2">
        {field('buy', 'Prix d’achat unitaire (F CFA)')}
        {field('extra', 'Transport, douane, emballage par unité')}
        {field('ad', 'Publicité par vente (estimation)', 'Budget pub ÷ ventes obtenues')}
        {field('loss', 'Perte par colis refusé', 'Livraison payée pour rien, aller-retour')}
        {field('refusal', 'Taux de refus (%)', `Ta boutique : ${pct(refusal)}`)}
        {field('margin', 'Marge voulue (% du prix de vente)')}
      </div>
      <div className="calc-out">
        <div className="kpi"><span className="l">Coût complet</span><span className="v">{fcfa(cost)}</span></div>
        <div className="kpi"><span className="l">Coût des refus par vente</span><span className="v">{fcfa(Math.round(lossPerSale))}</span></div>
        <div className="kpi"><span className="l">Prix conseillé</span><span className="v" style={{ color: 'var(--orange)' }}>{fcfa(advised)}</span></div>
        <div className="kpi"><span className="l">Bénéfice par vente au prix {num(f.price) ? 'choisi' : 'conseillé'}</span><span className="v" style={{ color: profit > 0 ? 'var(--ok)' : 'var(--ko)' }}>{fcfa(profit)}</span></div>
      </div>
      {field('price', 'Tester un autre prix de vente (facultatif)')}
    </div>
  );
}

function CostEdit({ p, c, suppliers, onClose, onSaved }: { p: Product; c?: ProductCost; suppliers: Supplier[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ purchase_cost: String(c?.purchase_cost ?? ''), extra_cost: String(c?.extra_cost ?? ''), ad_cost: String(c?.ad_cost ?? ''), lead_days: c?.lead_days == null ? '' : String(c.lead_days), supplier_id: c?.supplier_id ?? '' });
  const [err, setErr] = useState<string | null>(null);
  const [del, setDel] = useState(false);
  async function save() {
    const { error } = await supabase.from('product_costs').upsert({
      product_id: p.id, purchase_cost: num(f.purchase_cost), extra_cost: num(f.extra_cost), ad_cost: num(f.ad_cost),
      lead_days: f.lead_days === '' ? null : Math.min(365, num(f.lead_days)), supplier_id: f.supplier_id || null, updated_at: new Date().toISOString(),
    });
    if (error) setErr(errorMessage(error)); else onSaved();
  }
  async function remove() { const { error } = await supabase.from('product_costs').delete().eq('product_id', p.id); if (error) setErr(errorMessage(error)); else onSaved(); }
  const field = (k: 'purchase_cost' | 'extra_cost' | 'ad_cost' | 'lead_days', label: string) =>
    <label className="field"><span>{label}</span><input className="input tab" inputMode="numeric" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value.replace(/\D/g, '') })} /></label>;
  return (
    <Modal label={`Coûts de ${p.name}`} onClose={onClose}>
      <h2>Coûts · {p.name}</h2>
      <p className="small muted">Ces chiffres restent privés : ils ne sont jamais visibles par les clients.</p>
      {field('purchase_cost', 'Prix d’achat unitaire (F CFA)')}
      {field('extra_cost', 'Transport, douane, emballage par unité')}
      {field('ad_cost', 'Publicité par vente (estimation)')}
      <label className="field"><span>Fournisseur</span>
        <select className="input" value={f.supplier_id} onChange={(e) => setF({ ...f, supplier_id: e.target.value })}>
          <option value="">— Aucun —</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select></label>
      {field('lead_days', 'Délai de réapprovisionnement (jours, sinon celui du fournisseur)')}
      {err && <div className="alert alert-ko">{err}</div>}
      <button className="btn btn-primary btn-block" onClick={save}>Enregistrer</button>
      {c && (!del ? <button className="btn btn-ko btn-block" onClick={() => setDel(true)}>Effacer ces coûts</button>
        : <div className="alert alert-ko stack"><span>Effacer les coûts de « {p.name} » ? Le produit lui-même n’est pas touché.</span>
            <div className="row"><button className="btn btn-ko btn-sm" onClick={remove}>Oui, effacer</button><button className="btn btn-ghost btn-sm" onClick={() => setDel(false)}>Non</button></div></div>)}
      <button className="btn btn-ghost btn-block" onClick={onClose}>Retour</button>
    </Modal>
  );
}
