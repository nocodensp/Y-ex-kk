import { useEffect, useState } from 'react';
import { supabase, errorMessage, type Order, type Profile, type Zone } from '../../lib/supabase';
import { useOrders } from '../../lib/useOrders';
import { fcfa, itemsLabel, minutesSince, phone as fmtPhone, startOfToday, telLink, timeAgo, waLink } from '../../lib/format';
import { useAuth } from '../../lib/auth';
import { Empty, Icon, Modal, Spinner, StatusPill } from '../../components/ui';
import { shopName } from '../../lib/settings';

const CANCEL_REASONS = ['A changé d\'avis', 'Trop cher', 'Commande en double', 'Faux numéro', 'Ne livre pas dans sa zone', 'Autre'];

export default function Calls() {
  const [tick, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 30000); return () => clearInterval(t); }, []);

  const { orders, loading, error, reload } = useOrders({
    build: (q) => q.in('status', ['nouvelle', 'a_rappeler', 'echec']).order('next_call_at', { ascending: true }),
    alertWhen: (o, prev) => (!prev ? `${o.is_preorder ? 'Produit arrivé, réservation à appeler' : 'Nouvelle commande'} : ${o.customer_name} — ${itemsLabel(o)}` : null),
  });
  const [zones, setZones] = useState<Zone[]>([]);
  const [members, setMembers] = useState<Pick<Profile, 'id' | 'full_name'>[]>([]);
  useEffect(() => { supabase.from('zones').select('*').eq('active', true).order('sort_order').then(({ data }) => setZones((data ?? []) as Zone[])); }, []);
  useEffect(() => { supabase.from('profiles').select('id,full_name').then(({ data }) => setMembers((data ?? []) as Pick<Profile, 'id' | 'full_name'>[])); }, []);

  const { profile } = useAuth();
  const [mine, setMine] = useState({ confirmed: 0, cancelled: 0 });
  useEffect(() => {
    if (!profile) return;
    supabase.from('orders').select('status,confirmed_at').eq('agent_id', profile.id).gte('updated_at', startOfToday())
      .then(({ data }) => {
        const rows = (data ?? []) as Pick<Order, 'status' | 'confirmed_at'>[];
        setMine({
          confirmed: rows.filter((r) => r.confirmed_at && r.confirmed_at >= startOfToday()).length,
          cancelled: rows.filter((r) => r.status === 'annulee').length,
        });
      });
  }, [profile, orders]);

  const now = Date.now() + tick * 0;
  const due = orders.filter((o) => new Date(o.next_call_at).getTime() <= now);
  const later = orders.filter((o) => new Date(o.next_call_at).getTime() > now);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>À appeler</h1>
          <p className="muted small">La plus ancienne en haut. Appelle, puis choisis le résultat de l'appel.</p>
        </div>
      </div>
      <div className="kpis">
        <div className="kpi"><span className="l">À appeler maintenant</span><span className="v" style={{ color: due.length ? 'var(--braise)' : undefined }}>{due.length}</span></div>
        <div className="kpi"><span className="l">Plus tard</span><span className="v">{later.length}</span></div>
        <div className="kpi"><span className="l">Confirmées par toi aujourd'hui</span><span className="v" style={{ color: 'var(--ok)' }}>{mine.confirmed}</span></div>
        <div className="kpi"><span className="l">Annulées par toi</span><span className="v">{mine.cancelled}</span></div>
      </div>
      {error && <div className="alert alert-ko">{error}</div>}
      {loading ? <Spinner /> : due.length === 0 ? (
        <div className="card"><Empty title="Aucune commande à appeler">Les nouvelles commandes apparaîtront ici avec une alerte sonore.</Empty></div>
      ) : (
        <div className="olist">{due.map((o) => <CallCard key={o.id} o={o} zones={zones} members={members} me={profile?.id ?? ''} onDone={reload} />)}</div>
      )}
      {later.length > 0 && (
        <>
          <h2 style={{ fontSize: 18, marginTop: 8 }}>À rappeler plus tard</h2>
          <div className="olist">{later.map((o) => <CallCard key={o.id} o={o} zones={zones} members={members} me={profile?.id ?? ''} onDone={reload} />)}</div>
        </>
      )}
      <Confirmed />
    </>
  );
}

