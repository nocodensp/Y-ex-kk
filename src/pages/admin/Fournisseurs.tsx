import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase, errorMessage, type Product } from '../../lib/supabase';
import { useLiveRefresh } from '../../lib/useLiveRefresh';
import { fcfa, waLink } from '../../lib/format';
import { Icon, Modal } from '../../components/ui';
import { DangerConfirm, EmptyState, ModalFoot, ModalHead, Note, NumField, PageHeader, Panel, Stat, Stats, Tabs } from '../../components/kit';
import { useCostData, velocity, type Supplier } from '../../lib/useCosts';

type Tab = 'reappro' | 'achats' | 'fournisseurs';
interface PO { id: string; supplier_id: string | null; status: 'brouillon' | 'commandee' | 'recue' | 'annulee'; shipping_cost: number; note: string; expected_at: string | null; ordered_at: string | null; received_at: string | null; created_at: string; purchase_order_items: POItem[] }
interface POItem { id?: string; product_id: string; quantity: number; unit_cost: number }
const PO_LABEL: Record<PO['status'], string> = { brouillon: 'Brouillon', commandee: 'Commandée', recue: 'Reçue', annulee: 'Annulée' };
const PO_TONE: Record<PO['status'], string> = { brouillon: 'r-mid', commandee: 'r-mid', recue: 'r-ok', annulee: 'r-high' };

export default function Fournisseurs() {
  const [tab, setTab] = useState<Tab>('reappro');
  const data = useCostData();
  const [pos, setPos] = useState<PO[]>([]);
  const [draft, setDraft] = useState<{ supplier_id: string | null; items: POItem[] } | null>(null);
  const loadPos = useCallback(() => supabase.from('purchase_orders').select('*, purchase_order_items(*)').order('created_at', { ascending: false }).limit(100)
    .then(({ data: d }) => setPos((d ?? []) as PO[])), []);
  useEffect(() => { void loadPos(); }, [loadPos]);
  useLiveRefresh(loadPos, { tables: ['purchase_orders'] });
  const open = pos.filter((p) => p.status === 'brouillon' || p.status === 'commandee').length;

  return (
    <>
      <PageHeader icon="truck" title="Fournisseurs et achats" subtitle="Sache quoi recommander avant la rupture, suis tes commandes d’achat et garde tes fournisseurs sous la main." />
      <Tabs label="Rubriques" value={tab} onChange={setTab} items={[
        { key: 'reappro', label: 'Stock à commander', icon: 'box' },
        { key: 'achats', label: 'Commandes d’achat', icon: 'cart', count: open },
        { key: 'fournisseurs', label: 'Fournisseurs', icon: 'users' },
      ]} />
      {tab === 'reappro' && <Reappro {...data} onOrder={(supplier_id, items) => { setDraft({ supplier_id, items }); setTab('achats'); }} />}
      {tab === 'achats' && <Achats pos={pos} products={data.products} suppliers={data.suppliers} draft={draft} onDraftUsed={() => setDraft(null)} reload={() => { void loadPos(); void data.reload(); }} />}
      {tab === 'fournisseurs' && <SupplierList suppliers={data.suppliers} reload={data.reload} />}
    </>
  );
}

