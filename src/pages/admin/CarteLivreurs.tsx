import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { supabase, type Zone } from '../../lib/supabase';
import { useLiveRefresh } from '../../lib/useLiveRefresh';
import { phone as fmtPhone, telLink, timeAgo } from '../../lib/format';
import { etaLabel, metres, routeTo, type Route } from '../../lib/geo';
import { EmptyState, Note, PageHeader, Panel, Stat, Stats } from '../../components/kit';

/**
 * Carte en direct des livreurs : position, secteurs à livrer (cercles), trajet vers le prochain secteur,
 * temps estimé, et s'il roule ou s'il est à l'arrêt.
 */

interface Live { driver_id: string; shift_id: string | null; lat: number; lng: number; accuracy: number | null; speed: number | null; updated_at: string }
interface Driver { id: string; full_name: string; phone: string | null }
interface Point { order_id: string; action: string; lat: number; lng: number; recorded_at: string }
interface Pos { driver_id: string; lat: number; lng: number; recorded_at: string }
interface Parcel { id: string; driver_id: string; status: string; customer_name: string; zone_id: string | null; zone_label: string; ref: string }
type Placed = Zone & { center_lat: number; center_lng: number };
interface Situation {
  target: Placed | null;      // prochain secteur où il doit aller
  inside: Placed | null;      // secteur où il se trouve déjà
  moving: boolean;
  stoppedSince: string | null;
  route: Route | null;
}

const DAKAR: L.LatLngTuple = [14.7167, -17.4677];
const OLD_MIN = 5;      // au-delà, la position est grisée (signal perdu, écran éteint…)
const MOVE_M = 60;      // il a bougé de plus de 60 m → il roule
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const minutesOld = (iso: string) => (Date.now() - new Date(iso).getTime()) / 60000;
const placed = (z: Zone | undefined): z is Placed => !!z && z.center_lat != null && z.center_lng != null;
const centre = (z: Placed) => ({ lat: z.center_lat, lng: z.center_lng });