/** Commandes déjà confirmées, encore annulables si le client change d'avis avant la livraison */
function Confirmed() {
  const { orders, reload } = useOrders({ build: (q) => q.in('status', ['confirmee', 'en_route']).order('confirmed_at', { ascending: false }) });
  const [target, setTarget] = useState<Order | null>(null);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  if (orders.length === 0) return null;
  async function cancel() {
    if (!target) return;
    setErr(null);
    const { error } = await supabase.rpc('cancel_order', { p_order: target.id, p_reason: reason });
    if (error) { setErr(errorMessage(error)); return; }
    setTarget(null); setReason(''); reload();
  }
  return (
    <details className="card">
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Confirmées, pas encore livrées ({orders.length})</summary>
      <div className="stack" style={{ marginTop: 12 }}>
        {orders.map((o) => (
          <div key={o.id} className="row" style={{ justifyContent: 'space-between', borderTop: '1px solid var(--ligne)', paddingTop: 10 }}>
            <span className="small"><b>{o.customer_name}</b> · {itemsLabel(o)} · {o.zone_label} <StatusPill status={o.status} /></span>
            <button className="btn btn-ko btn-sm" onClick={() => setTarget(o)}>Annuler</button>
          </div>
        ))}
      </div>
      {target && (
        <Modal label="Annuler la commande" onClose={() => setTarget(null)}>
          <h2>Annuler {target.ref} ?</h2>
          <p className="small muted">{target.customer_name} · {itemsLabel(target)}. Le stock est rendu et le livreur ne verra plus ce colis.</p>
          <div className="filters">
            {CANCEL_REASONS.map((r) => <button key={r} type="button" className={`chip ${reason === r ? 'on' : ''}`} onClick={() => setReason(r)}>{r}</button>)}
          </div>
          {err && <div className="alert alert-ko">{err}</div>}
          <button className="btn btn-ko btn-block" disabled={!reason} onClick={cancel}>Annuler la commande</button>
          <button className="btn btn-ghost btn-block" onClick={() => setTarget(null)}>Retour</button>
        </Modal>
      )}
    </details>
  );
}

type Flag = { level: 'surveiller' | 'bloque'; note: string } | null;
function History({ phone, flag }: { phone: string; flag: Flag }) {
  const [h, setH] = useState<{ total: number; livrees: number; annulees: number; echecs: number } | null>(null);
  useEffect(() => {
    supabase.rpc('customer_history', { p_phone: phone }).then(({ data }) => setH(data));
  }, [phone]);
  const alertBox = flag
    ? <div className={`alert ${flag.level === 'bloque' ? 'alert-ko' : 'alert-warn'}`}><b>{flag.level === 'bloque' ? 'Client signalé : ne plus livrer. Annule la commande avec ce motif.' : 'Client à surveiller.'}</b>{flag.note ? ` ${flag.note}` : ''}</div>
    : h && h.echecs >= 2 ? <div className="alert alert-warn"><b>Attention :</b> ce client a déjà refusé {h.echecs} colis. Confirme bien l’adresse et l’heure, ou demande un acompte.</div> : null;
  if (!h || h.total <= 1) return <>{alertBox}<div className="hist"><span>Nouveau client</span></div></>;
  return (
    <>{alertBox}<div className="hist">
      <span>{h.total} commandes</span>
      {h.livrees > 0 && <span className="good">{h.livrees} livrée{h.livrees > 1 ? 's' : ''}</span>}
      {h.echecs > 0 && <span className="bad">{h.echecs} échec{h.echecs > 1 ? 's' : ''} à la livraison</span>}
      {h.annulees > 0 && <span className="bad">{h.annulees} annulée{h.annulees > 1 ? 's' : ''}</span>}
    </div></>
  );
}