const LV: Record<string, [string, string]> = { rupture: ['Rupture', 'r-high'], urgent: ['À commander', 'r-high'], bientot: ['Bientôt', 'r-mid'], ok: ['OK', 'r-ok'] };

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
  const toOrder = rows.filter((r) => r.level !== 'ok' && r.suggest > 0);
  const count = (l: string) => rows.filter((r) => r.level === l).length;
  return (
    <>
      <Stats min={160}>
        <Stat label="En rupture" value={count('rupture')} tone={count('rupture') ? 'ko' : undefined} hint="plus rien à vendre" />
        <Stat label="À commander" value={count('urgent')} tone={count('urgent') ? 'warn' : undefined} hint="avant la fin du délai fournisseur" />
        <Stat label="Bientôt" value={count('bientot')} hint="à surveiller cette semaine" />
        <Stat label="Produits suivis" value={rows.length} hint="actifs ou avec du stock" />
      </Stats>
      <Panel icon="box" title="Stock à commander" subtitle="Ventes moyennes des 14 derniers jours + délai du fournisseur + 3 semaines de sécurité."
        action={toOrder.length > 0 ? <button className="btn btn-primary btn-sm" onClick={() => onOrder(null, toOrder.map((r) => ({ product_id: r.p.id, quantity: r.suggest, unit_cost: r.c?.purchase_cost ?? 0 })))}>
          <Icon name="plus" size={16} /> Préparer la commande ({toOrder.length})</button> : undefined}>
        {!loaded ? <EmptyState icon="box" title="Chargement…" /> : rows.length === 0
          ? <EmptyState icon="box" title="Aucun produit à suivre">Les produits actifs ou avec du stock apparaîtront ici, avec la quantité à recommander.</EmptyState>
          : (
            <div className="tablewrap"><table className="t rt">
              <thead><tr><th>Produit</th><th>En stock</th><th>Ventes / jour</th><th>Tient encore</th><th>Délai</th><th>À commander</th><th>État</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.p.id}>
                  <td className="head"><b>{r.p.name}</b></td>
                  <td data-label="En stock" className="tab">{r.avail}</td>
                  <td data-label="Ventes / jour" className="tab">{r.v ? r.v.toFixed(1) : '—'}</td>
                  <td data-label="Tient encore">{r.days === Infinity ? <span className="muted small">pas de ventes récentes</span> : `${Math.floor(r.days)} j`}</td>
                  <td data-label="Délai" className="tab">{r.lead} j</td>
                  <td data-label="À commander" className="tab"><b>{r.suggest || '—'}</b></td>
                  <td data-label="État"><span className={`risk-badge ${LV[r.level][1]}`}>{LV[r.level][0]}</span></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        <p className="small muted">Renseigne le délai de chaque fournisseur (onglet Fournisseurs) pour un calcul juste.</p>
      </Panel>
    </>
  );
}

