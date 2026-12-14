import { useEffect, useMemo, useState } from 'react';
import { supabase, errorMessage, type Order, type OrderStatus, type Profile } from '../../lib/supabase';
import { useOrders } from '../../lib/useOrders';
import { fcfa, itemsLabel, PAYMENT_LABEL, phone as fmtPhone, SOURCE_LABEL, STATUS_LABEL, telLink } from '../../lib/format';
import { Empty, Icon, Modal, Spinner, StatusPill } from '../../components/ui';

const FILTERS: { key: string; label: string; st: OrderStatus[] | null }[] = [
  { key: 'all', label: 'Toutes', st: null },
  { key: 'pre', label: 'Réservations', st: ['precommande'] },
  { key: 'call', label: 'À appeler', st: ['nouvelle', 'a_rappeler', 'echec'] },
  { key: 'deliv', label: 'En livraison', st: ['confirmee', 'en_route'] },
  { key: 'done', label: 'Livrées', st: ['livree'] },
  { key: 'cancel', label: 'Annulées', st: ['annulee'] },
];

interface Event { id: number; to_status: OrderStatus; note: string | null; created_at: string; actor_id: string | null }

export default function Orders() {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [days, setDays] = useState(7);
  const since = useMemo(() => new Date(Date.now() - days * 86400000).toISOString(), [days]);
  const { orders, loading, reload } = useOrders({
    build: (q) => q.gte('created_at', since).order('created_at', { ascending: false }).limit(500),
    deps: [since],
  });
  const [team, setTeam] = useState<Profile[]>([]);
  const [open, setOpen] = useState<Order | null>(null);
  useEffect(() => { supabase.from('profiles').select('*').then(({ data }) => setTeam((data ?? []) as Profile[])); }, []);
  const name = (id: string | null) => team.find((p) => p.id === id)?.full_name ?? '—';

  const f = FILTERS.find((x) => x.key === filter)!;
  const q = search.trim().toLowerCase().replace(/\s/g, '');
  const list = orders.filter((o) => (!f.st || f.st.includes(o.status))
    && (!q || o.customer_phone.includes(q) || o.customer_name.toLowerCase().replace(/\s/g, '').includes(q) || o.ref.toLowerCase().includes(q)));

  return (
    <>
      <div className="page-head">
        <h1>Commandes</h1>
        <div className="row page-tools">
          <input className="input" type="search" enterKeyHint="search" style={{ minHeight: 40, width: 220 }} placeholder="Nom, numéro ou YN-…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="select" style={{ minHeight: 40, width: 'auto' }} value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={1}>24 h</option><option value={7}>7 jours</option><option value={30}>30 jours</option><option value={90}>90 jours</option>
          </select>
        </div>
      </div>
      <div className="filters filters-scroll">
        {FILTERS.map((x) => <button key={x.key} className={`chip ${filter === x.key ? 'on' : ''}`} onClick={() => setFilter(x.key)}>{x.label}</button>)}
      </div>
      {loading ? <Spinner /> : list.length === 0 ? <div className="card"><Empty title="Aucune commande" /></div> : (
        <div className="tablewrap">
          <table className="t rt orders-rt">
            <thead><tr><th>Réf.</th><th>Client</th><th>Produit</th><th>Total</th><th>Zone</th><th>Statut</th><th>Livreur</th><th>Source</th><th>Date</th></tr></thead>
            <tbody>
              {list.map((o) => (
                <tr key={o.id} className="click" onClick={() => setOpen(o)}>
                  <td data-label="Réf." className="tab o-ref">{o.ref}</td>
                  <td data-label="Client" className="head o-client"><b style={{ fontWeight: 600 }}>{o.customer_name}</b><div className="muted small tab">{fmtPhone(o.customer_phone)}</div></td>
                  <td data-label="Produit" className="o-prod">{itemsLabel(o)}{o.offer_label ? <><br /><span className="small muted">{o.offer_label}</span></> : null}</td>
                  <td data-label="Total" className="tab o-total" style={{ whiteSpace: 'nowrap' }}>{fcfa(o.total)}</td>
                  <td data-label="Zone" className="o-zone">{o.zone_label}</td>
                  <td data-label="Statut" className="o-status"><StatusPill status={o.status} /></td>
                  <td data-label="Livreur" className="o-driver">{o.driver_id ? name(o.driver_id) : <span className="muted">—</span>}</td>
                  <td data-label="Source" className="o-src">{SOURCE_LABEL[o.source] ?? o.source}</td>
                  <td data-label="Date" className="tab small o-date" style={{ whiteSpace: 'nowrap' }}>{new Date(o.created_at).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <OrderDetail o={orders.find((x) => x.id === open.id) ?? open} team={team} onClose={() => setOpen(null)} onChange={reload} />}
    </>
  );
}

function OrderDetail({ o, team, onClose, onChange }: { o: Order; team: Profile[]; onClose: () => void; onChange: () => void }) {
  const [events, setEvents] = useState<Event[]>([]);
  const [driver, setDriver] = useState(o.driver_id ?? '');
  const [err, setErr] = useState<string | null>(null);
  const drivers = team.filter((p) => p.active && (p.is_owner || p.permissions.includes('livraison')));
  const who = (id: string | null) => (id ? team.find((p) => p.id === id)?.full_name ?? 'Équipe' : 'Client');

  useEffect(() => {
    supabase.from('order_events').select('*').eq('order_id', o.id).order('created_at').then(({ data }) => setEvents((data ?? []) as Event[]));
  }, [o.id, o.status]);

  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  async function cancel() {
    setErr(null);
    const { error } = await supabase.rpc('cancel_order', { p_order: o.id, p_reason: reason });
    if (error) setErr(errorMessage(error)); else { setCancelling(false); onChange(); }
  }

  async function assign() {
    setErr(null);
    const { error } = await supabase.rpc('assign_driver', { p_order: o.id, p_driver: driver || null });
    if (error) setErr(errorMessage(error)); else onChange();
  }

  return (
    <Modal label={`Commande ${o.ref}`} onClose={onClose} wide>
      <div className="row" style={{ justifyContent: 'space-between' }}><h2>{o.ref}</h2><StatusPill status={o.status} /></div>
      <div className="sum tab">
        <div><span>Client</span><b>{o.customer_name}</b></div>
        <div><span>Téléphone</span><a href={telLink(o.customer_phone)}>{fmtPhone(o.customer_phone)}</a></div>
        <div><span>Livraison</span><b style={{ textAlign: 'right' }}>{o.zone_label}{o.landmark ? ` — ${o.landmark}` : ''}</b></div>
        <div><span>{itemsLabel(o)}</span><span>{fcfa(o.unit_price * o.quantity)}</span></div>
        <div><span>Frais de livraison</span><span>{fcfa(o.delivery_fee)}</span></div>
        <div className="tot"><span>Total</span><span>{fcfa(o.total)}</span></div>
        {o.payment_method && <div><span>Payé par</span><b>{PAYMENT_LABEL[o.payment_method]}</b></div>}
        {o.status === 'livree' && o.driver_id && <div><span>Remise à la boutique</span><b>{o.cash_remitted_at ? `${fcfa(o.cash_remitted_amount ?? 0)} · ${new Date(o.cash_remitted_at).toLocaleString('fr-FR')}` : `À récupérer · ${fcfa(o.total)}`}</b></div>}
        {o.cash_remittance_note && <div><span>Note de caisse</span><b>{o.cash_remittance_note}</b></div>}
        {o.cancel_reason && <div><span>Motif d'annulation</span><b>{o.cancel_reason}</b></div>}
      </div>
      {o.message && <div className="msg" style={{ fontSize: 14, padding: '10px 12px', borderLeft: '3px solid var(--orange)', background: 'var(--surface-2)' }}>« {o.message} »</div>}
      {(o.status === 'confirmee' || o.status === 'en_route') && (
        <div className="field">
          <span>Livreur</span>
          <div className="row">
            <select className="select" style={{ flex: 1 }} value={driver} onChange={(e) => setDriver(e.target.value)}>
              <option value="">Aucun</option>
              {drivers.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
            </select>
            <button className="btn btn-primary btn-sm" onClick={assign} disabled={driver === (o.driver_id ?? '')}>Attribuer</button>
          </div>
        </div>
      )}
      {err && <div className="alert alert-ko">{err}</div>}
      {o.status !== 'livree' && o.status !== 'annulee' && (
        cancelling ? (
          <div className="field">
            <span>Pourquoi annuler cette commande ?</span>
            <div className="filters">
              {['Le client a changé d\'avis', 'Produit indisponible', 'Commande en double', 'Client injoignable', 'Autre'].map((r) => (
                <button key={r} type="button" className={`chip ${reason === r ? 'on' : ''}`} onClick={() => setReason(r)}>{r}</button>
              ))}
            </div>
            <div className="row">
              <button className="btn btn-ko btn-sm" disabled={!reason} onClick={cancel}>Confirmer l'annulation</button>
              <button className="btn btn-ghost btn-sm" onClick={() => { setCancelling(false); setReason(''); }}>Retour</button>
            </div>
            <small>Le stock réservé est rendu et le livreur ne voit plus ce colis.</small>
          </div>
        ) : (
          <button className="btn btn-ko btn-sm" style={{ justifySelf: 'start' }} onClick={() => setCancelling(true)}><Icon name="x" size={16} /> Annuler la commande</button>
        )
      )}
      <div className="stack" style={{ gap: 8 }}>
        <b style={{ fontFamily: 'var(--display)', color: 'var(--violet)' }}>Historique</b>
        {events.map((e) => (
          <div key={e.id} className="row small" style={{ alignItems: 'flex-start', gap: 8 }}>
            <Icon name="check" size={16} />
            <span style={{ flex: 1 }}><b>{STATUS_LABEL[e.to_status]}</b>{e.note ? ` — ${e.note}` : ''}<br /><span className="muted">{who(e.actor_id)} · {new Date(e.created_at).toLocaleString('fr-FR')}</span></span>
          </div>
        ))}
      </div>
      <button className="btn btn-ghost btn-block" onClick={onClose}>Fermer</button>
    </Modal>
  );
}