export default function CarteLivreurs() {
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const fitted = useRef(false);
  const lastCentred = useRef<string | null>(null);
  const [live, setLive] = useState<Live[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [parcels, setParcels] = useState<Parcel[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [recent, setRecent] = useState<Pos[]>([]);
  const [routes, setRoutes] = useState<Record<string, Route | null>>({});
  const [sel, setSel] = useState<string | null>(null);
  const [trail, setTrail] = useState<Pos[]>([]);
  const [points, setPoints] = useState<Point[]>([]);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const since = new Date(Date.now() - 30 * 60000).toISOString();
    const [l, d, o, z, r] = await Promise.all([
      supabase.from('driver_live').select('*'),
      supabase.from('profiles').select('id, full_name, phone').or('role.eq.livreur,permissions.cs.{livraison}'),
      supabase.from('orders').select('id, driver_id, status, customer_name, zone_id, zone_label, ref').in('status', ['confirmee', 'en_route']).not('driver_id', 'is', null),
      supabase.from('zones').select('*'),
      supabase.from('driver_positions').select('driver_id, lat, lng, recorded_at').gte('recorded_at', since).order('recorded_at', { ascending: false }).limit(3000),
    ]);
    setLive((l.data ?? []) as Live[]); setDrivers((d.data ?? []) as Driver[]); setParcels((o.data ?? []) as Parcel[]);
    setZones((z.data ?? []) as Zone[]); setRecent((r.data ?? []) as Pos[]); setLoaded(true);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useLiveRefresh(load, { tables: ['driver_live', 'orders'], every: 30_000 });

  const nameOf = (id: string) => drivers.find((d) => d.id === id)?.full_name ?? 'Livreur';
  const parcelsOf = (id: string) => parcels.filter((p) => p.driver_id === id);
  const zoneOf = (p: Parcel) => zones.find((z) => z.id === p.zone_id) ?? zones.find((z) => z.name === p.zone_label);

  // où en est chaque livreur : secteur visé, déjà dans le secteur, roule ou arrêté
  function situation(l: Live): Situation {
    const here = { lat: l.lat, lng: l.lng };
    const mine = parcelsOf(l.driver_id);
    const sectors = [...new Map(mine.map((p) => [zoneOf(p)?.id, zoneOf(p)])).values()].filter(placed);
    const inside = sectors.find((z) => metres(here, centre(z)) <= z.radius_m) ?? null;
    // d'abord le secteur d'un colis « en route », sinon le secteur le plus proche
    const enRoute = mine.filter((p) => p.status === 'en_route').map(zoneOf).filter(placed);
    const pool = enRoute.length ? enRoute : sectors;
    const target = pool.sort((a, b) => metres(here, centre(a)) - metres(here, centre(b)))[0] ?? null;
    const mineRecent = recent.filter((p) => p.driver_id === l.driver_id);
    const away = mineRecent.find((p) => metres(here, p) > MOVE_M);   // dernier point éloigné de la position actuelle
    const moving = (l.speed ?? 0) > 1.5 || (!!away && minutesOld(away.recorded_at) < 2);
    return { target, inside, moving, stoppedSince: moving ? null : away?.recorded_at ?? null, route: routes[l.driver_id] ?? null };
  }

  // trajet routier + temps vers le prochain secteur (hors secteur seulement)
  useEffect(() => {
    let off = false;
    void Promise.all(live.map(async (l) => {
      const s = situation(l);
      if (!s.target || s.inside === s.target || minutesOld(l.updated_at) > OLD_MIN) return [l.driver_id, null] as const;
      return [l.driver_id, await routeTo({ lat: l.lat, lng: l.lng }, centre(s.target))] as const;
    })).then((list) => { if (!off) setRoutes(Object.fromEntries(list)); });
    return () => { off = true; };
  }, [live, parcels, zones]); // eslint-disable-line react-hooks/exhaustive-deps

  // trajet parcouru et points de livraison du livreur choisi (tournée en cours)
  useEffect(() => {
    const l = live.find((x) => x.driver_id === sel);
    if (!sel || !l?.shift_id) { setTrail([]); setPoints([]); return; }
    void Promise.all([
      supabase.from('driver_positions').select('driver_id, lat, lng, recorded_at').eq('shift_id', l.shift_id).order('recorded_at').limit(2000),
      supabase.from('delivery_points').select('order_id, action, lat, lng, recorded_at').eq('driver_id', sel).gte('recorded_at', new Date(Date.now() - 86400000).toISOString()),
    ]).then(([p, d]) => { setTrail((p.data ?? []) as Pos[]); setPoints((d.data ?? []) as Point[]); });
  }, [sel, live]);

  // carte (OpenStreetMap, gratuite)
  useEffect(() => {
    if (!mapEl.current || map.current) return;
    map.current = L.map(mapEl.current, { zoomControl: true }).setView(DAKAR, 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; contributeurs <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => { map.current?.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const m = map.current, g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    // cercles des secteurs qui ont des colis à livrer
    const selZones = new Set(sel ? parcelsOf(sel).map((p) => zoneOf(p)?.id) : []);
    const byZone = new Map<string, { z: Placed; n: number }>();
    for (const p of parcels) { const z = zoneOf(p); if (placed(z)) byZone.set(z.id, { z, n: (byZone.get(z.id)?.n ?? 0) + 1 }); }
    for (const { z, n } of byZone.values()) {
      const mineSel = selZones.has(z.id);
      L.circle([z.center_lat, z.center_lng], { radius: z.radius_m, color: mineSel ? '#FF7A00' : '#4A0B73', weight: mineSel ? 3 : 1.5, fillOpacity: mineSel ? 0.15 : 0.06, dashArray: mineSel ? undefined : '6 6' })
        .bindTooltip(`${esc(z.name)} · ${n} colis`, { direction: 'center', permanent: mineSel, className: 'fleet-zone-tip' }).addTo(g);
    }
    if (trail.length > 1) L.polyline(trail.map((p) => [p.lat, p.lng] as L.LatLngTuple), { color: '#FF7A00', weight: 4, opacity: 0.8 }).addTo(g);
    for (const p of points) {
      L.circleMarker([p.lat, p.lng], { radius: 7, color: '#fff', weight: 2, fillOpacity: 1, fillColor: p.action === 'livree' ? '#17803D' : p.action === 'echec' ? '#C2261B' : '#4A0B73' })
        .bindTooltip(`${p.action === 'livree' ? 'Livré' : p.action === 'echec' ? 'Échec' : 'Parti'} à ${new Date(p.recorded_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`).addTo(g);
    }
    for (const l of live) {
      const s = situation(l);
      // chemin à prendre : pointillés bleus vers le prochain secteur
      if (s.route && (!sel || sel === l.driver_id))
        L.polyline(s.route.points, { color: '#1D6FE0', weight: sel === l.driver_id ? 5 : 3, opacity: 0.85, dashArray: '8 8' })
          .bindTooltip(`Vers ${esc(s.target?.name ?? '')} : ${s.route.km} km · ${etaLabel(s.route)}`).addTo(g);
      const old = minutesOld(l.updated_at) > OLD_MIN;
      const icon = L.divIcon({ className: '', html: `<span class="fleet-pin${old ? ' old' : ''}${s.moving && !old ? ' moving' : ''}">${esc(nameOf(l.driver_id).split(' ')[0])}</span>`, iconSize: [0, 0] });
      L.marker([l.lat, l.lng], { icon }).on('click', () => setSel(l.driver_id))
        .bindTooltip(`${esc(nameOf(l.driver_id))} · ${parcelsOf(l.driver_id).length} colis · ${timeAgo(l.updated_at)}`).addTo(g);
      if (l.accuracy && l.accuracy > 30 && l.driver_id === sel) L.circle([l.lat, l.lng], { radius: l.accuracy, color: '#4A0B73', weight: 1, fillOpacity: 0.08 }).addTo(g);
    }
    const s = live.find((x) => x.driver_id === sel);
    if (s && lastCentred.current !== sel) {
      const r = routes[s.driver_id];
      const b = L.latLngBounds([[s.lat, s.lng]]); r?.points.forEach((p) => b.extend(p));
      m.fitBounds(b.pad(0.25), { maxZoom: 15 }); lastCentred.current = sel;
    } else if (!sel) {
      lastCentred.current = null;
      if (!fitted.current && live.length) { m.fitBounds(L.latLngBounds(live.map((l) => [l.lat, l.lng] as L.LatLngTuple)).pad(0.3), { maxZoom: 15 }); fitted.current = true; }
    }
  }, [live, trail, points, sel, drivers, parcels, zones, routes, recent]); // eslint-disable-line react-hooks/exhaustive-deps

  const fresh = live.filter((l) => minutesOld(l.updated_at) <= OLD_MIN);
  const busy = new Set(parcels.map((p) => p.driver_id));
  const offTour = drivers.filter((d) => busy.has(d.id) && !live.some((l) => l.driver_id === d.id));
  const unplaced = [...new Set(parcels.map((p) => zoneOf(p)).filter((z): z is Zone => !!z && !placed(z)).map((z) => z.name))];
  const moving = live.filter((l) => minutesOld(l.updated_at) <= OLD_MIN && situation(l).moving).length;

  return (
    <>
      <PageHeader icon="truck" title="Carte des livreurs" subtitle="Où sont tes livreurs, les secteurs à livrer, le chemin et le temps pour y arriver. Un livreur doit démarrer sa tournée (localisation) pour pouvoir livrer." />
      <Stats min={150}>
        <Stat label="En tournée" value={live.length} hint={`${fresh.length} avec un signal récent`} />
        <Stat label="En mouvement" value={moving} hint={`${Math.max(0, fresh.length - moving)} à l'arrêt`} />
        <Stat label="Colis en cours" value={parcels.length} hint="confirmés ou en route" />
        <Stat label="Avec colis, hors tournée" value={offTour.length} tone={offTour.length ? 'warn' : undefined} hint="n'ont pas démarré leur tournée" />
      </Stats>
      <Panel icon="pin" title="En direct">
        <div className="fleet">
          <div ref={mapEl} className="fleet-map" role="application" aria-label="Carte des livreurs" />
          <div className="fleet-list">
            {!loaded ? <EmptyState icon="truck" title="Chargement…" /> : live.length === 0 && offTour.length === 0
              ? <EmptyState icon="truck" title="Aucun livreur en tournée">Dans « Mes livraisons », le livreur appuie sur « Je démarre ma tournée ».</EmptyState>
              : <>
                {live.map((l) => {
                  const d = drivers.find((x) => x.id === l.driver_id); const old = minutesOld(l.updated_at) > OLD_MIN;
                  const s = situation(l); const mine = parcelsOf(l.driver_id);
                  const sectors = [...new Set(mine.map((p) => p.zone_label))];
                  return (
                    <button key={l.driver_id} type="button" className={`fleet-item ${sel === l.driver_id ? 'sel' : ''}`} onClick={() => setSel(sel === l.driver_id ? null : l.driver_id)}>
                      <b>{d?.full_name ?? 'Livreur'} {!old && <span className={`fleet-state ${s.moving ? 'on' : ''}`}>{s.moving ? 'En mouvement' : 'À l\'arrêt'}</span>}</b>
                      <span className="small">{mine.length} colis · {sectors.join(', ') || 'aucun colis'}</span>
                      {old
                        ? <span className="small num-neg">Signal perdu {timeAgo(l.updated_at)} (écran éteint ou pas de réseau)</span>
                        : s.inside
                          ? <span className="small num-pos">Dans le secteur {s.inside.name}</span>
                          : s.target && s.route
                            ? <span className="small">Vers <b>{s.target.name}</b> : {s.route.km} km · <b>{etaLabel(s.route)}</b>{s.route.estimated ? ' (estimation)' : ''}</span>
                            : s.target ? <span className="small muted">Calcul du trajet vers {s.target.name}…</span> : null}
                      {!old && !s.moving && s.stoppedSince && <span className="small muted">Arrêté depuis {timeAgo(s.stoppedSince).replace(/^il y a /, '')}</span>}
                      <span className="small muted">Position {timeAgo(l.updated_at)}</span>
                      {d?.phone && <a className="small" href={telLink(d.phone)} onClick={(e) => e.stopPropagation()}>{fmtPhone(d.phone)}</a>}
                    </button>
                  );
                })}
                {offTour.map((d) => (
                  <div key={d.id} className="fleet-item">
                    <b>{d.full_name}</b>
                    <span className="small num-neg">{parcelsOf(d.id).length} colis · tournée non démarrée : il ne peut pas livrer tant qu'il n'active pas sa localisation</span>
                    {d.phone && <a className="small" href={telLink(d.phone)}>{fmtPhone(d.phone)}</a>}
                  </div>
                ))}
              </>}
          </div>
        </div>
        <Note tone="info">Cercles : secteurs à livrer (orange = ceux du livreur choisi). Pointillés bleus : chemin conseillé vers son prochain secteur. Trait orange : trajet déjà parcouru. Points : vert = livré, rouge = échec, violet = parti livrer. Le temps affiché va de « route libre » à « avec bouchons ».</Note>
        {unplaced.length > 0 && <Note tone="warn">Ces quartiers n'ont pas encore de position sur la carte : {unplaced.join(', ')}. Ajoute-la dans « Zones de livraison ».</Note>}
      </Panel>
    </>
  );
}
