import { useEffect, useState } from 'react';
import { supabase, errorMessage, type Order, type Zone } from '../../lib/supabase';
import { directionsLink } from '../../lib/geo';
import { useOrders } from '../../lib/useOrders';
import { useAuth } from '../../lib/auth';
import { fcfa, itemsLabel, PAYMENT_LABEL, phone as fmtPhone, startOfToday, telLink, waLink } from '../../lib/format';
import { Empty, Icon, Modal, Spinner, StatusPill } from '../../components/ui';
import { shopName } from '../../lib/settings';
import { endTour, notePoint, startTour, useTracking, type TrackState } from '../../lib/tracking';

const FAIL_REASONS = ['Client injoignable', 'Client absent', 'Refus du produit', 'Pas d\'argent sur place', 'Reporté à plus tard', 'Adresse introuvable'];

export default function Deliveries() {
  const { profile } = useAuth();
  const me = profile?.id ?? '';
  const today = startOfToday();
  const { orders, loading, error, reload } = useOrders({
    build: (q) => q.eq('driver_id', me)
      .or(`status.in.(confirmee,en_route),and(status.eq.livree,delivered_at.gte.${today}),and(status.eq.livree,cash_remitted_at.is.null)`)
      .order('zone_label').order('confirmed_at'),
    alertWhen: (o, prev) => (!prev && o.status === 'confirmee' ? `Nouvelle livraison : ${o.customer_name} — ${o.zone_label}` : null),
    deps: [me, today],
  });

  const todo = orders.filter((o) => o.status === 'confirmee' || o.status === 'en_route');
  const done = orders.filter((o) => o.status === 'livree' && o.delivered_at && o.delivered_at >= today);
  const cash = done.reduce((s, o) => s + o.total, 0);
  // tout l'argent pas encore confirmé par la boutique, quel que soit le jour de la livraison
  const unremitted = orders.filter((o) => o.status === 'livree' && !o.cash_remitted_at);
  const cashToRemit = unremitted.reduce((s, o) => s + o.total, 0);
  const toDeclare = unremitted.filter((o) => !o.cash_declared_at);
  const declared = unremitted.filter((o) => o.cash_declared_at);
  const declaredTotal = declared.reduce((s, o) => s + o.total, 0);
  const [declaring, setDeclaring] = useState(false);
  const deliveryFees = done.reduce((s, o) => s + o.delivery_fee, 0);
  const payoutDue = done.filter((o) => !o.driver_fee_paid_at).reduce((s, o) => s + o.delivery_fee, 0);
  const payoutPaid = deliveryFees - payoutDue;
  const t = useTracking(me);
  const [zones, setZones] = useState<Zone[]>([]);
  useEffect(() => { void supabase.from('zones').select('*').then(({ data }) => setZones((data ?? []) as Zone[])); }, []);
  const zoneFor = (o: Order) => zones.find((z) => z.id === o.zone_id) ?? zones.find((z) => z.name === o.zone_label);
  const byZone = todo.reduce<Record<string, Order[]>>((acc, o) => { (acc[o.zone_label] ??= []).push(o); return acc; }, {});

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Mes livraisons</h1>
          <p className="muted small">Regroupées par quartier. Appelle le client en arrivant.</p>
        </div>
      </div>
      <div className="kpis">
        <div className="kpi"><span className="l">À livrer</span><span className="v" style={{ color: todo.length ? 'var(--braise)' : undefined }}>{todo.length}</span></div>
        <div className="kpi"><span className="l">Livrées aujourd'hui</span><span className="v" style={{ color: 'var(--ok)' }}>{done.length}</span></div>
        <div className="kpi"><span className="l">Encaissé aujourd'hui</span><span className="v" style={{ fontSize: 22 }}>{fcfa(cash)}</span></div>
        <div className="kpi"><span className="l">À remettre à la boutique</span><span className="v" style={{ fontSize: 22, color: cashToRemit ? 'var(--braise)' : 'var(--ok)' }}>{fcfa(cashToRemit)}</span><span className="s">{declared.length ? `${fcfa(declaredTotal)} envoyés, en attente de confirmation` : "tant que la boutique n'a pas confirmé"}</span></div>
        <div className="kpi"><span className="l">Frais gagnés aujourd'hui</span><span className="v" style={{ fontSize: 22 }}>{fcfa(deliveryFees)}</span><span className="s">{fcfa(payoutDue)} à recevoir · {fcfa(payoutPaid)} déjà versés</span></div>
      </div>
      <TourBar t={t} pending={todo.length} />
      {error && <div className="alert alert-ko">{error}</div>}
      {loading ? <Spinner /> : todo.length === 0 ? (
        <div className="card"><Empty title="Rien à livrer pour l'instant">Tu recevras une alerte dès qu'une commande de ta zone est confirmée.</Empty></div>
      ) : Object.entries(byZone).map(([zone, list]) => (
        <section key={zone} className="stack">
          <h2 style={{ fontSize: 17, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><Icon name="pin" /> {zone} <span className="muted small">({list.length})</span>
            {(() => { const z = zoneFor(list[0]); return z?.center_lat != null && z.center_lng != null
              ? <a className="btn btn-soft btn-sm" href={directionsLink({ lat: z.center_lat, lng: z.center_lng })} target="_blank" rel="noreferrer">Itinéraire vers ce secteur</a> : null; })()}</h2>
          <div className="olist">{list.map((o) => <DeliveryCard key={o.id} o={o} onDone={reload} tracking={t.active} />)}</div>
        </section>
      ))}
      {done.length > 0 && (
        <details className="card">
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Livrées aujourd'hui ({done.length})</summary>
          <div className="stack" style={{ marginTop: 10 }}>
            {done.map((o) => (
              <div key={o.id} className="row small" style={{ justifyContent: 'space-between' }}>
                <span>{o.customer_name} · {itemsLabel(o)} · {o.zone_label}</span>
                <span className="tab"><b>{fcfa(o.total)}</b> encaissés · {o.cash_remitted_at ? 'reçu par la boutique' : o.cash_declared_at ? 'envoyé, à confirmer par la boutique' : 'à remettre'} · <b>{fcfa(o.delivery_fee)}</b> frais · {o.driver_fee_paid_at ? 'réglés' : 'à recevoir'} · {PAYMENT_LABEL[o.payment_method ?? ''] ?? ''}</span>
              </div>
            ))}
          </div>
        </details>
      )}
      <div className="cash" style={{ marginInline: 'calc(-1 * max(16px, env(safe-area-inset-left)))', borderRadius: 0 }}>
        <span><Icon name="wallet" /> Reste à remettre à la boutique</span>
        <b className="tab">{fcfa(cashToRemit)}</b>
        {toDeclare.length > 0 && <button className="btn btn-buy btn-sm" onClick={() => setDeclaring(true)}>J'ai envoyé l'argent</button>}
      </div>
      {declaring && <DeclareCash orders={toDeclare} onClose={() => setDeclaring(false)} onDone={() => { setDeclaring(false); reload(); }} />}
    </>
  );
}

const SEND_METHODS: Record<string, string> = { especes: 'En main propre', wave: 'Wave', orange_money: 'Orange Money', autre: 'Autre' };

function DeclareCash({ orders, onClose, onDone }: { orders: Order[]; onClose: () => void; onDone: () => void }) {
  const [method, setMethod] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const total = orders.reduce((s, o) => s + o.total, 0);
  async function send() {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc('declare_cash_sent', { p_orders: orders.map((o) => o.id), p_method: method, p_note: note || null });
    setBusy(false);
    if (error) { setErr(errorMessage(error)); return; }
    onDone();
  }
  return (
    <Modal label="Argent envoyé à la boutique" onClose={onClose}>
      <h2>Tu as envoyé l'argent ?</h2>
      <p><b className="tab">{fcfa(total)}</b> pour {orders.length} livraison{orders.length > 1 ? 's' : ''} : {orders.map((o) => o.ref).join(', ')}.</p>
      <p className="small muted">La boutique reçoit une alerte. Elle vérifie qu'elle a bien reçu l'argent, puis confirme : tu seras prévenu.</p>
      <div className="filters">
        {Object.entries(SEND_METHODS).map(([k, v]) => <button key={k} type="button" className={`chip ${method === k ? 'on' : ''}`} onClick={() => setMethod(k)}>{v}</button>)}
      </div>
      <label className="field"><span>Précision (facultatif)</span><input className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Ex. : remis à Awa au bureau, numéro de transaction…" /></label>
      {err && <div className="alert alert-ko">{err}</div>}
      <button className="btn btn-ok btn-block" onClick={send} disabled={busy || !method}>{busy ? 'Envoi…' : "Oui, j'ai envoyé l'argent"}</button>
      <button className="btn btn-ghost btn-block" onClick={onClose}>Retour</button>
    </Modal>
  );
}

function DeliveryCard({ o, onDone, tracking }: { o: Order; onDone: () => void; tracking: boolean }) {
  const [mode, setMode] = useState<null | 'paid' | 'fail'>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [payment, setPayment] = useState('');
  const [reason, setReason] = useState('');

  async function act(action: 'en_route' | 'livree' | 'echec') {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc('driver_action', {
      p_order: o.id, p_action: action,
      p_payment: action === 'livree' ? payment : null,
      p_reason: action === 'echec' ? reason : null,
    });
    setBusy(false);
    if (error) { setErr(errorMessage(error)); return; }
    void notePoint(o.id, action); // position du colis, en arrière-plan
    setMode(null);
    onDone();
  }

  return (
    <article className="ocard">
      <div className="top">
        <div>
          <div className="name">{o.customer_name}</div>
          <div className="meta">{o.ref}</div>
        </div>
        <StatusPill status={o.status} />
      </div>
      <div className="prod"><span>{itemsLabel(o)}</span><b>À encaisser : {fcfa(o.total)}</b></div>
      <div className="small alert alert-warn"><b>{fcfa(o.delivery_fee)}</b> de frais de livraison pour {o.zone_label} te reviennent une fois la commande livrée.</div>
      {o.landmark && <div className="meta" style={{ display: 'flex', gap: 6 }}><Icon name="pin" size={16} /><span>{o.landmark}</span></div>}
      {o.message && <div className="msg">« {o.message} »</div>}
      <div className="actions">
        <a className="btn btn-primary" href={telLink(o.customer_phone)}><Icon name="phone" /> {fmtPhone(o.customer_phone)}</a>
        <a className="btn btn-soft" href={waLink(o.customer_phone, `Bonjour ${o.customer_name}, c'est le livreur ${shopName()}. J'arrive avec votre commande ${o.ref}.`)} target="_blank" rel="noreferrer"><Icon name="wa" /> WhatsApp</a>
      </div>
      {!tracking && <div className="small alert alert-warn">Démarre ta tournée en haut de la page (localisation) pour pouvoir livrer ce colis.</div>}
      <div className="actions">
        {o.status === 'confirmee' && <button className="btn btn-soft" onClick={() => act('en_route')} disabled={busy || !tracking}><Icon name="truck" /> En route</button>}
        <button className="btn btn-ok" onClick={() => setMode('paid')} disabled={busy || !tracking}><Icon name="check" /> Livré et payé</button>
        <button className="btn btn-ko" onClick={() => setMode('fail')} disabled={busy || !tracking}>Échec</button>
      </div>
      {err && !mode && <div className="alert alert-ko">{err}</div>}

      {mode === 'paid' && (
        <Modal label="Livraison effectuée" onClose={() => setMode(null)}>
          <h2>Livré et payé</h2>
          <p>Tu as encaissé <b className="tab">{fcfa(o.total)}</b> auprès de {o.customer_name}. Comment a-t-il payé ?</p>
          <div className="filters">
            {Object.entries(PAYMENT_LABEL).map(([k, v]) => <button key={k} type="button" className={`chip ${payment === k ? 'on' : ''}`} onClick={() => setPayment(k)}>{v}</button>)}
          </div>
          {err && <div className="alert alert-ko">{err}</div>}
          <button className="btn btn-ok btn-block" onClick={() => act('livree')} disabled={busy || !payment}>{busy ? 'Envoi…' : 'Valider la livraison'}</button>
          <button className="btn btn-ghost btn-block" onClick={() => setMode(null)}>Retour</button>
        </Modal>
      )}
      {mode === 'fail' && (
        <Modal label="Échec de livraison" onClose={() => setMode(null)}>
          <h2>Que s'est-il passé ?</h2>
          <p className="small muted">La commande retourne au téléconseiller, qui rappellera le client.</p>
          <div className="filters">
            {FAIL_REASONS.map((r) => <button key={r} type="button" className={`chip ${reason === r ? 'on' : ''}`} onClick={() => setReason(r)}>{r}</button>)}
          </div>
          {err && <div className="alert alert-ko">{err}</div>}
          <button className="btn btn-ko btn-block" onClick={() => act('echec')} disabled={busy || !reason}>Signaler l'échec</button>
          <button className="btn btn-ghost btn-block" onClick={() => setMode(null)}>Retour</button>
        </Modal>
      )}
    </article>
  );
}

/** Tournée : partage de la position avec la boutique, seulement quand le livreur l'a démarrée */
function TourBar({ t, pending }: { t: TrackState; pending: number }) {
  const [confirmEnd, setConfirmEnd] = useState(false);
  const ago = t.lastSent ? Math.max(0, Math.round((Date.now() - t.lastSent) / 1000)) : null;
  return (
    <div className={`tour-bar ${t.active ? 'on' : ''} ${!t.active && pending ? 'tour-gate' : ''}`}>
      <div className="tour-txt">
        {t.active ? <>
          <b><span className="tour-dot" /> Tournée en cours : ta position est partagée avec la boutique</b>
          <span className="small">Garde l'application ouverte. {ago !== null ? `Dernier envoi il y a ${ago < 60 ? `${ago} s` : `${Math.round(ago / 60)} min`}` : 'Recherche de la position…'}{t.accuracy ? ` · précision ${t.accuracy} m` : ''}</span>
        </> : <>
          <b>{pending ? `Tu as ${pending} colis : démarre ta tournée pour livrer` : 'Tu pars livrer ?'}</b>
          <span className="small">La localisation est obligatoire pour livrer : la boutique suit la livraison. Ta position n'est partagée que pendant la tournée.</span>
        </>}
        {t.error && <span className="small tour-err">{t.error}</span>}
      </div>
      {t.active
        ? (confirmEnd
          ? <span className="row" style={{ gap: 8 }}><button className="btn btn-ghost btn-sm" onClick={() => setConfirmEnd(false)}>Non</button><button className="btn btn-primary btn-sm" onClick={() => { setConfirmEnd(false); void endTour(); }}>Oui, terminer</button></span>
          : <button className="btn btn-ghost btn-sm" onClick={() => setConfirmEnd(true)} disabled={pending > 0} title={pending ? 'Livre tes colis ou signale un échec avant de terminer' : undefined}>Terminer ma tournée</button>)
        : <button className="btn btn-primary" onClick={() => void startTour()} disabled={t.starting}><Icon name="pin" size={16} /> {t.starting ? 'Localisation…' : 'Je démarre ma tournée'}</button>}
    </div>
  );
}
