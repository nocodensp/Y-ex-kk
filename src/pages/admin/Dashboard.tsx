import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { supabase, type Order, type Product, type Profile } from '../../lib/supabase';
import { useOrders } from '../../lib/useOrders';
import { fcfa, SOURCE_LABEL, startOfToday } from '../../lib/format';
import { Icon, Spinner, type IconName } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { ALL_DASH, can, type DashPerm, type Perm } from '../../lib/perms';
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

  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
  const firstName = (profile?.full_name ?? '').trim().split(/\s+/)[0];
  const dateLabel = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const cashDue = cashByDriver.reduce((t, x) => t + x.total, 0);
  const feesDue = feesByDriver.reduce((t, x) => t + x.total, 0);
  const isAdmin = show('tb_activite') || show('tb_argent');
  // un lien n'apparaît que si la personne peut ouvrir la page
  const PAGE_PERM: Record<string, Perm> = { '/appels': 'appels', '/livraison': 'livraison', '/admin/commandes': 'commandes', '/admin/paiements': 'commandes', '/admin/produits': 'produits' };
  const go = (to: string) => can(profile, PAGE_PERM[to] ?? 'tableau_de_bord');
  // la direction voit déjà tout dans « À faire » et « Aujourd'hui » : « Mon travail » est pour les livreurs et les appelants
  const showMine = !isAdmin && (wantDriver || wantAgent || show('tb_file_appels'));

  // « À faire maintenant » : seulement ce qui demande une action, du plus urgent au moins urgent
  const todos: { key: string; tone: 'ko' | 'warn' | 'info'; icon: IconName; n: string; label: string; to: string }[] = [];
  if (show('tb_file_appels') || show('tb_activite')) {
    const toCall = show('tb_file_appels') ? calls.fresh + calls.recallNow : s.toCall;
    if (calls.late) todos.push({ key: 'late', tone: 'ko', icon: 'clock', n: String(calls.late), label: `${calls.late > 1 ? 'clients attendent' : 'client attend'} depuis plus de 30 min`, to: '/appels' });
    if (toCall) todos.push({ key: 'call', tone: 'warn', icon: 'phone', n: String(toCall), label: `${toCall > 1 ? 'clients' : 'client'} à appeler`, to: '/appels' });
    if (calls.failed) todos.push({ key: 'fail', tone: 'warn', icon: 'alert', n: String(calls.failed), label: `échec${calls.failed > 1 ? 's' : ''} de livraison à recontacter`, to: '/appels' });
  }
  if (show('tb_activite') && s.unassigned) todos.push({ key: 'unassigned', tone: 'ko', icon: 'truck', n: String(s.unassigned), label: `commande${s.unassigned > 1 ? 's' : ''} confirmée${s.unassigned > 1 ? 's' : ''} sans livreur`, to: '/admin/commandes' });
  if (show('tb_mes_livraisons') && driver.toDeliver) todos.push({ key: 'deliver', tone: 'warn', icon: 'truck', n: String(driver.toDeliver), label: `colis à livrer`, to: '/livraison' });
  if (show('tb_mon_argent') && driver.toRemit) todos.push({ key: 'remit', tone: 'info', icon: 'wallet', n: shortMoney(driver.toRemit), label: 'à remettre à la boutique', to: '/livraison' });
  if (show('tb_argent') && cashDue) todos.push({ key: 'cash', tone: 'info', icon: 'wallet', n: shortMoney(cashDue), label: 'à récupérer chez les livreurs', to: '/admin/paiements' });
  if (show('tb_paiements') && feesDue) todos.push({ key: 'fees', tone: 'info', icon: 'wallet', n: shortMoney(feesDue), label: 'de frais à verser aux livreurs', to: '/admin/paiements' });
  if (show('tb_stock') && lowStock.length) todos.push({ key: 'stock', tone: 'warn', icon: 'box', n: String(lowStock.length), label: `produit${lowStock.length > 1 ? 's' : ''} presque épuisé${lowStock.length > 1 ? 's' : ''}`, to: '/admin/produits' });
  const anyTodoBlock = show('tb_file_appels') || show('tb_activite') || show('tb_argent') || show('tb_paiements') || show('tb_stock') || wantDriver;

  const sectors = [
    anyTodoBlock && { id: 'urgent', label: 'À faire' },
    showMine && { id: 'moi', label: 'Mon travail' },
    isAdmin && { id: 'jour', label: "Aujourd'hui" },
    show('tb_ventes') && { id: 'semaine', label: 'Semaine' },
    (show('tb_argent') || show('tb_paiements')) && { id: 'argent', label: 'Argent' },
    (show('tb_sources') || canAudience || show('tb_installations')) && { id: 'clients', label: 'Clients' },
    show('tb_stock') && { id: 'stock', label: 'Stock' },
  ].filter(Boolean) as { id: string; label: string }[];

  return (
    <div className="dash">
      <header className="dash-hero">
        <div className="dash-hero-txt">
          <span className="dash-date">{dateLabel}</span>
          <h1>Bonjour{firstName ? ` ${firstName}` : ''}</h1>
          {isAdmin && <p>{show('tb_activite') && <>{plural(s.received, 'commande')} aujourd'hui</>}{show('tb_activite') && show('tb_argent') && ' · '}{show('tb_argent') && <>{fcfa(s.revenue)} encaissés</>}</p>}
        </div>
        {can(profile, 'produits') && <Link className="btn btn-buy dash-hero-btn" to="/admin/produits"><Icon name="plus" size={18} /> Nouveau produit</Link>}
      </header>

      {sectors.length > 2 && (
        <nav className="dash-jump" aria-label="Aller à une rubrique">
          {sectors.map((x) => <a key={x.id} href={`#${x.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(x.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>{x.label}</a>)}
        </nav>
      )}

      {!DASH_ANY(show) && <div className="card empty"><b>Aucun bloc à afficher</b><p className="muted small">L'administrateur ne t'a pas encore donné accès aux informations du tableau de bord.</p></div>}

      {anyTodoBlock && (
        <Sector id="urgent" icon="bolt" title="À faire maintenant" hint={todos.length ? 'Le plus urgent en premier. Touche une ligne pour t’en occuper.' : undefined}>
          {todos.length === 0 ? (
            <div className="dash-allgood"><span><Icon name="check" size={20} /></span><div><b>Rien d'urgent</b><p>Tout est traité pour le moment. Les nouvelles commandes s'afficheront ici.</p></div></div>
          ) : (
            <div className="dash-todos">
              {todos.map((t) => (
                go(t.to) ? (
                  <Link key={t.key} to={t.to} className={`dash-todo ${t.tone}`}>
                    <span className="dash-todo-ico"><Icon name={t.icon} size={18} /></span>
                    <span className="dash-todo-txt"><b>{t.n}</b> {t.label}</span>
                    <Icon name="chevron" size={16} />
                  </Link>
                ) : (
                  <div key={t.key} className={`dash-todo ${t.tone} static`}>
                    <span className="dash-todo-ico"><Icon name={t.icon} size={18} /></span>
                    <span className="dash-todo-txt"><b>{t.n}</b> {t.label}</span>
                  </div>
                )
              ))}
            </div>
          )}
        </Sector>
      )}

      {showMine && (
        <Sector id="moi" icon="users" title="Mon travail" hint="Tes propres chiffres, mis à jour en direct.">
          {wantDriver && <>
            <h3 className="dash-sub">Mes livraisons</h3>
            <div className="dash-stats">
              {show('tb_mes_livraisons') && <>
                <Stat icon="truck" label="À livrer" value={driver.toDeliver} tone={driver.toDeliver ? 'warn' : undefined} sub={go('/livraison') ? <Link to="/livraison">Ouvrir mes livraisons</Link> : 'à livrer maintenant'} />
                <Stat icon="truck" label="En route" value={driver.enRoute} sub="colis partis" />
                <Stat icon="check" label="Livrées aujourd'hui" value={driver.deliveredToday} sub={`${driver.deliveredWeek} cette semaine`} />
              </>}
              {show('tb_mon_argent') && <>
                <Stat icon="wallet" money label="Encaissé aujourd'hui" value={fcfa(driver.collectedToday)} sub={`${fcfa(driver.remittedToday)} déjà remis`} />
                <Stat icon="wallet" money label="À remettre à la boutique" value={fcfa(driver.toRemit)} tone={driver.toRemit ? 'ko' : undefined} sub={plural(driver.toRemitCount, 'livraison')} />
              </>}
              {show('tb_mes_gains') && <>
                <Stat icon="up" money label="Mes frais aujourd'hui" value={fcfa(driver.feesToday)} sub={`${fcfa(driver.feesWeek)} cette semaine`} />
                <Stat icon="wallet" money label="La boutique me doit" value={fcfa(driver.feesDue)} tone={driver.feesDue ? 'ok' : undefined} sub="frais pas encore réglés" />
              </>}
            </div>
          </>}
          {(show('tb_file_appels') || wantAgent) && <>
            <h3 className="dash-sub">Mes appels</h3>
            <div className="dash-stats">
              {show('tb_file_appels') && <>
                <Stat icon="phone" label="Nouveaux à appeler" value={calls.fresh} tone={calls.fresh ? 'warn' : undefined} sub={calls.late ? <span className="t-ko">{calls.late} en attente depuis + de 30 min</span> : go('/appels') ? <Link to="/appels">Ouvrir les appels</Link> : 'aucun en retard'} />
                <Stat icon="clock" label="À rappeler" value={calls.recall} sub={`${calls.recallNow} maintenant`} />
                <Stat icon="alert" label="Échecs de livraison" value={calls.failed} tone={calls.failed ? 'ko' : undefined} sub="clients à recontacter" />
              </>}
              {show('tb_mes_appels') && <>
                <Stat icon="check" label="Confirmées par moi" value={agent.confirmedToday} sub={`aujourd'hui · ${plural(agent.cancelledToday, 'annulée')}`} />
                <Stat icon="target" label="Mon taux de confirmation" value={agent.rate === null ? '—' : `${agent.rate} %`} sub={`${agent.deliveredWeek} livrées cette semaine`} />
              </>}
              {show('tb_mes_ventes') && <Stat icon="up" money label="Mon chiffre livré" value={fcfa(agent.revenueToday)} sub={`aujourd'hui · ${fcfa(agent.revenueWeek)} cette semaine`} />}
            </div>
          </>}
        </Sector>
      )}

      {isAdmin && (
        <Sector id="jour" icon="sun" title="Aujourd'hui" hint="Le parcours des commandes du jour, de la réception à l'encaissement.">
          {show('tb_activite') && (
            <div className="dash-flow" aria-label="Parcours des commandes du jour">
              {[
                { l: 'Reçues', v: s.received, ico: 'cart' as IconName },
                { l: 'À appeler', v: s.toCall, ico: 'phone' as IconName, hot: s.toCall > 0 },
                { l: 'En livraison', v: s.inDelivery, ico: 'truck' as IconName },
                { l: 'Livrées', v: s.deliveredCount, ico: 'check' as IconName },
              ].map((step) => (
                <div key={step.l} className={`dash-flow-step ${step.hot ? 'hot' : ''}`}>
                  <span className="dash-flow-ico"><Icon name={step.ico} size={16} /></span>
                  <b>{step.v}</b><span>{step.l}</span>
                </div>
              ))}
            </div>
          )}
          <div className="dash-stats">
            {show('tb_argent') && <Stat wide icon="wallet" money label="Encaissé aujourd'hui" value={fcfa(s.revenue)} sub={`${plural(s.deliveredCount, 'livraison')} · argent chez les livreurs`} />}
            {show('tb_activite') && <>
              <Stat icon="target" label="Taux de confirmation" value={s.confirmRate === null ? '—' : `${s.confirmRate} %`} sub="des commandes traitées" />
              <Stat icon="x" label="Annulées" value={s.cancelled} sub="aujourd'hui" />
              <Stat icon="truck" label="Sans livreur" value={s.unassigned} tone={s.unassigned ? 'ko' : undefined} sub={s.unassigned ? 'à attribuer' : 'tout est attribué'} />
            </>}
          </div>
        </Sector>
      )}

      {show('tb_ventes') && (
        <Sector id="semaine" icon="chart" title="Ventes de la semaine" hint="Depuis lundi · calculé sur les livraisons terminées" action={go('/admin/commandes') ? <Link className="dash-more" to="/admin/commandes">Commandes <Icon name="chevron" size={14} /></Link> : undefined}>
          <div className="dash-stats">
            <Stat wide icon="wallet" money label="Encaissé cette semaine" value={fcfa(sales.revenue)} sub={plural(sales.deliveries, 'livraison terminée', 'livraisons terminées')} />
            <Stat icon="calendar" label="Meilleur jour" value={sales.bestDay ? sales.bestDay.label : '—'} sub={sales.bestDay ? `${fcfa(sales.bestDay.revenue)} · ${plural(sales.bestDay.deliveries, 'livraison')}` : 'pas encore de livraison'} />
            <Stat icon="cart" money label="Panier moyen" value={fcfa(sales.averageBasket)} sub="livraison comprise" />
            <Stat icon="spark" text label="Top produit du jour" value={sales.topToday?.name ?? '—'} sub={sales.topToday ? `${sales.topToday.quantity} vendu${sales.topToday.quantity > 1 ? 's' : ''} · ${fcfa(sales.topToday.revenue)}` : 'pas encore de vente livrée'} />
          </div>
          <div className="dashboard-charts">
            <div className="card dashboard-chart-card">
              <div className="dashboard-card-head"><div><h3>Encaissements par jour</h3><p className="muted small">Montant remis par les clients à la livraison</p></div><span className="dashboard-chart-unit">F CFA</span></div>
              {sales.deliveries === 0 ? <p className="dashboard-chart-empty">Les premières ventes livrées apparaîtront ici.</p> : (
                <div className="dashboard-bars" role="list" aria-label="Encaissements quotidiens depuis lundi">
                  {sales.days.map((day) => <div className={`dashboard-bar-col ${day.today ? 'today' : ''}`} key={day.key} role="listitem" aria-label={`${day.label} : ${fcfa(day.revenue)}, ${plural(day.deliveries, 'livraison')}`}>
                    <b className="dashboard-bar-value">{shortMoney(day.revenue)}</b>
                    <div className="dashboard-bar-track"><i style={{ height: `${day.revenue ? Math.max(8, (day.revenue / sales.maxRevenue) * 100) : 0}%` }} /></div>
                    <span className="dashboard-bar-day">{day.label}</span><small>{day.deliveries} liv.</small>
                  </div>)}
                </div>
              )}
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
            <div><span>Reçues</span><b>{sales.received}</b></div>
            <div><span>À traiter</span><b>{sales.toProcess}</b></div>
            <div><span>En livraison</span><b>{sales.inDelivery}</b></div>
            <div><span>Livrées</span><b>{sales.completed}</b></div>
            <div><span>Annulées</span><b>{sales.cancelled}</b></div>
          </div>
        </Sector>
      )}

      {(show('tb_argent') || show('tb_paiements')) && (
        <Sector id="argent" icon="wallet" title="Argent" hint="Ce que les livreurs doivent remettre, et ce que la boutique leur doit." action={go('/admin/paiements') ? <Link className="dash-more" to="/admin/paiements">Paiements <Icon name="chevron" size={14} /></Link> : undefined}>
          <div className="dash-cards">
            {show('tb_argent') && <div className="card dash-list">
              <div className="dash-list-head"><h3>À récupérer chez les livreurs</h3><b className="tab">{fcfa(cashDue)}</b></div>
              {cashByDriver.length === 0 ? <p className="dash-list-empty">Aucune livraison encaissée aujourd'hui.</p> : cashByDriver.map(({ d, total, n, returned }) => (
                <div key={d.id} className="dash-row"><span className="dash-avatar">{initials(d.full_name)}</span><span className="dash-row-main"><b>{d.full_name}</b><small>{plural(n, 'livraison')} à remettre · {fcfa(returned)} déjà remis</small></span><b className="tab">{fcfa(total)}</b></div>
              ))}
            </div>}
            {show('tb_paiements') && <div className="card dash-list">
              <div className="dash-list-head"><h3>À verser aux livreurs</h3><b className="tab">{fcfa(feesDue)}</b></div>
              {feesByDriver.length === 0 ? <p className="dash-list-empty">Aucun frais de livraison en attente aujourd'hui.</p> : feesByDriver.map(({ d, total, n }) => (
                <div key={d.id} className="dash-row"><span className="dash-avatar">{initials(d.full_name)}</span><span className="dash-row-main"><b>{d.full_name}</b><small>{plural(n, 'livraison non réglée', 'livraisons non réglées')}</small></span><b className="tab">{fcfa(total)}</b></div>
              ))}
            </div>}
          </div>
        </Sector>
      )}

      {(show('tb_sources') || canAudience || show('tb_installations')) && (
        <Sector id="clients" icon="users" title="Clients et audience" hint="D'où viennent les commandes, qui visite la boutique, qui a installé l'application.">
          {show('tb_sources') && <div className="card dash-list">
            <div className="dash-list-head"><h3>D'où viennent les commandes</h3><span className="muted small">aujourd'hui</span></div>
            {s.bySource.length === 0 ? <p className="dash-list-empty">Pas encore de commande aujourd'hui.</p> : s.bySource.map(([src, n]) => (
              <div key={src} className="dash-source">
                <div className="dash-source-top"><span>{SOURCE_LABEL[src] ?? src}</span><b>{n} <small>· {Math.round((n / s.received) * 100)} %</small></b></div>
                <div className="rail"><i style={{ width: `${(n / s.received) * 100}%` }} /></div>
              </div>
            ))}
          </div>}
          {canAudience && <div className="dash-block">
            <div className="dash-block-head"><h3>Audience de la boutique</h3><span className="audience-updated">Mise à jour chaque minute</span></div>
            {audienceError && <div className="audience-error">Les statistiques ne sont pas disponibles. Vérifie que la migration Supabase 0008 est appliquée et que ton compte a accès au tableau de bord.</div>}
            <div className="dash-stats">
              <Stat icon="users" label="Visites aujourd’hui" value={audienceLoading ? '…' : audience.visits_today} sub={plural(audience.sessions_today, 'session')} />
              <Stat icon="calendar" label="Visites ce mois" value={audienceLoading ? '…' : audience.visits_month} sub={plural(audience.sessions_month, 'session')} />
              <Stat icon="chart" label="Audience cumulée" value={audienceLoading ? '…' : audience.visits_all_time} sub="pages vues au total" />
              <Stat icon="target" label="Intérêt produits" value={audienceLoading ? '…' : audience.clicks_today} sub={`aujourd'hui · ${audience.clicks_month} ce mois`} />
            </div>
            <div className="dashboard-charts">
              <div className="card dashboard-chart-card">
                <div className="dashboard-card-head"><div><h3>Visites par jour</h3><p className="muted small">Depuis le début du mois</p></div><span className="dashboard-chart-unit">Visites</span></div>
                {audience.visits_by_day.length === 0 ? <p className="dashboard-chart-empty">Les premières visites apparaîtront ici.</p> : <div className="audience-bars" role="list" aria-label="Visites quotidiennes du mois">
                  {audience.visits_by_day.map((day, i) => {
                    const max = Math.max(1, ...audience.visits_by_day.map((point) => point.visits));
                    const dayNumber = day.day.slice(-2);
                    const todayKey = dakarDayKey(new Date());
                    return <div className={`audience-bar-col ${day.day === todayKey ? 'today' : ''}`} key={day.day} role="listitem" title={`${day.day} : ${plural(day.visits, 'visite')}`} aria-label={`${day.day} : ${day.visits} visites`}>
                      <div className="audience-bar-track"><i style={{ height: `${day.visits ? Math.max(5, (day.visits / max) * 100) : 0}%` }} /></div>
                      <small>{i === 0 || i === audience.visits_by_day.length - 1 || Number(dayNumber) % 5 === 0 ? dayNumber : ''}</small>
                    </div>;
                  })}
                </div>}
              </div>
              <div className="card dashboard-chart-card audience-products">
                <div className="dashboard-card-head"><div><h3>Produits les plus regardés</h3><p className="muted small">Aujourd’hui</p></div><span className="dashboard-rank-badge">Top 5</span></div>
                {audience.products_today.length === 0 ? <p className="dashboard-chart-empty">Aucun produit consulté pour le moment.</p> : <div className="audience-product-list">
                  {audience.products_today.map((p, i) => <div className="audience-product-row" key={p.slug}>
                    <span className="dashboard-product-rank">{i + 1}</span><b title={p.name}>{p.name}</b><span title={`${p.clicks} sessions ayant cliqué · ${p.views} pages produit vues`}><strong>{p.clicks}</strong> sessions · {p.views} vues</span>
                  </div>)}
                </div>}
                <p className="audience-footnote">Une session = une visite sur un navigateur, comptée une fois par jour et par produit.</p>
              </div>
            </div>
          </div>}
          {show('tb_installations') && <InstallStats />}
        </Sector>
      )}

      {show('tb_stock') && (
        <Sector id="stock" icon="box" title="Stock" hint="Produits en ligne dont le stock passe sous le seuil d'alerte." action={can(profile, 'produits') ? <Link className="dash-more" to="/admin/produits">Produits <Icon name="chevron" size={14} /></Link> : undefined}>
          <div className="card dash-list">
            {lowStock.length === 0 ? <div className="dash-allgood flat"><span><Icon name="check" size={18} /></span><div><b>Tout va bien</b><p>Tous les produits en ligne ont assez de stock.</p></div></div> : lowStock.map((p) => {
              const left = Math.max(0, p.stock - p.reserved);
              return <div key={p.id} className="dash-row"><span className={`dash-stock-dot ${left === 0 ? 'out' : ''}`} /><span className="dash-row-main"><b>{p.name}</b><small>alerte à {p.low_stock_alert}</small></span><b className={left === 0 ? 't-ko' : 't-warn'}>{left === 0 ? 'Épuisé' : `${left} dispo`}</b></div>;
            })}
          </div>
        </Sector>
      )}
    </div>
  );
}

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';

