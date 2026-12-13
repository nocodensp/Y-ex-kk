import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase, errorMessage, type Product } from '../../lib/supabase';
import { useLiveRefresh } from '../../lib/useLiveRefresh';
import { fcfa, waLink } from '../../lib/format';
import { Empty, Icon, Modal } from '../../components/ui';
import { useCostData, velocity, type Supplier } from '../../lib/useCosts';

type Tab = 'reappro' | 'achats' | 'fournisseurs';
interface PO { id: string; supplier_id: string | null; status: 'brouillon' | 'commandee' | 'recue' | 'annulee'; shipping_cost: number; note: string; expected_at: string | null; ordered_at: string | null; received_at: string | null; created_at: string; purchase_order_items: POItem[] }
interface POItem { id?: string; product_id: string; quantity: number; unit_cost: number }
const PO_LABEL: Record<PO['status'], string> = { brouillon: 'Brouillon', commandee: 'Commandée', recue: 'Reçue', annulee: 'Annulée' };
const PO_PILL: Record<PO['status'], string> = { brouillon: 'st-nouvelle', commandee: 'st-en_route', recue: 'st-livree', annulee: 'st-annulee' };

export default function Fournisseurs() {
  const [tab, setTab] = useState<Tab>('reappro');
  const data = useCostData();
  const [pos, setPos] = useState<PO[]>([]);
  const [draft, setDraft] = useState<{ supplier_id: string | null; items: POItem[] } | null>(null);
  const loadPos = useCallback(() => supabase.from('purchase_orders').select('*, purchase_order_items(*)').order('created_at', { ascending: false }).limit(100)
    .then(({ data: d }) => setPos((d ?? []) as PO[])), []);
  useEffect(() => { void loadPos(); }, [loadPos]);
  useLiveRefresh(loadPos, { tables: ['purchase_orders'] });

  return (
    <>
      <div className="page-head"><div><h1>Fournisseurs et achats</h1><p className="muted small">Sache quoi recommander avant la rupture, suis tes commandes d’achat et garde tes fournisseurs à portée de main.</p></div></div>
      <div className="segmented seo-tabs" role="tablist" style={{ marginBottom: 14, maxWidth: '100%', overflowX: 'auto' }}>
        {([['reappro', 'Stock à commander'], ['achats', 'Commandes d’achat'], ['fournisseurs', 'Fournisseurs']] as [Tab, string][]).map(([k, l]) =>
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === 'reappro' && <Reappro {...data} onOrder={(supplier_id, items) => { setDraft({ supplier_id, items }); setTab('achats'); }} />}
      {tab === 'achats' && <Achats pos={pos} products={data.products} suppliers={data.suppliers} draft={draft} onDraftUsed={() => setDraft(null)} reload={() => { void loadPos(); void data.reload(); }} />}
      {tab === 'fournisseurs' && <SupplierList suppliers={data.suppliers} reload={data.reload} />}
    </>
  );
}

function Reappro({ products, costs, suppliers, orders, loaded, onOrder }: ReturnType<typeof useCostData> & { onOrder: (s: string | null, items: POItem[]) => void }) {
  const rows = useMemo(() => products.filter((p) => p.active || p.stock > 0).map((p) => {
    const v = velocity(orders, p.id);
    const avail = Math.max(0, p.stock - p.reserved);
    const c = costs.get(p.id);
    const lead = c?.lead_days ?? suppliers.find((s) => s.id === c?.supplier_id)?.lead_days ?? 7;
    const days = v > 0 ? avail / v : Infinity;
    // quantité pour couvrir le délai du fournisseur + 21 jours de ventes
    const suggest = v > 0 ? Math.max(0, Math.ceil(v * (lead + 21) - avail)) : 0;
    const level = avail === 0 && v > 0 ? 'rupture' : days <= lead + 3 ? 'urgent' : days <= lead + 10 ? 'bientot' : 'ok';
    return { p, v, avail, lead, days, suggest, level, c };
  }).sort((a, b) => a.days - b.days), [products, costs, suppliers, orders]);
  if (!loaded) return <div className="empty">Chargement…</div>;
  const toOrder = rows.filter((r) => r.level !== 'ok' && r.suggest > 0);
  const LV: Record<string, [string, string]> = { rupture: ['Rupture', 'st-echec'], urgent: ['À commander', 'st-echec'], bientot: ['Bientôt', 'st-a_rappeler'], ok: ['OK', 'st-livree'] };
  return (
    <div className="stack">
      <div className="card">
        <p className="small muted">Calcul : ventes moyennes des 14 derniers jours, délai du fournisseur, et 3 semaines de ventes de sécurité. Renseigne le délai de chaque fournisseur pour un calcul juste.</p>
        {toOrder.length > 0 && <button className="btn btn-primary" onClick={() => onOrder(null, toOrder.map((r) => ({ product_id: r.p.id, quantity: r.suggest, unit_cost: r.c?.purchase_cost ?? 0 })))}>
          <Icon name="plus" size={16} /> Préparer une commande d’achat ({toOrder.length} produit{toOrder.length > 1 ? 's' : ''})</button>}
      </div>
      {rows.length === 0 ? <Empty title="Aucun produit" /> : (
        <div className="tablewrap"><table className="t rt">
          <thead><tr><th>Produit</th><th>En stock</th><th>Ventes / jour</th><th>Tient encore</th><th>Délai fournisseur</th><th>À commander</th><th>État</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.p.id}>
              <td className="head">{r.p.name}</td>
              <td data-label="En stock" className="tab">{r.avail}</td>
              <td data-label="Ventes / jour" className="tab">{r.v ? r.v.toFixed(1) : '—'}</td>
              <td data-label="Tient encore">{r.days === Infinity ? 'pas de ventes récentes' : `${Math.floor(r.days)} jour(s)`}</td>
              <td data-label="Délai">{r.lead} j</td>
              <td data-label="À commander" className="tab"><b>{r.suggest || '—'}</b></td>
              <td data-label="État"><span className={`pill ${LV[r.level][1]}`}>{LV[r.level][0]}</span></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}

function Achats({ pos, products, suppliers, draft, onDraftUsed, reload }: { pos: PO[]; products: Product[]; suppliers: Supplier[]; draft: { supplier_id: string | null; items: POItem[] } | null; onDraftUsed: () => void; reload: () => void }) {
  const [edit, setEdit] = useState<PO | 'new' | null>(null);
  useEffect(() => { if (draft) setEdit('new'); }, [draft]);
  const name = (id: string) => products.find((p) => p.id === id)?.name ?? 'Produit supprimé';
  const sup = (id: string | null) => suppliers.find((s) => s.id === id)?.name ?? 'Sans fournisseur';
  const total = (po: PO) => po.purchase_order_items.reduce((s, i) => s + i.quantity * i.unit_cost, 0) + po.shipping_cost;
  return (
    <div className="stack">
      <button className="btn btn-primary" style={{ justifySelf: 'start' }} onClick={() => setEdit('new')}><Icon name="plus" size={16} /> Nouvelle commande d’achat</button>
      {pos.length === 0 ? <Empty title="Aucune commande d’achat">Crée une commande pour un fournisseur ; à la réception, le stock se met à jour tout seul.</Empty> : (
        <div className="tablewrap"><table className="t rt">
          <thead><tr><th>Date</th><th>Fournisseur</th><th>Produits</th><th>Total</th><th>Arrivée prévue</th><th>État</th><th></th></tr></thead>
          <tbody>{pos.map((po) => (
            <tr key={po.id}>
              <td className="head">{new Date(po.created_at).toLocaleDateString('fr-FR')}</td>
              <td data-label="Fournisseur">{sup(po.supplier_id)}</td>
              <td data-label="Produits" className="small">{po.purchase_order_items.map((i) => `${i.quantity} × ${name(i.product_id)}`).join(', ')}</td>
              <td data-label="Total" className="tab">{fcfa(total(po))}</td>
              <td data-label="Arrivée">{po.expected_at ? new Date(po.expected_at).toLocaleDateString('fr-FR') : '—'}</td>
              <td data-label="État"><span className={`pill ${PO_PILL[po.status]}`}>{PO_LABEL[po.status]}</span></td>
              <td><button className="btn btn-ghost btn-sm" onClick={() => setEdit(po)}>Ouvrir</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {edit && <POEdit po={edit === 'new' ? null : edit} draft={edit === 'new' ? draft : null} products={products} suppliers={suppliers}
        onClose={() => { setEdit(null); onDraftUsed(); }} onSaved={() => { setEdit(null); onDraftUsed(); reload(); }} />}
    </div>
  );
}

function POEdit({ po, draft, products, suppliers, onClose, onSaved }: { po: PO | null; draft: { supplier_id: string | null; items: POItem[] } | null; products: Product[]; suppliers: Supplier[]; onClose: () => void; onSaved: () => void }) {
  const locked = po?.status === 'recue' || po?.status === 'annulee';
  const [supplier, setSupplier] = useState(po?.supplier_id ?? draft?.supplier_id ?? '');
  const [items, setItems] = useState<POItem[]>(po?.purchase_order_items.map(({ product_id, quantity, unit_cost }) => ({ product_id, quantity, unit_cost })) ?? draft?.items ?? []);
  const [shipping, setShipping] = useState(String(po?.shipping_cost ?? 0));
  const [expected, setExpected] = useState(po?.expected_at ?? '');
  const [note, setNote] = useState(po?.note ?? '');
  const [status, setStatus] = useState<PO['status']>(po?.status ?? 'brouillon');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<'recevoir' | 'supprimer' | null>(null);
  const total = items.reduce((s, i) => s + i.quantity * i.unit_cost, 0) + Number(shipping || 0);
  const setItem = (i: number, patch: Partial<POItem>) => setItems(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function save(): Promise<string | null> {
    if (items.length === 0 || items.some((i) => !i.product_id || i.quantity < 1)) { setErr('Ajoute au moins un produit avec une quantité.'); return null; }
    setBusy(true); setErr(null);
    const row = { supplier_id: supplier || null, shipping_cost: Number(shipping || 0), expected_at: expected || null, note: note.trim(), status,
      ordered_at: status === 'commandee' && !po?.ordered_at ? new Date().toISOString() : po?.ordered_at ?? null };
    let id = po?.id;
    if (id) { const { error } = await supabase.from('purchase_orders').update(row).eq('id', id); if (error) { setBusy(false); setErr(errorMessage(error)); return null; } }
    else { const { data, error } = await supabase.from('purchase_orders').insert(row).select('id').single(); if (error) { setBusy(false); setErr(errorMessage(error)); return null; } id = data.id; }
    await supabase.from('purchase_order_items').delete().eq('po_id', id!);
    const { error } = await supabase.from('purchase_order_items').insert(items.map((i) => ({ ...i, po_id: id })));
    setBusy(false);
    if (error) { setErr(errorMessage(error)); return null; }
    return id!;
  }
  async function receive() {
    const id = await save(); if (!id) return;
    const { error } = await supabase.rpc('po_receive', { p_po: id });
    if (error) setErr(errorMessage(error)); else onSaved();
  }
  async function remove() {
    const { error } = await supabase.from('purchase_orders').delete().eq('id', po!.id);
    if (error) setErr(errorMessage(error)); else onSaved();
  }
  const s = suppliers.find((x) => x.id === supplier);
  const waText = `Bonjour ${s?.name ?? ''}, je souhaite commander :\n${items.map((i) => `- ${i.quantity} × ${products.find((p) => p.id === i.product_id)?.name ?? ''}`).join('\n')}\nMerci de me confirmer le prix et le délai.`;
  const digits = s?.phone.replace(/\D/g, '') ?? '';

  return (
    <Modal label="Commande d’achat" onClose={onClose} wide>
      <h2>{po ? 'Commande d’achat' : 'Nouvelle commande d’achat'}</h2>
      {locked && <div className="alert alert-warn">Cette commande est {PO_LABEL[po!.status].toLowerCase()} : elle ne se modifie plus.</div>}
      <div className="grid2">
        <label className="field"><span>Fournisseur</span>
          <select className="input" value={supplier} disabled={locked} onChange={(e) => setSupplier(e.target.value)}>
            <option value="">— Choisir —</option>{suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select></label>
        <label className="field"><span>État</span>
          <select className="input" value={status} disabled={locked} onChange={(e) => setStatus(e.target.value as PO['status'])}>
            <option value="brouillon">Brouillon</option><option value="commandee">Commandée</option><option value="annulee">Annulée</option>
          </select></label>
      </div>
      <div className="stack">
        {items.map((it, i) => (
          <div key={i} className="row" style={{ alignItems: 'flex-end' }}>
            <label className="field" style={{ flex: '2 1 200px', margin: 0 }}><span>Produit</span>
              <select className="input" value={it.product_id} disabled={locked} onChange={(e) => setItem(i, { product_id: e.target.value })}>
                <option value="">— Choisir —</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select></label>
            <label className="field" style={{ flex: '1 1 90px', margin: 0 }}><span>Quantité</span><input className="input tab" inputMode="numeric" disabled={locked} value={it.quantity || ''} onChange={(e) => setItem(i, { quantity: Number(e.target.value.replace(/\D/g, '')) })} /></label>
            <label className="field" style={{ flex: '1 1 120px', margin: 0 }}><span>Prix d’achat unitaire</span><input className="input tab" inputMode="numeric" disabled={locked} value={it.unit_cost || ''} onChange={(e) => setItem(i, { unit_cost: Number(e.target.value.replace(/\D/g, '')) })} /></label>
            {!locked && <button className="btn btn-ghost btn-sm" aria-label="Retirer ce produit" onClick={() => setItems(items.filter((_, j) => j !== i))}><Icon name="x" size={16} /></button>}
          </div>
        ))}
        {!locked && <button className="btn btn-soft btn-sm" style={{ justifySelf: 'start' }} onClick={() => setItems([...items, { product_id: '', quantity: 1, unit_cost: 0 }])}><Icon name="plus" size={16} /> Ajouter un produit</button>}
      </div>
      <div className="grid2">
        <label className="field"><span>Transport, douane et frais (total)</span><input className="input tab" inputMode="numeric" disabled={locked} value={shipping} onChange={(e) => setShipping(e.target.value.replace(/\D/g, ''))} /></label>
        <label className="field"><span>Arrivée prévue</span><input className="input" type="date" disabled={locked} value={expected} onChange={(e) => setExpected(e.target.value)} /></label>
      </div>
      <label className="field"><span>Note</span><input className="input" disabled={locked} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
      <p><b>Total : {fcfa(total)}</b></p>
      {err && <div className="alert alert-ko">{err}</div>}
      {!locked && <div className="stack">
        <button className="btn btn-primary btn-block" disabled={busy} onClick={async () => { if (await save()) onSaved(); }}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
        {s && digits.length >= 9 && <a className="btn btn-soft btn-block" href={digits.length === 9 ? waLink(digits, waText) : `https://wa.me/${digits}?text=${encodeURIComponent(waText)}`} target="_blank" rel="noreferrer"><Icon name="wa" size={16} /> Envoyer la commande au fournisseur par WhatsApp</a>}
        {ask !== 'recevoir'
          ? <button className="btn btn-soft btn-block" onClick={() => setAsk('recevoir')}><Icon name="check" size={16} /> Marquer comme reçue (ajoute le stock)</button>
          : <div className="alert alert-warn stack"><span>Confirmer la réception ? Le stock de chaque produit augmente des quantités indiquées, et le prix d’achat devient le coût du produit.</span>
              <div className="row"><button className="btn btn-primary btn-sm" onClick={receive}>Oui, c’est reçu</button><button className="btn btn-ghost btn-sm" onClick={() => setAsk(null)}>Non</button></div></div>}
      </div>}
      {po && (ask !== 'supprimer'
        ? <button className="btn btn-ko btn-block" onClick={() => setAsk('supprimer')}>Supprimer cette commande</button>
        : <div className="alert alert-ko stack"><span>Supprimer définitivement cette commande d’achat ?{po.status === 'recue' ? ' Le stock déjà ajouté ne sera pas retiré.' : ''}</span>
            <div className="row"><button className="btn btn-ko btn-sm" onClick={remove}>Oui, supprimer</button><button className="btn btn-ghost btn-sm" onClick={() => setAsk(null)}>Non</button></div></div>)}
      <button className="btn btn-ghost btn-block" onClick={onClose}>Retour</button>
    </Modal>
  );
}

function SupplierList({ suppliers, reload }: { suppliers: Supplier[]; reload: () => void }) {
  const [edit, setEdit] = useState<Supplier | 'new' | null>(null);
  return (
    <div className="stack">
      <button className="btn btn-primary" style={{ justifySelf: 'start' }} onClick={() => setEdit('new')}><Icon name="plus" size={16} /> Ajouter un fournisseur</button>
      {suppliers.length === 0 ? <Empty title="Aucun fournisseur">Ajoute tes fournisseurs (Dakar, Chine, Dubaï…) avec leur délai de livraison.</Empty> : (
        <div className="tablewrap"><table className="t rt">
          <thead><tr><th>Fournisseur</th><th>Téléphone</th><th>Lieu</th><th>Délai</th><th></th></tr></thead>
          <tbody>{suppliers.map((s) => (
            <tr key={s.id}><td className="head">{s.name}</td><td data-label="Téléphone">{s.phone || '—'}</td>
              <td data-label="Lieu">{[s.city, s.country].filter(Boolean).join(', ') || '—'}</td><td data-label="Délai">{s.lead_days} j</td>
              <td><button className="btn btn-ghost btn-sm" onClick={() => setEdit(s)}>Modifier</button></td></tr>
          ))}</tbody>
        </table></div>
      )}
      {edit && <SupplierEdit s={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
}

function SupplierEdit({ s, onClose, onSaved }: { s: Supplier | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: s?.name ?? '', phone: s?.phone ?? '', city: s?.city ?? '', country: s?.country ?? '', lead_days: String(s?.lead_days ?? 7), notes: s?.notes ?? '' });
  const [err, setErr] = useState<string | null>(null);
  const [del, setDel] = useState(false);
  async function save() {
    if (f.name.trim().length < 2) { setErr('Écris le nom du fournisseur.'); return; }
    const row = { ...f, name: f.name.trim(), lead_days: Math.min(365, Number(f.lead_days || 0)) };
    const { error } = s ? await supabase.from('suppliers').update(row).eq('id', s.id) : await supabase.from('suppliers').insert(row);
    if (error) setErr(errorMessage(error)); else onSaved();
  }
  async function remove() { const { error } = await supabase.from('suppliers').delete().eq('id', s!.id); if (error) setErr(errorMessage(error)); else onSaved(); }
  const field = (k: keyof typeof f, label: string, extra: Record<string, unknown> = {}) =>
    <label className="field"><span>{label}</span><input className="input" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...extra} /></label>;
  return (
    <Modal label="Fournisseur" onClose={onClose}>
      <h2>{s ? `Modifier « ${s.name} »` : 'Nouveau fournisseur'}</h2>
      {field('name', 'Nom', { maxLength: 80 })}
      {field('phone', 'Téléphone / WhatsApp (avec indicatif pour l’étranger)', { inputMode: 'tel', maxLength: 30 })}
      <div className="grid2">{field('city', 'Ville', { maxLength: 60 })}{field('country', 'Pays', { maxLength: 60 })}</div>
      {field('lead_days', 'Délai de livraison (jours)', { inputMode: 'numeric' })}
      <label className="field"><span>Notes (conditions, minimum de commande…)</span><textarea className="input" rows={2} maxLength={500} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
      {err && <div className="alert alert-ko">{err}</div>}
      <button className="btn btn-primary btn-block" onClick={save}>Enregistrer</button>
      {s && (!del ? <button className="btn btn-ko btn-block" onClick={() => setDel(true)}>Supprimer ce fournisseur</button>
        : <div className="alert alert-ko stack"><span>Supprimer définitivement « {s.name} » ? Ses commandes d’achat restent, sans fournisseur.</span>
            <div className="row"><button className="btn btn-ko btn-sm" onClick={remove}>Oui, supprimer</button><button className="btn btn-ghost btn-sm" onClick={() => setDel(false)}>Non</button></div></div>)}
      <button className="btn btn-ghost btn-block" onClick={onClose}>Retour</button>
    </Modal>
  );
}
