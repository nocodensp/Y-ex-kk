import { useEffect, useMemo, useState } from 'react';
import { supabase, errorMessage, type Order, type Profile } from '../../lib/supabase';
import { useOrders } from '../../lib/useOrders';
import { fcfa, PAYMENT_LABEL, startOfToday } from '../../lib/format';
import { Modal, Spinner } from '../../components/ui';

type Range = 'due' | 'today' | 'week' | 'all';
type Driver = Pick<Profile, 'id' | 'full_name'>;

const moneyDate = (value: string) => new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Africa/Dakar', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
}).format(new Date(value));

export default function DriverPayouts() {
  const [range, setRange] = useState<Range>('due');
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Order | null>(null);
  const [cashConfirming, setCashConfirming] = useState<Order | null>(null);
  const [cashAmount, setCashAmount] = useState('');
  const [cashNote, setCashNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const today = startOfToday();
  const week = useMemo(() => {
    const date = new Date(today);
    date.setDate(date.getDate() - 6);
    return date.toISOString();
  }, [today]);

  useEffect(() => {
    supabase.from('profiles').select('id,full_name').then(({ data }) => setDrivers((data ?? []) as Driver[]));
  }, []);

  const { orders, loading, error: loadError, reload } = useOrders({
    build: (q) => {
      const delivered = q.eq('status', 'livree').not('driver_id', 'is', null).order('delivered_at', { ascending: false });
      if (range === 'due') return delivered.or('cash_remitted_at.is.null,driver_fee_paid_at.is.null');
      if (range === 'today') return delivered.gte('delivered_at', today);
      if (range === 'week') return delivered.gte('delivered_at', week);
      return delivered;
    },
    deps: [range, today, week],
  });

  const grouped = useMemo(() => {
    const groups = new Map<string, Order[]>();
    for (const order of orders) {
      const driverId = order.driver_id!;
      groups.set(driverId, [...(groups.get(driverId) ?? []), order]);
    }
    return [...groups.entries()].map(([driverId, rows]) => ({
      id: driverId,
      name: drivers.find((driver) => driver.id === driverId)?.full_name ?? 'Livreur',
      rows,
      count: rows.length,
      paid: rows.filter((row) => row.driver_fee_paid_at).reduce((sum, row) => sum + row.delivery_fee, 0),
      due: rows.filter((row) => !row.driver_fee_paid_at).reduce((sum, row) => sum + row.delivery_fee, 0),
      total: rows.reduce((sum, row) => sum + row.delivery_fee, 0),
      cashDue: rows.filter((row) => !row.cash_remitted_at).reduce((sum, row) => sum + row.total, 0),
      cashReturned: rows.filter((row) => row.cash_remitted_at).reduce((sum, row) => sum + (row.cash_remitted_amount ?? 0), 0),
    })).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }, [orders, drivers]);

  const totals = useMemo(() => grouped.reduce((sum, group) => ({
    count: sum.count + group.count,
    paid: sum.paid + group.paid,
    due: sum.due + group.due,
    cashDue: sum.cashDue + group.cashDue,
    cashReturned: sum.cashReturned + group.cashReturned,
  }), { count: 0, paid: 0, due: 0, cashDue: 0, cashReturned: 0 }), [grouped]);

  async function markPaid(order: Order) {
    setBusy(order.id);
    setError(null);
    try {
      const { error: rpcError } = await supabase.rpc('mark_driver_fee_paid', { p_order: order.id });
      if (rpcError) { setError(errorMessage(rpcError)); return; }
      setConfirming(null);
      await reload();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(null); }
  }

  async function markCashRemitted(order: Order) {
    setBusy(order.id);
    setError(null);
    try {
      const { error: rpcError } = await supabase.rpc('mark_driver_cash_remitted', {
        p_order: order.id, p_amount: Number(cashAmount), p_note: cashNote.trim() || null,
      });
      if (rpcError) { setError(errorMessage(rpcError)); return; }
      setCashConfirming(null); setCashNote(''); await reload();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(null); }
  }

  if (loading) return <Spinner />;
  return (
    <>
      <div className="page-head">
        <div><h1>Caisse et règlements</h1><p className="muted small">Suis séparément l'argent remis à la boutique et les frais à verser aux livreurs.</p></div>
        <label className="field payout-range"><span>Période</span><select className="select" value={range} onChange={(event) => setRange(event.target.value as Range)}>
          <option value="due">Pas encore réglé</option><option value="today">Aujourd'hui</option><option value="week">7 derniers jours</option><option value="all">Tout l'historique</option>
        </select></label>
      </div>
      <div className="kpis">
        <div className="kpi"><span className="l">À récupérer de la tournée</span><span className="v" style={{ fontSize: 22, color: totals.cashDue ? 'var(--braise)' : 'var(--ok)' }}>{fcfa(totals.cashDue)}</span><span className="s">montants pas encore remis</span></div>
        <div className="kpi"><span className="l">Remis à la boutique</span><span className="v" style={{ fontSize: 22 }}>{fcfa(totals.cashReturned)}</span><span className="s">sur la période</span></div>
        <div className="kpi"><span className="l">Livraisons terminées</span><span className="v">{totals.count}</span><span className="s">sur la période</span></div>
        <div className="kpi"><span className="l">À verser</span><span className="v" style={{ fontSize: 22, color: totals.due ? 'var(--braise)' : 'var(--ok)' }}>{fcfa(totals.due)}</span><span className="s">frais non encore réglés</span></div>
        <div className="kpi"><span className="l">Déjà versé</span><span className="v" style={{ fontSize: 22 }}>{fcfa(totals.paid)}</span><span className="s">versements marqués</span></div>
      </div>
      {error && <div className="alert alert-ko">{error}</div>}
      {loadError && <div className="alert alert-ko">Impossible de charger les livraisons : {loadError}</div>}
      {grouped.length === 0 ? <div className="card"><p className="muted">Aucune livraison terminée sur cette période.</p></div> : (
        <div className="stack">
          {grouped.map((group) => (
            <section className="card stack payout-driver" key={group.id}>
              <div className="payout-driver-head">
                <div><h2>{group.name}</h2><p className="small muted">{group.count} livraison{group.count > 1 ? 's' : ''} · {fcfa(group.total)} de frais</p></div>
                <div className="payout-totals"><span>À récupérer <b>{fcfa(group.cashDue)}</b></span><span>Frais à verser <b>{fcfa(group.due)}</b></span></div>
              </div>
              <h3 style={{ fontSize: 15 }}>Remises à la boutique</h3>
              <div className="payout-list">
                {group.rows.map((order) => (
                  <article className="payout-order" key={`cash-${order.id}`}>
                    <div className="payout-order-main">
                      <b>{order.ref} · {order.customer_name}</b>
                      <span className="small muted">{order.zone_label} · encaissé {fcfa(order.total)} · {PAYMENT_LABEL[order.payment_method ?? ''] ?? 'paiement non renseigné'}</span>
                    </div>
                    <b className="payout-amount tab">{fcfa(order.cash_remitted_at ? order.cash_remitted_amount ?? 0 : order.total)}</b>
                    {order.cash_remitted_at ? (
                      <span className="pill st-livree payout-state">Remis · {moneyDate(order.cash_remitted_at)}{order.cash_remitted_amount !== order.total ? ` · écart ${fcfa((order.cash_remitted_amount ?? 0) - order.total)}` : ''}</span>
                    ) : (
                      <button className="btn btn-primary btn-sm payout-action" onClick={() => { setCashConfirming(order); setCashAmount(String(order.total)); setCashNote(''); }} disabled={busy !== null}>
                        Confirmer la remise
                      </button>
                    )}
                    {!order.cash_remitted_at && order.cash_declared_at && <span className="small" style={{ color: 'var(--braise)', fontWeight: 600 }}>Le livreur dit l'avoir envoyé{order.cash_declared_method ? ` (${({ especes: 'en main propre', wave: 'par Wave', orange_money: 'par Orange Money' } as Record<string, string>)[order.cash_declared_method] ?? 'autre moyen'})` : ''} · {moneyDate(order.cash_declared_at)}{order.cash_declared_note ? ` · « ${order.cash_declared_note} »` : ''} — vérifie puis confirme</span>}
                    {!order.cash_remitted_at && !order.cash_declared_at && <span className="small muted">Pas encore envoyé par le livreur</span>}
                    {order.cash_remittance_note && <span className="small muted">Note : {order.cash_remittance_note}</span>}
                  </article>
                ))}
              </div>
              <h3 style={{ fontSize: 15, marginTop: 8 }}>Frais à verser au livreur</h3>
              <div className="payout-list">
                {group.rows.map((order) => (
                  <article className="payout-order" key={order.id}>
                    <div className="payout-order-main">
                      <b>{order.ref} · {order.customer_name}</b>
                      <span className="small muted">{order.zone_label} · {order.delivered_at ? moneyDate(order.delivered_at) : 'Date inconnue'}</span>
                    </div>
                    <b className="payout-amount tab">{fcfa(order.delivery_fee)}</b>
                    {order.driver_fee_paid_at ? (
                      <span className="pill st-livree payout-state">Réglée · {moneyDate(order.driver_fee_paid_at)}</span>
                    ) : (
                      <button className="btn btn-primary btn-sm payout-action" onClick={() => setConfirming(order)} disabled={busy !== null}>
                        Marquer versée
                      </button>
                    )}
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      <p className="small muted payout-note">Un écart entre le montant attendu et le montant remis doit être expliqué. Les frais de livraison versés au livreur sont suivis séparément.</p>
      {cashConfirming && <Modal label="Confirmer la remise à la boutique" onClose={() => { if (!busy) setCashConfirming(null); }}>
        <h2>Argent remis à la boutique ?</h2>
        <p>Commande {cashConfirming.ref} · {drivers.find((driver) => driver.id === cashConfirming.driver_id)?.full_name ?? 'Livreur'} · attendu {fcfa(cashConfirming.total)}.</p>
        <label className="field"><span>Montant réellement remis (F CFA)</span><input className="input tab" inputMode="numeric" value={cashAmount} onChange={(event) => setCashAmount(event.target.value.replace(/\D/g, ''))} /></label>
        {Number(cashAmount) !== cashConfirming.total && <label className="field"><span>Explication de l'écart (obligatoire)</span><textarea className="textarea" value={cashNote} onChange={(event) => setCashNote(event.target.value)} maxLength={300} placeholder="Montant manquant, erreur de monnaie…" /></label>}
        {error && <div className="alert alert-ko">{error}</div>}
        <button className="btn btn-primary btn-block" onClick={() => markCashRemitted(cashConfirming)} disabled={busy !== null || cashAmount === '' || (Number(cashAmount) !== cashConfirming.total && cashNote.trim().length < 3)}>{busy === cashConfirming.id ? 'Enregistrement…' : 'Confirmer la remise'}</button>
        <button className="btn btn-ghost btn-block" onClick={() => setCashConfirming(null)} disabled={busy !== null}>Retour</button>
      </Modal>}
      {confirming && <Modal label="Confirmer le versement au livreur" onClose={() => { if (!busy) setConfirming(null); }}>
        <h2>Versement effectué ?</h2>
        <p>Confirme que tu as remis <b>{fcfa(confirming.delivery_fee)}</b> à {drivers.find((driver) => driver.id === confirming.driver_id)?.full_name ?? 'ce livreur'} pour {confirming.ref}, secteur {confirming.zone_label}.</p>
        {error && <div className="alert alert-ko">{error}</div>}
        <button className="btn btn-primary btn-block" onClick={() => markPaid(confirming)} disabled={busy !== null}>{busy === confirming.id ? 'Enregistrement…' : 'Confirmer le versement'}</button>
        <button className="btn btn-ghost btn-block" onClick={() => setConfirming(null)} disabled={busy !== null}>Retour</button>
      </Modal>}
    </>
  );
}
