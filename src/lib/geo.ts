/**
 * Distances, trajets et temps d'arrivée pour le suivi des livreurs.
 * Le trajet vient d'OSRM (logiciel libre, routes OpenStreetMap, service de démonstration gratuit) :
 * on ne le demande que pour le livreur affiché, au plus une fois par minute, et on garde le résultat.
 * Si le service ne répond pas, on estime à vol d'oiseau.
 */

export interface LatLng { lat: number; lng: number }
export interface Route { points: [number, number][]; km: number; min: number; max: number; estimated: boolean }

export function metres(a: LatLng, b: LatLng) {
  const r = 6371000, t = Math.PI / 180;
  const dLat = (b.lat - a.lat) * t, dLng = (b.lng - a.lng) * t;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

// Les temps d'OSRM sont calculés sans circulation : à Dakar on affiche une fourchette
// qui va du temps « route libre » à ce temps majoré pour les bouchons.
const TRAFFIC = 1.6;
const cache = new Map<string, { at: number; route: Route }>();
const key = (a: LatLng, b: LatLng) => `${a.lat.toFixed(3)},${a.lng.toFixed(3)}>${b.lat.toFixed(4)},${b.lng.toFixed(4)}`;

function guess(a: LatLng, b: LatLng): Route {
  const km = (metres(a, b) * 1.35) / 1000;   // les rues ne sont pas en ligne droite
  const min = Math.max(1, Math.round((km / 25) * 60)); // 25 km/h en moyenne en ville
  return { points: [[a.lat, a.lng], [b.lat, b.lng]], km: Math.round(km * 10) / 10, min, max: Math.round(min * TRAFFIC), estimated: true };
}

export async function routeTo(a: LatLng, b: LatLng): Promise<Route> {
  const k = key(a, b), hit = cache.get(k);
  if (hit && Date.now() - hit.at < 60_000) return hit.route;
  let route: Route;
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=simplified&geometries=geojson`;
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 8000);
    const res = await fetch(url, { signal: ctl.signal }); clearTimeout(timer);
    const j = await res.json() as { code: string; routes?: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[] };
    const r = j.routes?.[0];
    if (j.code !== 'Ok' || !r) throw new Error('no route');
    const min = Math.max(1, Math.round(r.duration / 60));
    route = { points: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]), km: Math.round(r.distance / 100) / 10, min, max: Math.round(min * TRAFFIC), estimated: false };
  } catch {
    route = guess(a, b);
  }
  cache.set(k, { at: Date.now(), route });
  return route;
}

export const etaLabel = (r: Route) => (r.min === r.max ? `≈ ${r.min} min` : `${r.min} à ${r.max} min`);

/** Lien d'itinéraire vers un point (ouvre Google Maps ou l'application de cartes du téléphone) */
export const directionsLink = (p: LatLng) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&travelmode=driving`;
