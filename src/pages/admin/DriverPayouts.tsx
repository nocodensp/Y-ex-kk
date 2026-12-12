import { useEffect, useMemo, useState } from 'react';
import { supabase, errorMessage, type Order, type Profile } from '../../lib/supabase';
import { useOrders } from '../../lib/useOrders';
import { fcfa, startOfToday } from '../../lib/format';
import { Modal, Spinner } from '../../components/ui';

type Range = 'today' | 'week' | 'all';
type Driver = Pick<Profile, 'id' | 'full_name'>;

const moneyDate = (value: string) => new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Africa/Dakar', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
}).format(new Date(value));

export default function DriverPayouts() {
  const [range, setRange] = useState<Range>('today');
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Order | null>(null);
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
    })).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }, [orders, drivers]);

  const totals = useMemo(() => grouped.reduce((sum, group) => ({
    count: sum.count + group.count,
    paid: sum.paid + group.paid,
    due: sum.due + group.due,
  }), { count: 0, paid: 0, due: 0 }), [grouped]);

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

  if (loading) return <Spinner />;
  return (
    <>
      <div className="page-head">
        <div><h1>Règlements livreurs</h1><p className="muted small">Chaque montant correspond aux frais de la zone, conservés sur la commande.</p></div>
        <label className="field payout-range"><span>Période</span><select className="select" value={range} onChange={(event) => setRange(event.target.value as Range)}>
          <option value="today">Aujourd'hui</option><option value="week">7 derniers jours</option><option value="all">Tout l'historique</option>
        </select></label>
      </div>
      <div className="kpis">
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
                <div className="payout-totals"><span>À verser <b>{fcfa(group.due)}</b></span><span>Déjà versé <b>{fcfa(group.paid)}</b></span></div>
              </div>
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
      <p className="small muted payout-note">Les frais dus au livreur sont séparés du montant encaissé auprès du client, que le livreur remet à la boutique.</p>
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