function CallCard({ o, zones, members, me, onDone }: { o: Order; zones: Zone[]; members: Pick<Profile, 'id' | 'full_name'>[]; me: string; onDone: () => void }) {
  const [mode, setMode] = useState<null | 'confirm' | 'cancel'>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [qty, setQty] = useState(o.quantity);
  const [zone, setZone] = useState(o.zone_id ?? '');
  const [landmark, setLandmark] = useState(o.landmark);
  const [customFee, setCustomFee] = useState(o.zone_id ? '' : String(o.delivery_fee || ''));
  const [reason, setReason] = useState('');
  const [claimBusy, setClaimBusy] = useState(false);
  const [flag, setFlag] = useState<Flag>(null);
  useEffect(() => {
    supabase.rpc('client_historique', { p_phone: o.customer_phone }).then(({ data }) => setFlag((data as { flag?: Flag } | null)?.flag ?? null));
  }, [o.customer_phone]);
  const blocked = flag?.level === 'bloque';
  const late = o.status === 'nouvelle' && minutesSince(o.created_at) > 30;
  const claimFresh = Boolean(o.call_claimed_at && Date.now() - new Date(o.call_claimed_at).getTime() < 15 * 60 * 1000);
  const owned = o.call_claimed_by === me && claimFresh;
  const claimedByOther = Boolean(o.call_claimed_by && o.call_claimed_by !== me && claimFresh);
  const claimName = members.find((member) => member.id === o.call_claimed_by)?.full_name ?? 'un autre membre';

  async function claim() {
    setClaimBusy(true); setErr(null);
    const { error } = await supabase.rpc('claim_order_call', { p_order: o.id });
    setClaimBusy(false);
    if (error) { setErr(errorMessage(error)); return; }
    onDone();
  }

  async function act(action: 'confirmer' | 'pas_de_reponse' | 'annuler') {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc('agent_action', {
      p_order: o.id, p_action: action,
      p_reason: action === 'annuler' ? reason : null,
      p_quantity: action === 'confirmer' ? qty : null,
      p_zone_id: action === 'confirmer' && zone ? zone : null,
      p_landmark: action === 'confirmer' ? landmark : null,
      p_delivery_fee: action === 'confirmer' && !zone ? Number(customFee || 0) : null,
    });
    setBusy(false);
    if (error) { setErr(errorMessage(error)); return; }
    setMode(null);
    onDone();
  }

  const zoneFee = o.offer_label.includes('Livraison offerte') ? 0 : zone ? (zones.find((z) => z.id === zone)?.delivery_fee ?? o.delivery_fee) : Number(customFee || 0);

  return (
    <article className={`ocard ${late ? 'late' : ''}`}>
      <div className="top">
        <div>
          <div className="name">{o.customer_name}</div>
          <div className="meta">{o.ref} · {timeAgo(o.created_at)}{o.call_attempts > 0 ? ` · ${o.call_attempts} appel${o.call_attempts > 1 ? 's' : ''} sans réponse` : ''}</div>
        </div>
        <StatusPill status={o.status} />
      </div>
      {o.status === 'echec' && o.failure_reason && <div className="alert alert-ko">Échec de livraison : {o.failure_reason}</div>}
      {o.is_preorder && <div className="alert alert-info">Réservation : le produit vient d'arriver. Préviens le client et confirme la livraison.</div>}
      <div className="prod"><span>{itemsLabel(o)}</span><b>{fcfa(o.total)}</b></div>
      {o.offer_label && <div className="offer-tags"><span className="offer-tag">{o.offer_label}</span></div>}
      <div className="meta" style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
        <Icon name="pin" size={16} /><span><b style={{ color: 'var(--encre)' }}>{o.zone_label}</b>{o.landmark ? ` — ${o.landmark}` : ''}{!o.zone_id ? ' · frais de livraison à fixer' : ''}</span>
      </div>
      {o.message && <div className="msg">« {o.message} »</div>}
      <History phone={o.customer_phone} flag={flag} />
      {claimedByOther ? <div className="alert alert-warn">Appel pris en charge par {claimName}. La réservation expire après 15 minutes.</div> : (
        <div className="actions">
          {!owned && <button className="btn btn-primary" onClick={claim} disabled={claimBusy}><Icon name="phone" /> {claimBusy ? 'Prise en charge…' : 'Prendre en charge cet appel'}</button>}
          {owned && <span className="pill st-confirmee">Appel pris en charge par toi · 15 min</span>}
        </div>
      )}
      {owned && (
      <>
      <div className="actions">
        <a className="btn btn-primary" href={telLink(o.customer_phone)}><Icon name="phone" /> {fmtPhone(o.customer_phone)}</a>
        <a className="btn btn-soft" href={waLink(o.customer_phone, `Bonjour ${o.customer_name}, c'est ${shopName()} pour votre commande ${o.ref} (${o.product_name}).`)} target="_blank" rel="noreferrer"><Icon name="wa" /> WhatsApp</a>
      </div>
      <div className="actions">
        {!blocked && <button className="btn btn-ok" onClick={() => setMode('confirm')} disabled={busy}><Icon name="check" /> Confirmée</button>}
        <button className="btn btn-soft" onClick={() => act('pas_de_reponse')} disabled={busy}>Pas de réponse</button>
        <button className="btn btn-ko" onClick={() => { if (blocked) setReason('Client signalé : ne plus livrer'); setMode('cancel'); }} disabled={busy}><Icon name="x" /> Annuler</button>
      </div>
      </>
      )}
      {err && !mode && <div className="alert alert-ko">{err}</div>}

      {mode === 'confirm' && (
        <Modal label="Confirmer la commande" onClose={() => setMode(null)}>
          <h2>Le client confirme ?</h2>
          <p className="small muted">Corrige si besoin, puis envoie au livreur.</p>
          <label className="field"><span>Quantité</span>
            <div className="qty">
              <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))}>−</button>
              <output>{qty}</output>
              <button type="button" onClick={() => setQty((q) => Math.min(20, q + 1))}>+</button>
            </div>
          </label>
          <label className="field"><span>Quartier</span>
            <select className="select" value={zone} onChange={(e) => setZone(e.target.value)}>
              {!o.zone_id && <option value="">{o.zone_label} (hors liste)</option>}
              {zones.map((z) => <option key={z.id} value={z.id}>{z.name} — {fcfa(z.delivery_fee)}</option>)}
            </select>
          </label>
          {!zone && (
            <label className="field"><span>Frais de livraison convenus (F CFA)</span>
              <input className="input tab" inputMode="numeric" value={customFee} onChange={(e) => setCustomFee(e.target.value.replace(/\D/g, ''))} placeholder="3000" />
              <small>Quartier hors liste ({o.zone_label}) : indique les frais annoncés au client.</small>
            </label>
          )}
          <label className="field"><span>Point de repère</span>
            <input className="input" value={landmark} onChange={(e) => setLandmark(e.target.value)} />
          </label>
          <div className="sum tab"><div className="tot"><span>Le livreur encaissera</span><span>{fcfa(o.unit_price * qty + zoneFee)}</span></div></div>
          {err && <div className="alert alert-ko">{err}</div>}
          <button className="btn btn-ok btn-block" onClick={() => act('confirmer')} disabled={busy}>{busy ? 'Envoi…' : 'Confirmer et envoyer au livreur'}</button>
          <button className="btn btn-ghost btn-block" onClick={() => setMode(null)}>Retour</button>
        </Modal>
      )}
      {mode === 'cancel' && (
        <Modal label="Annuler la commande" onClose={() => setMode(null)}>
          <h2>Pourquoi annuler ?</h2>
          <div className="filters">
            {(blocked ? ['Client signalé : ne plus livrer', ...CANCEL_REASONS] : CANCEL_REASONS).map((r) => <button key={r} type="button" className={`chip ${reason === r ? 'on' : ''}`} onClick={() => setReason(r)}>{r}</button>)}
          </div>
          {err && <div className="alert alert-ko">{err}</div>}
          <button className="btn btn-ko btn-block" onClick={() => act('annuler')} disabled={busy || !reason}>Annuler la commande</button>
          <button className="btn btn-ghost btn-block" onClick={() => setMode(null)}>Retour</button>
        </Modal>
      )}
    </article>
  );
}