function Sector({ id, icon, title, hint, action, children }: { id: string; icon: IconName; title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="dash-sector" id={id} aria-labelledby={`${id}-t`}>
      <header className="dash-sector-head">
        <span className="dash-sector-ico"><Icon name={icon} size={18} /></span>
        <div className="dash-sector-title"><h2 id={`${id}-t`}>{title}</h2>{hint && <p>{hint}</p>}</div>
        {action}
      </header>
      {children}
    </section>
  );
}

function Stat({ icon, label, value, sub, tone, money, text, wide }: { icon: IconName; label: string; value: ReactNode; sub?: ReactNode; tone?: 'ok' | 'ko' | 'warn'; money?: boolean; text?: boolean; wide?: boolean }) {
  return (
    <div className={`dstat ${tone ? `is-${tone}` : ''} ${wide ? 'dstat-wide' : ''}`}>
      <div className="dstat-top"><span className="dstat-ico"><Icon name={icon} size={15} /></span><span className="dstat-l">{label}</span></div>
      <span className={`dstat-v ${money ? 'money' : ''} ${text ? 'text' : ''}`} title={typeof value === 'string' ? value : undefined}>{value}</span>
      {sub && <span className="dstat-s">{sub}</span>}
    </div>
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
    <div className="dash-block">
      <div className="dash-block-head"><h3>Installations de l’application</h3><span className="audience-updated">{shopName()} sur les téléphones</span></div>
      {err && <div className="audience-error">Chiffres indisponibles. Vérifie que la migration Supabase 0015 est appliquée.</div>}
      <div className="dash-stats">
        <Stat icon="download" label="Installée sur" value={v(st?.installed_total)} sub="appareils au total" />
        <Stat icon="plus" label="Nouvelles" value={v(st?.installed_today)} sub={`aujourd’hui · ${st?.installed_7d ?? 0} en 7 j · ${st?.installed_30d ?? 0} en 30 j`} />
        <Stat icon="check" label="Toujours utilisée" value={v(st?.active_30d)} sub="ouverte ces 30 derniers jours" />
        <Stat icon="bell" label="Alertes acceptées" value={v(st?.push_on)} sub={`${st?.push_denied ?? 0} refus · ${st?.devices_total ?? 0} appareils venus`} />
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
    </div>
  );
}