function Achats({ pos, products, suppliers, draft, onDraftUsed, reload }: { pos: PO[]; products: Product[]; suppliers: Supplier[]; draft: { supplier_id: string | null; items: POItem[] } | null; onDraftUsed: () => void; reload: () => void }) {
  const [edit, setEdit] = useState<PO | 'new' | null>(null);
  useEffect(() => { if (draft) setEdit('new'); }, [draft]);
  const name = (id: string) => products.find((p) => p.id === id)?.name ?? 'Produit supprimé';
  const sup = (id: string | null) => suppliers.find((s) => s.id === id)?.name ?? 'Sans fournisseur';
  const total = (po: PO) => po.purchase_order_items.reduce((s, i) => s + i.quantity * i.unit_cost, 0) + po.shipping_cost;
  const newBtn = <button className="btn btn-primary btn-sm" onClick={() => setEdit('new')}><Icon name="plus" size={16} /> Nouvelle commande</button>;
  return (
    <>
      <Panel icon="cart" title="Commandes d’achat" subtitle="À la réception, le stock se met à jour tout seul et le prix d’achat devient le coût du produit." action={newBtn}>
        {pos.length === 0 ? <EmptyState icon="cart" title="Aucune commande d’achat">Crée ta première commande pour un fournisseur, ou prépare-la depuis « Stock à commander ».</EmptyState> : (
          <div className="tablewrap"><table className="t rt">
            <thead><tr><th>Date</th><th>Fournisseur</th><th>Produits</th><th>Total</th><th>Arrivée</th><th>État</th><th></th></tr></thead>
            <tbody>{pos.map((po) => (
              <tr key={po.id}>
                <td className="head"><b>{new Date(po.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</b></td>
                <td data-label="Fournisseur">{sup(po.supplier_id)}</td>
                <td data-label="Produits" className="small">{po.purchase_order_items.map((i) => `${i.quantity} × ${name(i.product_id)}`).join(', ')}</td>
                <td data-label="Total" className="tab"><b>{fcfa(total(po))}</b></td>
                <td data-label="Arrivée">{po.expected_at ? new Date(po.expected_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '—'}</td>
                <td data-label="État"><span className={`risk-badge ${PO_TONE[po.status]}`}>{PO_LABEL[po.status]}</span></td>
                <td className="acts"><button className="btn btn-ghost btn-sm" onClick={() => setEdit(po)}>Ouvrir</button></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Panel>
      {edit && <POEdit po={edit === 'new' ? null : edit} draft={edit === 'new' ? draft : null} products={products} suppliers={suppliers}
        onClose={() => { setEdit(null); onDraftUsed(); }} onSaved={() => { setEdit(null); onDraftUsed(); reload(); }} />}
    </>
  );
}

function POEdit({ po, draft, products, suppliers, onClose, onSaved }: { po: PO | null; draft: { supplier_id: string | null; items: POItem[] } | null; products: Product[]; suppliers: Supplier[]; onClose: () => void; onSaved: () => void }) {
  const locked = po?.status === 'recue' || po?.status === 'annulee';
  const [supplier, setSupplier] = useState(po?.supplier_id ?? draft?.supplier_id ?? '');
  const [items, setItems] = useState<POItem[]>(po?.purchase_order_items.map(({ product_id, quantity, unit_cost }) => ({ product_id, quantity, unit_cost })) ?? draft?.items ?? [{ product_id: '', quantity: 1, unit_cost: 0 }]);
  const [shipping, setShipping] = useState(String(po?.shipping_cost ?? 0));
  const [expected, setExpected] = useState(po?.expected_at ?? '');
  const [note, setNote] = useState(po?.note ?? '');
  const [status, setStatus] = useState<PO['status']>(po?.status ?? 'brouillon');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [askReceive, setAskReceive] = useState(false);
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
      <ModalHead icon="cart" title={po ? 'Commande d’achat' : 'Nouvelle commande d’achat'}
        subtitle={po ? `Créée le ${new Date(po.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}` : 'Choisis le fournisseur et les produits.'} />
      {locked && <Note tone="warn">Cette commande est {PO_LABEL[po!.status].toLowerCase()} : elle ne se modifie plus.</Note>}
      <div className="fgrid c2">
        <label className="field"><span>Fournisseur</span>
          <select className="input" value={supplier} disabled={locked} onChange={(e) => setSupplier(e.target.value)}>
            <option value="">— Choisir —</option>{suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select></label>
        <label className="field"><span>État</span>
          <select className="input" value={status} disabled={locked} onChange={(e) => setStatus(e.target.value as PO['status'])}>
            <option value="brouillon">Brouillon</option><option value="commandee">Commandée</option><option value="annulee">Annulée</option>
            {po?.status === 'recue' && <option value="recue">Reçue</option>}
          </select></label>
      </div>
      <div className="po-items">
        <div className="po-line po-head" aria-hidden="true"><span>Produit</span><span>Quantité</span><span>Prix unitaire</span><span /></div>
        {items.map((it, i) => (
          <div key={i} className="po-line">
            <select className="input" aria-label="Produit" value={it.product_id} disabled={locked} onChange={(e) => setItem(i, { product_id: e.target.value })}>
              <option value="">— Choisir un produit —</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input className="input tab" aria-label="Quantité" inputMode="numeric" placeholder="Qté" disabled={locked} value={it.quantity || ''} onChange={(e) => setItem(i, { quantity: Number(e.target.value.replace(/\D/g, '')) })} />
            <span className="inp-unit"><input className="input tab" aria-label="Prix d’achat unitaire" inputMode="numeric" placeholder="Prix" disabled={locked} value={it.unit_cost || ''} onChange={(e) => setItem(i, { unit_cost: Number(e.target.value.replace(/\D/g, '')) })} /><em>F</em></span>
            {!locked ? <button className="icon-btn po-del" aria-label="Retirer ce produit" onClick={() => setItems(items.filter((_, j) => j !== i))}><Icon name="trash" size={17} /></button> : <span />}
          </div>
        ))}
        {!locked && <button className="btn-link" onClick={() => setItems([...items, { product_id: '', quantity: 1, unit_cost: 0 }])}><Icon name="plus" size={16} /> Ajouter un produit</button>}
      </div>
      <div className="fgrid">
        <NumField label="Transport, douane et frais" unit="F CFA" value={shipping} disabled={locked} onChange={setShipping} />
        <label className="field"><span>Arrivée prévue</span><input className="input" type="date" disabled={locked} value={expected} onChange={(e) => setExpected(e.target.value)} /></label>
      </div>
      <label className="field"><span>Note</span><input className="input" disabled={locked} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="ex. payé 50 % d’avance" /></label>
      <div className="po-total"><span>Total de la commande</span><b>{fcfa(total)}</b></div>
      {!locked && s && digits.length >= 9 && <a className="link-tile" href={digits.length === 9 ? waLink(digits, waText) : `https://wa.me/${digits}?text=${encodeURIComponent(waText)}`} target="_blank" rel="noreferrer"><Icon name="wa" size={18} /> Envoyer la commande à {s.name} par WhatsApp <Icon name="external" size={15} /></a>}
      {!locked && (askReceive
        ? <div className="note note-warn" style={{ display: 'grid' }}><span>Confirmer la réception ? Le stock de chaque produit augmente des quantités indiquées, et le prix d’achat devient le coût du produit.</span>
            <div className="row" style={{ marginTop: 8 }}><button className="btn btn-primary btn-sm" onClick={receive}>Oui, c’est reçu</button><button className="btn btn-ghost btn-sm" onClick={() => setAskReceive(false)}>Annuler</button></div></div>
        : <button className="btn btn-soft" onClick={() => setAskReceive(true)}><Icon name="check" size={16} /> Marquer comme reçue (ajoute le stock)</button>)}
      {err && <Note tone="ko">{err}</Note>}
      <ModalFoot>
        {po && <DangerConfirm label="Supprimer" question={<>Supprimer définitivement cette commande d’achat ?{po.status === 'recue' ? ' Le stock déjà ajouté ne sera pas retiré.' : ''}</>} onConfirm={remove} />}
        <button className="btn btn-ghost" onClick={onClose}>{locked ? 'Fermer' : 'Annuler'}</button>
        {!locked && <button className="btn btn-primary" disabled={busy} onClick={async () => { if (await save()) onSaved(); }}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>}
      </ModalFoot>
    </Modal>
  );
}

function SupplierList({ suppliers, reload }: { suppliers: Supplier[]; reload: () => void }) {
  const [edit, setEdit] = useState<Supplier | 'new' | null>(null);
  return (
    <>
      <Panel icon="users" title="Mes fournisseurs" subtitle="Leur délai de livraison sert au calcul du stock à commander."
        action={<button className="btn btn-primary btn-sm" onClick={() => setEdit('new')}><Icon name="plus" size={16} /> Ajouter un fournisseur</button>}>
        {suppliers.length === 0 ? <EmptyState icon="users" title="Aucun fournisseur">Ajoute tes fournisseurs (Dakar, Chine, Dubaï…) avec leur délai de livraison.</EmptyState> : (
          <div className="tablewrap"><table className="t rt">
            <thead><tr><th>Fournisseur</th><th>Téléphone</th><th>Lieu</th><th>Délai</th><th></th></tr></thead>
            <tbody>{suppliers.map((s) => (
              <tr key={s.id}><td className="head"><div className="who-cell"><b>{s.name}</b>{s.notes && <span className="muted">{s.notes}</span>}</div></td><td data-label="Téléphone">{s.phone || '—'}</td>
                <td data-label="Lieu">{[s.city, s.country].filter(Boolean).join(', ') || '—'}</td><td data-label="Délai" className="tab">{s.lead_days} j</td>
                <td className="acts"><button className="btn btn-ghost btn-sm" onClick={() => setEdit(s)}><Icon name="edit" size={15} /> Modifier</button></td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Panel>
      {edit && <SupplierEdit s={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </>
  );
}

function SupplierEdit({ s, onClose, onSaved }: { s: Supplier | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: s?.name ?? '', phone: s?.phone ?? '', city: s?.city ?? '', country: s?.country ?? '', lead_days: String(s?.lead_days ?? 7), notes: s?.notes ?? '' });
  const [err, setErr] = useState<string | null>(null);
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
      <ModalHead icon="users" title={s ? `Modifier « ${s.name} »` : 'Nouveau fournisseur'} />
      <div className="fgrid c2">
        <div className="full">{field('name', 'Nom', { maxLength: 80 })}</div>
        <div className="full">{field('phone', 'Téléphone / WhatsApp', { inputMode: 'tel', maxLength: 30, placeholder: 'avec l’indicatif si étranger' })}</div>
        {field('city', 'Ville', { maxLength: 60 })}
        {field('country', 'Pays', { maxLength: 60 })}
        <NumField label="Délai de livraison" unit="jours" value={f.lead_days} onChange={(v) => setF({ ...f, lead_days: v })} />
        <label className="field full"><span>Notes</span><textarea className="input textarea" rows={2} maxLength={500} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="conditions, minimum de commande…" /></label>
      </div>
      {err && <Note tone="ko">{err}</Note>}
      <ModalFoot>
        {s && <DangerConfirm label="Supprimer" question={`Supprimer définitivement « ${s.name} » ? Ses commandes d’achat restent, sans fournisseur.`} onConfirm={remove} />}
        <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" onClick={save}>Enregistrer</button>
      </ModalFoot>
    </Modal>
  );
}
