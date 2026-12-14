import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, type Order, type Product, type Profile } from '../../lib/supabase';
import { useOrders } from '../../lib/useOrders';
import { fcfa, SOURCE_LABEL, startOfToday } from '../../lib/format';
import { Spinner } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { ALL_DASH, can, type DashPerm } from '../../lib/perms';
import { EMPTY_STORE_ANALYTICS, loadStoreAnalytics, type StoreAnalytics } from '../../lib/storeAnalytics';
import { useLiveRefresh } from '../../lib/useLiveRefresh';
import { shopName } from '../../lib/settings';

const localDayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
const shortMoney = (n: number) => n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} M` : n >= 1_000 ? `${Math.round(n / 1_000)} k` : String(n);
const dakarDayKey = (date: Date) => {
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Africa/Dakar', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  return `${parts.find((part) => part.type === 'year')?.value}-${parts.find((part) => part.type === 'month')?.value}-${parts.find((part) => part.type === 'day')?.value}`;
};

const NONE = '00000000-0000-0000-0000-000000000000';

export default function Dashboard() {
  const { profile } = useAuth();
  /** chaque bloc n'apparaît que si la personne a la case correspondante */
  const show = (k: DashPerm) => can(profile, k);
  const me = profile?.id ?? NONE;
  const today = startOfToday();
  const weekStart = useMemo(() => {
    const d = new Date(today);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d.toISOString();
  }, [today]);
  const { orders, loading } = useOrders({
    build: (q) => q.gte('created_at', today).order('created_at', { ascending: false }),
    alertWhen: (o, prev) => (!prev ? `Nouvelle commande : ${o.customer_name} — ${o.product_name}` : null),
    deps: [today],
  });
  const weekOrders = useOrders({ build: (q) => q.gte('created_at', weekStart).order('created_at', { ascending: false }), deps: [weekStart] });
  const weekDelivered = useOrders({ build: (q) => q.eq('status', 'livree').gte('delivered_at', weekStart).order('delivered_at', { ascending: false }), deps: [weekStart] });
  // chiffres personnels : uniquement les commandes de la personne connectée
  const wantDriver = show('tb_mes_livraisons') || show('tb_mon_argent') || show('tb_mes_gains');
  const wantAgent = show('tb_mes_appels') || show('tb_mes_ventes');
  const driverMine = useOrders({
    build: (q) => wantDriver
      ? q.eq('driver_id', me).or(`status.in.(confirmee,en_route),delivered_at.gte."${weekStart}",and(status.eq.livree,cash_remitted_at.is.null),and(status.eq.livree,driver_fee_paid_at.is.null)`)
      : q.eq('id', NONE),
    deps: [me, weekStart, wantDriver],
  });
  const agentMine = useOrders({
    build: (q) => wantAgent ? q.eq('agent_id', me).gte('updated_at', weekStart) : q.eq('id', NONE),
    deps: [me, weekStart, wantAgent],
  });
  const queue = useOrders({
    build: (q) => show('tb_file_appels') ? q.in('status', ['nouvelle', 'a_rappeler', 'echec']) : q.eq('id', NONE),
    deps: [show('tb_file_appels')],
  });
  const [products, setProducts] = useState<Product[]>([]);
  const [drivers, setDrivers] = useState<Profile[]>([]);
  const [audience, setAudience] = useState<StoreAnalytics>(EMPTY_STORE_ANALYTICS);
  const [audienceError, setAudienceError] = useState(false);
  const [audienceLoading, setAudienceLoading] = useState(true);
  const canAudience = show('tb_audience');
  const loadRefs = () => {
    supabase.from('products').select('*').eq('active', true).then(({ data }) => setProducts((data ?? []) as Product[]));
    supabase.from('profiles').select('*').then(({ data }) => setDrivers((data ?? []) as Profile[]));
  };
  useEffect(loadRefs, []); // eslint-disable-line react-hooks/exhaustive-deps
  // stock bas, meilleures ventes, livreurs : suivent les changements sans recharger la page
  useLiveRefresh(loadRefs, { tables: ['products', 'profiles'], every: 120_000 });
  useEffect(() => {
    if (!canAudience) return;
    let active = true;
    const refresh = async () => {
      try {
        const data = await loadStoreAnalytics();
        if (active) { setAudience(data); setAudienceError(false); }
      } catch {
        if (active) setAudienceError(true);
      } finally {
        if (active) setAudienceLoading(false);
      }
    };
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', onVisible);
    return () => { active = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [canAudience]);

  const deliveredToday = useMemo(() => weekDelivered.orders.filter((o) => o.delivered_at && o.delivered_at >= today), [weekDelivered.orders, today]);

  const s = useMemo(() => {
    const count = (st: string[]) => orders.filter((o) => st.includes(o.status)).length;
    const handled = orders.filter((o) => !['nouvelle', 'a_rappeler'].includes(o.status));
    const confirmed = orders.filter((o) => ['confirmee', 'en_route', 'livree', 'echec'].includes(o.status) || o.confirmed_at);
    const bySource: Record<string, number> = {};
    orders.forEach((o) => {
      bySource[o.source] = (bySource[o.source] ?? 0) + 1;
    });
    return {
      received: orders.length,
      toCall: count(['nouvelle', 'a_rappeler', 'echec']),
      inDelivery: count(['confirmee', 'en_route']),
      cancelled: count(['annulee']),
      confirmRate: handled.length ? Math.round((confirmed.length / handled.length) * 100) : null,
      revenue: deliveredToday.reduce((t, o) => t + o.total, 0),
      deliveredCount: deliveredToday.length,
      bySource: Object.entries(bySource).sort((a, b) => b[1] - a[1]),
      unassigned: orders.filter((o: Order) => o.status === 'confirmee' && !o.driver_id).length,
    };
  }, [orders, deliveredToday]);

  const sales = useMemo(() => {
    const monday = new Date(weekStart);
    const daysCount = Math.min(7, ((new Date(today).getDay() + 6) % 7) + 1);
    const days = Array.from({ length: daysCount }, (_, i) => {
      const date = new Date(monday); date.setDate(date.getDate() + i);
      const dayOrders = weekDelivered.orders.filter((o) => o.delivered_at && localDayKey(new Date(o.delivered_at)) === localDayKey(date));
      return {
        key: localDayKey(date), date,
        label: new Intl.DateTimeFormat('fr-FR', { weekday: 'short' }).format(date).replace('.', ''),
        revenue: dayOrders.reduce((sum, o) => sum + o.total, 0),
        deliveries: dayOrders.length,
        today: localDayKey(date) === localDayKey(new Date(today)),
      };
    });
    const productsByName = (rows: Order[]) => {
      const map = new Map<string, { name: string; quantity: number; revenue: number }>();
      rows.forEach((o) => {
        const row = map.get(o.product_name) ?? { name: o.product_name, quantity: 0, revenue: 0 };
        row.quantity += o.quantity;
        row.revenue += o.unit_price * o.quantity;
        map.set(o.product_name, row);
      });
      return [...map.values()].sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue);
    };
    const topToday = productsByName(deliveredToday)[0] ?? null;
    const topWeek = productsByName(weekDelivered.orders);
    const bestDay = days.filter((day) => day.deliveries).sort((a, b) => b.revenue - a.revenue || b.deliveries - a.deliveries)[0] ?? null;
    return {
      days, maxRevenue: Math.max(0, ...days.map((day) => day.revenue)),
      revenue: weekDelivered.orders.reduce((sum, o) => sum + o.total, 0),
      deliveries: weekDelivered.orders.length,
      averageBasket: weekDelivered.orders.length ? Math.round(weekDelivered.orders.reduce((sum, o) => sum + o.total, 0) / weekDelivered.orders.length) : 0,
      topToday, topWeek: topWeek.slice(0, 5), bestDay,
      received: weekOrders.orders.length,
      toProcess: weekOrders.orders.filter((o) => ['nouvelle', 'a_rappeler', 'echec'].includes(o.status)).length,
      inDelivery: weekOrders.orders.filter((o) => ['confirmee', 'en_route'].includes(o.status)).length,
      completed: weekOrders.orders.filter((o) => o.status === 'livree').length,
      cancelled: weekOrders.orders.filter((o) => o.status === 'annulee').length,
    };
  }, [weekDelivered.orders, weekOrders.orders, deliveredToday, today, weekStart]);

  const cashByDriver = drivers.map((d) => {
    const rows = deliveredToday.filter((o) => o.driver_id === d.id);
    const due = rows.filter((o) => !o.cash_remitted_at);
    const returned = rows.filter((o) => o.cash_remitted_at);
    return { d, total: due.reduce((t, o) => t + o.total, 0), n: due.length,
      returned: returned.reduce((t, o) => t + (o.cash_remitted_amount ?? 0), 0) };
  }).filter((x) => x.n > 0 || x.returned > 0);
  const feesByDriver = drivers.map((d) => {
    const rows = deliveredToday.filter((o) => o.driver_id === d.id);
    return { d, total: rows.filter((o) => !o.driver_fee_paid_at).reduce((sum, o) => sum + o.delivery_fee, 0), n: rows.filter((o) => !o.driver_fee_paid_at).length };
  }).filter((x) => x.n > 0);
  const lowStock = products.filter((p) => p.stock - p.reserved <= p.low_stock_alert);

  const driver = (() => {
    const rows = driverMine.orders;
    const deliveredToday = rows.filter((o) => o.status === 'livree' && o.delivered_at && o.delivered_at >= today);
    const deliveredWeek = rows.filter((o) => o.status === 'livree' && o.delivered_at && o.delivered_at >= weekStart);
    const sum = (list: Order[], f: (o: Order) => number) => list.reduce((s2, o) => s2 + f(o), 0);
    return {
      toDeliver: rows.filter((o) => o.status === 'confirmee').length,
      enRoute: rows.filter((o) => o.status === 'en_route').length,
      deliveredToday: deliveredToday.length, deliveredWeek: deliveredWeek.length,
      collectedToday: sum(deliveredToday, (o) => o.total),
      remittedToday: sum(deliveredToday.filter((o) => o.cash_remitted_at), (o) => o.cash_remitted_amount ?? 0),
      toRemit: sum(rows.filter((o) => o.status === 'livree' && !o.cash_remitted_at), (o) => o.total),
      toRemitCount: rows.filter((o) => o.status === 'livree' && !o.cash_remitted_at).length,
      feesToday: sum(deliveredToday, (o) => o.delivery_fee), feesWeek: sum(deliveredWeek, (o) => o.delivery_fee),
      feesDue: sum(rows.filter((o) => o.status === 'livree' && !o.driver_fee_paid_at), (o) => o.delivery_fee),
    };
  })();
  const agent = (() => {
    const rows = agentMine.orders;
    const confirmedToday = rows.filter((o) => o.confirmed_at && o.confirmed_at >= today);
    const cancelledToday = rows.filter((o) => o.status === 'annulee' && o.updated_at >= today);
    const decided = confirmedToday.length + cancelledToday.length;
    const livrees = rows.filter((o) => o.status === 'livree');
    const livreesToday = livrees.filter((o) => o.delivered_at && o.delivered_at >= today);
    return {
      confirmedToday: confirmedToday.length, cancelledToday: cancelledToday.length,
      rate: decided ? Math.round((confirmedToday.length / decided) * 100) : null,
      deliveredWeek: livrees.length,
      revenueToday: livreesToday.reduce((s2, o) => s2 + o.total, 0),
      revenueWeek: livrees.reduce((s2, o) => s2 + o.total, 0),
    };
  })();
  const q30 = Date.now() - 30 * 60_000;
  const calls = {
    fresh: queue.orders.filter((o) => o.status === 'nouvelle').length,
    late: queue.orders.filter((o) => o.status === 'nouvelle' && new Date(o.created_at).getTime() < q30).length,
    recall: queue.orders.filter((o) => o.status === 'a_rappeler').length,
    recallNow: queue.orders.filter((o) => o.status === 'a_rappeler' && (!o.next_call_at || new Date(o.next_call_at).getTime() <= Date.now())).length,
    failed: queue.orders.filter((o) => o.status === 'echec').length,
  };

  if (loading || weekOrders.loading || weekDelivered.loading || driverMine.loading || agentMine.loading || queue.loading) return <Spinner />;
  return (
    <>
      <div className="page-head">
        <div><h1>Aujourd'hui</h1><p className="muted small">Mis à jour en direct.</p></div>
        {can(profile, 'produits') && <Link className="btn btn-buy btn-sm" to="/admin/produits">+ Nouveau produit</Link>}
      </div>
      {!DASH_ANY(show) && <div className="card empty"><b>Aucun bloc à afficher</b><p className="muted small">L'administrateur ne t'a pas encore donné accès aux informations du tableau de bord.</p></div>}
      {wantDriver && (
        <section className="dash-personal">
          <h2>Mes livraisons</h2>
          <div className="kpis">
            {show('tb_mes_livraisons') && <>
              <div className="kpi"><span className="l">À livrer</span><span className="v" style={{ color: driver.toDeliver ? 'var(--braise)' : undefined }}>{driver.toDeliver}</span><span className="s"><Link to="/livraison">Ouvrir mes livraisons</Link></span></div>
              <div className="kpi"><span className="l">En route</span><span className="v">{driver.enRoute}</span><span className="s">colis partis</span></div>
              <div className="kpi"><span className="l">Livrées aujourd'hui</span><span className="v">{driver.deliveredToday}</span><span className="s">{driver.deliveredWeek} cette semaine</span></div>
            </>}
            {show('tb_mon_argent') && <>
              <div className="kpi"><span className="l">Encaissé aujourd'hui</span><span className="v dashboard-kpi-money">{fcfa(driver.collectedToday)}</span><span className="s">{fcfa(driver.remittedToday)} déjà remis</span></div>
              <div className="kpi"><span className="l">À remettre à la boutique</span><span className="v dashboard-kpi-money" style={{ color: driver.toRemit ? 'var(--ko)' : undefined }}>{fcfa(driver.toRemit)}</span><span className="s">{driver.toRemitCount} livraison{driver.toRemitCount > 1 ? 's' : ''}</span></div>
            </>}
            {show('tb_mes_gains') && <>
              <div className="kpi"><span className="l">Mes frais aujourd'hui</span><span className="v dashboard-kpi-money">{fcfa(driver.feesToday)}</span><span className="s">{fcfa(driver.feesWeek)} cette semaine</span></div>
              <div className="kpi"><span className="l">La boutique me doit</span><span className="v dashboard-kpi-money" style={{ color: driver.feesDue ? 'var(--ok)' : undefined }}>{fcfa(driver.feesDue)}</span><span className="s">frais pas encore réglés</span></div>
            </>}
          </div>
        </section>
      )}
      {(show('tb_file_appels') || wantAgent) && (
        <section className="dash-personal">
          <h2>Mes appels</h2>
          <div className="kpis">
            {show('tb_file_appels') && <>
              <div className="kpi"><span className="l">Nouveaux à appeler</span><span className="v" style={{ color: calls.fresh ? 'var(--braise)' : undefined }}>{calls.fresh}</span><span className="s">{calls.late ? <span style={{ color: 'var(--ko)' }}>{calls.late} en attente depuis + de 30 min</span> : <Link to="/appels">Ouvrir les appels</Link>}</span></div>
              <div className="kpi"><span className="l">À rappeler</span><span className="v">{calls.recall}</span><span className="s">{calls.recallNow} à rappeler maintenant</span></div>
              <div className="kpi"><span className="l">Échecs de livraison</span><span className="v" style={{ color: calls.failed ? 'var(--ko)' : undefined }}>{calls.failed}</span><span className="s">clients à recontacter</span></div>
            </>}
            {show('tb_mes_appels') && <>
              <div className="kpi"><span className="l">Confirmées par moi</span><span className="v">{agent.confirmedToday}</span><span className="s">aujourd'hui · {agent.cancelledToday} annulée{agent.cancelledToday > 1 ? 's' : ''}</span></div>
              <div className="kpi"><span className="l">Mon taux de confirmation</span><span className="v">{agent.rate === null ? '—' : `${agent.rate} %`}</span><span className="s">{agent.deliveredWeek} de mes commandes livrées cette semaine</span></div>
            </>}
            {show('tb_mes_ventes') && (
              <div className="kpi"><span className="l">Mon chiffre livré</span><span className="v dashboard-kpi-money">{fcfa(agent.revenueToday)}</span><span className="s">aujourd'hui · {fcfa(agent.revenueWeek)} cette semaine</span></div>
            )}
          </div>
        </section>
      )}
      {(show('tb_activite') || show('tb_argent')) && <div className="kpis">
        {show('tb_activite') && <>
        <div className="kpi"><span className="l">Commandes reçues</span><span className="v">{s.received}</span><span className="s">{s.cancelled} annulée{s.cancelled > 1 ? 's' : ''}</span></div>
        <div className="kpi"><span className="l">À appeler</span><span className="v" style={{ color: s.toCall ? 'var(--braise)' : undefined }}>{s.toCall}</span><span className="s"><Link to="/appels">Ouvrir les appels</Link></span></div>
        <div className="kpi"><span className="l">En livraison</span><span className="v">{s.inDelivery}</span><span className="s">{s.unassigned ? <span style={{ color: 'var(--ko)' }}>{s.unassigned} sans livreur</span> : 'tous attribués'}</span></div>
        <div className="kpi"><span className="l">Livrées et payées</span><span className="v">{s.deliveredCount}</span><span className="s">aujourd'hui</span></div>
        </>}
        {show('tb_argent') && <div className="kpi"><span className="l">Encaissé</span><span className="v" style={{ fontSize: 22 }}>{fcfa(s.revenue)}</span><span className="s">chez les livreurs</span></div>}
        {show('tb_activite') && <div className="kpi"><span className="l">Taux de confirmation</span><span className="v">{s.confirmRate === null ? '—' : `${s.confirmRate} %`}</span><span className="s">des commandes traitées</span></div>}
      </div>}

      {show('tb_ventes') && <section className="dashboard-insights">
        <div className="dashboard-insights-head">
          <div><h2>Ventes de la semaine</h2><p className="muted small">Du lundi jusqu’à aujourd’hui · calculé sur les livraisons terminées</p></div>
          <Link className="small" to="/admin/commandes">Voir les commandes</Link>
        </div>
        <div className="dashboard-week-kpis">
          <div className="kpi"><span className="l">Encaissé cette semaine</span><span className="v dashboard-kpi-money">{fcfa(sales.revenue)}</span><span className="s">{sales.deliveries} livraison{sales.deliveries > 1 ? 's' : ''} terminée{sales.deliveries > 1 ? 's' : ''}</span></div>
          <div className="kpi"><span className="l">Meilleur jour</span><span className="v dashboard-kpi-text">{sales.bestDay ? sales.bestDay.label : '—'}</span><span className="s">{sales.bestDay ? `${fcfa(sales.bestDay.revenue)} encaissés · ${sales.bestDay.deliveries} livraison${sales.bestDay.deliveries > 1 ? 's' : ''}` : 'Pas encore de livraison terminée'}</span></div>
          <div className="kpi"><span className="l">Top produit aujourd’hui</span><span className="v dashboard-kpi-text dashboard-kpi-product">{sales.topToday?.name ?? '—'}</span><span className="s">{sales.topToday ? `${sales.topToday.quantity} vendu${sales.topToday.quantity > 1 ? 's' : ''} · ${fcfa(sales.topToday.revenue)}` : 'Pas encore de vente livrée'}</span></div>
          <div className="kpi"><span className="l">Panier moyen livré</span><span className="v dashboard-kpi-money">{fcfa(sales.averageBasket)}</span><span className="s">produits et livraison compris</span></div>
        </div>
        <div className="dashboard-charts">
          <div className="card dashboard-chart-card">
            <div className="dashboard-card-head"><div><h3>Encaissements par jour</h3><p className="muted small">Montant remis par les clients à la livraison</p></div><span className="dashboard-chart-unit">F CFA</span></div>
            {sales.deliveries === 0 ? <p className="dashboard-chart-empty">Les premières ventes livrées apparaîtront ici.</p> : (
              <div className="dashboard-bars" role="list" aria-label="Encaissements quotidiens depuis lundi">
                {sales.days.map((day) => <div className={`dashboard-bar-col ${day.today ? 'today' : ''}`} key={day.key} role="listitem" aria-label={`${day.label} : ${fcfa(day.revenue)}, ${day.deliveries} livraison${day.deliveries > 1 ? 's' : ''}`}>
                  <b className="dashboard-bar-value">{shortMoney(day.revenue)}</b>
                  <div className="dashboard-bar-track"><i style={{ height: `${day.revenue ? Math.max(8, (day.revenue / sales.maxRevenue) * 100) : 0}%` }} /></div>
                  <span className="dashboard-bar-day">{day.label}</span><small>{day.deliveries} liv.</small>
                </div>)}
              </div>
            )}
            {sales.bestDay && <p className="dashboard-chart-note">Meilleure journée : <b>{sales.bestDay.label}</b> avec {fcfa(sales.bestDay.revenue)} encaissés.</p>}
          </div>
          <div className="card dashboard-chart-card dashboard-best-sellers">
            <div className="dashboard-card-head"><div><h3>Meilleures ventes</h3><p className="muted small">Produits livrés depuis lundi</p></div><span className="dashboard-rank-badge">Top 5</span></div>
            {sales.topWeek.length === 0 ? <p className="dashboard-chart-empty">Aucune vente livrée cette semaine.</p> : <div className="dashboard-product-list">
              {sales.topWeek.map((p, i) => <div className="dashboard-product-item" key={p.name}>
                <div className="dashboard-product-meta"><span className="dashboard-product-rank">{i + 1}</span><b title={p.name}>{p.name}</b><span>{p.quantity} u.</span></div>
                <div className="rail dashboard-product-rail"><i style={{ width: `${Math.max(8, (p.quantity / sales.topWeek[0].quantity) * 100)}%` }} /></div>
                <small className="muted">{fcfa(p.revenue)} sur les produits</small>
              </div>)}
            </div>}
          </div>
        </div>
        <div className="dashboard-week-flow" aria-label="État des commandes reçues cette semaine">
          <div><span>Commandes reçues</span><b>{sales.received}</b></div>
          <div><span>À traiter</span><b>{sales.toProcess}</b></div>
          <div><span>En livraison</span><b>{sales.inDelivery}</b></div>
          <div><span>Livrées</span><b>{sales.completed}</b></div>
          <div><span>Annulées</span><b>{sales.cancelled}</b></div>
        </div>
      </section>}

      {canAudience && <section className="dashboard-insights audience-insights">
        <div className="dashboard-insights-head">
          <div><h2>Audience de la boutique</h2><p className="muted small">Pages consultées et intérêt pour les produits · données anonymes</p></div>
          <span className="audience-updated">Actualisation automatique · 1 min</span>
        </div>
        {audienceError && <div className="audience-error">Les statistiques ne sont pas disponibles. Vérifie que la migration Supabase 0008 est appliquée et que ton compte a accès au tableau de bord.</div>}
        <div className="dashboard-week-kpis audience-kpis">
          <div className="kpi"><span className="l">Visites aujourd’hui</span><span className="v">{audienceLoading ? '…' : audience.visits_today}</span><span className="s">{audience.sessions_today} session{audience.sessions_today > 1 ? 's' : ''} estimée{audience.sessions_today > 1 ? 's' : ''}</span></div>
          <div className="kpi"><span className="l">Visites ce mois</span><span className="v">{audienceLoading ? '…' : audience.visits_month}</span><span className="s">{audience.sessions_month} sessions estimées</span></div>
          <div className="kpi"><span className="l">Audience cumulée</span><span className="v">{audienceLoading ? '…' : audience.visits_all_time}</span><span className="s">pages vues depuis l’activation</span></div>
          <div className="kpi"><span className="l">Interactions produit</span><span className="v">{audienceLoading ? '…' : audience.clicks_today}</span><span className="s">{audience.clicks_month} ce mois · 1 comptage par session et produit</span></div>
        </div>
        <div className="dashboard-charts">
          <div className="card dashboard-chart-card">
            <div className="dashboard-card-head"><div><h3>Visites par jour</h3><p className="muted small">Depuis le début du mois · tous les produits et la boutique</p></div><span className="dashboard-chart-unit">Visites</span></div>
            {audience.visits_by_day.length === 0 ? <p className="dashboard-chart-empty">Les premières visites apparaîtront ici.</p> : <div className="audience-bars" role="list" aria-label="Visites quotidiennes du mois">
              {audience.visits_by_day.map((day, i) => {
                const max = Math.max(1, ...audience.visits_by_day.map((point) => point.visits));
                const dayNumber = day.day.slice(-2);
                const todayKey = dakarDayKey(new Date());
                return <div className={`audience-bar-col ${day.day === todayKey ? 'today' : ''}`} key={day.day} role="listitem" title={`${day.day} : ${day.visits} visite${day.visits > 1 ? 's' : ''}`} aria-label={`${day.day} : ${day.visits} visites`}>
                  <div className="audience-bar-track"><i style={{ height: `${day.visits ? Math.max(5, (day.visits / max) * 100) : 0}%` }} /></div>
                  <small>{i === 0 || i === audience.visits_by_day.length - 1 || Number(dayNumber) % 5 === 0 ? dayNumber : ''}</small>
                </div>;
              })}
            </div>}
          </div>
          <div className="card dashboard-chart-card audience-products">
            <div className="dashboard-card-head"><div><h3>Produits les plus consultés</h3><p className="muted small">Aujourd’hui · clics depuis le catalogue et pages produit vues</p></div><span className="dashboard-rank-badge">Top 5</span></div>
            {audience.products_today.length === 0 ? <p className="dashboard-chart-empty">Aucun produit consulté pour le moment.</p> : <div className="audience-product-list">
              {audience.products_today.map((p, i) => <div className="audience-product-row" key={p.slug}>
                <span className="dashboard-product-rank">{i + 1}</span><b title={p.name}>{p.name}</b><span title={`${p.clicks} sessions ayant cliqué · ${p.views} pages produit vues`}><strong>{p.clicks}</strong> sessions · {p.views} vues</span>
              </div>)}
            </div>}
            <p className="audience-footnote">Une session est comptée une fois par journée et par page ou produit. Elle représente une visite sur un navigateur, pas une personne identifiée.</p>
          </div>
        </div>
      </section>}

      {show('tb_installations') && <InstallStats />}

      <div className="grid2">
        {show('tb_argent') && <div className="card stack">
          <h2 style={{ fontSize: 17 }}>Argent à récupérer</h2>
          {cashByDriver.length === 0 ? <p className="muted small">Aucune livraison encaissée aujourd'hui.</p> : cashByDriver.map(({ d, total, n, returned }) => (
            <div key={d.id} className="row" style={{ justifyContent: 'space-between' }}>
              <span>{d.full_name} <span className="muted small">({n} livraison{n > 1 ? 's' : ''} à remettre · {fcfa(returned)} déjà remis)</span></span>
              <b className="tab">{fcfa(total)}</b>
            </div>
          ))}
        </div>}
        {show('tb_paiements') && <div className="card stack">
          <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ fontSize: 17 }}>À verser aux livreurs</h2><Link className="small" to="/admin/paiements">Détail et règlements</Link></div>
          {feesByDriver.length === 0 ? <p className="muted small">Aucun frais de livraison en attente aujourd'hui.</p> : feesByDriver.map(({ d, total, n }) => (
            <div key={d.id} className="row" style={{ justifyContent: 'space-between' }}><span>{d.full_name} <span className="muted small">({n} non réglée{n > 1 ? 's' : ''})</span></span><b className="tab">{fcfa(total)}</b></div>
          ))}
        </div>}
        {show('tb_sources') && <div className="card stack">
          <h2 style={{ fontSize: 17 }}>D'où viennent les commandes</h2>
          {s.bySource.length === 0 ? <p className="muted small">Pas encore de commande aujourd'hui.</p> : s.bySource.map(([src, n]) => (
            <div key={src} className="stack" style={{ gap: 4 }}>
              <div className="row small" style={{ justifyContent: 'space-between' }}><span>{SOURCE_LABEL[src] ?? src}</span><b>{n}</b></div>
              <div className="rail" style={{ background: 'var(--lavande)' }}><i style={{ width: `${(n / s.received) * 100}%`, background: 'var(--violet)' }} /></div>
            </div>
          ))}
        </div>}
        {show('tb_stock') && <div className="card stack">
          <h2 style={{ fontSize: 17 }}>Stock bas</h2>
          {lowStock.length === 0 ? <p className="muted small">Tous les produits ont du stock.</p> : lowStock.map((p) => (
            <div key={p.id} className="row small" style={{ justifyContent: 'space-between' }}>
              <span>{p.name}</span><b style={{ color: 'var(--ko)' }}>{Math.max(0, p.stock - p.reserved)} dispo</b>
            </div>
          ))}
        </div>}
      </div>
    </>
  );
}

const DASH_ANY = (show: (k: DashPerm) => boolean) => ALL_DASH.some(show);

interface DeviceStats {
  installed_total: number; android: number; ios: number; ordinateur: number; autre: number;
  installed_today: number; installed_7d: number; installed_30d: number; active_30d: number;
  push_on: number; push_denied: number; devices_total: number; by_day: { day: string; n: number }[];
}

/** Bloc « Installations de l'application » */
function InstallStats() {
  const [st, setSt] = useState<DeviceStats | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const { data, error } = await supabase.rpc('device_stats');
      if (!alive) return;
      if (error) setErr(true); else { setErr(false); setSt(data as DeviceStats); }
    };
    void load();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60_000);
    return () => { alive = false; window.clearInterval(t); };
  }, []);
  const v = (n: number | undefined) => (st ? n ?? 0 : '…');
  const max = Math.max(1, ...(st?.by_day ?? []).map((d) => d.n));
  const parts = st ? [
    { k: 'Android', n: st.android, c: '#3ddc84' },
    { k: 'iPhone', n: st.ios, c: '#9aa0a6' },
    { k: 'Ordinateur', n: st.ordinateur, c: 'var(--violet)' },
    { k: 'Autre', n: st.autre, c: 'var(--orange)' },
  ] : [];
  return (
    <section className="dashboard-insights install-insights">
      <div className="dashboard-insights-head">
        <div><h2>Installations de l’application</h2><p className="muted small">Appareils où {shopName()} est installée · données anonymes</p></div>
        <span className="audience-updated">Actualisation automatique · 1 min</span>
      </div>
      {err && <div className="audience-error">Chiffres indisponibles. Vérifie que la migration Supabase 0015 est appliquée.</div>}
      <div className="dashboard-week-kpis audience-kpis">
        <div className="kpi"><span className="l">Installée sur</span><span className="v">{v(st?.installed_total)}</span><span className="s">appareil{(st?.installed_total ?? 0) > 1 ? 's' : ''} au total</span></div>
        <div className="kpi"><span className="l">Nouvelles installations</span><span className="v">{v(st?.installed_today)}</span><span className="s">aujourd’hui · {st?.installed_7d ?? 0} en 7 jours · {st?.installed_30d ?? 0} en 30 jours</span></div>
        <div className="kpi"><span className="l">Toujours utilisée</span><span className="v">{v(st?.active_30d)}</span><span className="s">ouverte dans les 30 derniers jours</span></div>
        <div className="kpi"><span className="l">Alertes acceptées</span><span className="v">{v(st?.push_on)}</span><span className="s">{st?.push_denied ?? 0} ont refusé · {st?.devices_total ?? 0} appareils venus</span></div>
      </div>
      <div className="dashboard-charts">
        <div className="card dashboard-chart-card">
          <div className="dashboard-card-head"><div><h3>Sur quels appareils</h3><p className="muted small">Répartition des installations</p></div></div>
          {!st || st.installed_total === 0 ? <p className="dashboard-chart-empty">Les premières installations apparaîtront ici.</p> : (
            <div className="stack" style={{ gap: 10 }}>
              <div className="install-split" aria-hidden="true">{parts.filter((p) => p.n > 0).map((p) => <i key={p.k} style={{ flex: p.n, background: p.c }} />)}</div>
              {parts.map((p) => (
                <div key={p.k} className="row small" style={{ justifyContent: 'space-between' }}>
                  <span><i className="install-dot" style={{ background: p.c }} /> {p.k}</span>
                  <b>{p.n} <span className="muted">· {Math.round((p.n / st.installed_total) * 100)} %</span></b>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="card dashboard-chart-card">
          <div className="dashboard-card-head"><div><h3>Installations par jour</h3><p className="muted small">14 derniers jours</p></div><span className="dashboard-chart-unit">Appareils</span></div>
          {!st ? <p className="dashboard-chart-empty">Chargement…</p> : (
            <div className="audience-bars" role="list" aria-label="Installations quotidiennes">
              {st.by_day.map((d) => (
                <div key={d.day} className="audience-bar-col" role="listitem" title={`${d.day} : ${d.n} installation${d.n > 1 ? 's' : ''}`}>
                  <div className="audience-bar-track"><i style={{ height: `${d.n ? Math.max(6, (d.n / max) * 100) : 0}%` }} /></div>
                  <small>{d.day.slice(-2)}</small>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      <p className="audience-footnote">Un téléphone ne prévient pas quand l’application est désinstallée : « Toujours utilisée » donne le nombre réel d’appareils actifs.</p>
    </section>
  );
}
