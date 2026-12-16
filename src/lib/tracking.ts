import { useEffect, useState } from 'react';
import { supabase, errorMessage } from './supabase';

/**
 * Suivi GPS du livreur pendant sa tournée.
 * La position n'est envoyée que lorsque la tournée est démarrée, environ toutes les 30 secondes
 * (ou plus tôt s'il a bougé de plus de 80 m). L'écran reste allumé pendant la tournée,
 * car un navigateur arrête la localisation quand l'écran s'éteint.
 */

export interface TrackState {
  active: boolean;
  starting: boolean;
  lastSent: number | null;
  accuracy: number | null;
  error: string | null;
}

const EVERY_MS = 30_000;
const MIN_MOVE_M = 80;

let state: TrackState = { active: false, starting: false, lastSent: null, accuracy: null, error: null };
const listeners = new Set<(s: TrackState) => void>();
let watchId: number | null = null;
let wakeLock: { release: () => Promise<void> } | null = null;
let last: GeolocationPosition | null = null;
let lastSentPos: { lat: number; lng: number } | null = null;
let resumeChecked = false;

function set(p: Partial<TrackState>) { state = { ...state, ...p }; listeners.forEach((l) => l(state)); }

function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = 6371000, t = Math.PI / 180;
  const x = (b.lng - a.lng) * t * Math.cos(((a.lat + b.lat) / 2) * t), y = (b.lat - a.lat) * t;
  return Math.sqrt(x * x + y * y) * r;
}

async function keepScreenOn() {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
    if (nav.wakeLock && document.visibilityState === 'visible') wakeLock = await nav.wakeLock.request('screen');
  } catch { /* pas grave : l'écran peut s'éteindre */ }
}
function onVisible() { if (state.active && document.visibilityState === 'visible') { void keepScreenOn(); if (last) void send(last, true); } }

async function send(p: GeolocationPosition, force = false) {
  last = p;
  const pos = { lat: p.coords.latitude, lng: p.coords.longitude };
  const due = !state.lastSent || Date.now() - state.lastSent >= EVERY_MS;
  const moved = lastSentPos ? metres(lastSentPos, pos) >= MIN_MOVE_M : true;
  if (!force && !due && !moved) return;
  set({ lastSent: Date.now(), accuracy: Math.round(p.coords.accuracy) });
  lastSentPos = pos;
  const { data, error } = await supabase.rpc('driver_ping', {
    p_lat: pos.lat, p_lng: pos.lng, p_accuracy: p.coords.accuracy,
    p_speed: p.coords.speed, p_heading: p.coords.heading,
  });
  if (error) set({ error: errorMessage(error) });
  else if (data === false) stopLocal(); // la tournée a été fermée ailleurs
  else if (state.error) set({ error: null });
}

function geoError(e: GeolocationPositionError) {
  set({ error: e.code === e.PERMISSION_DENIED
    ? 'Localisation refusée : autorise la position pour yeexnakk.com dans les réglages du téléphone.'
    : 'Position introuvable pour le moment : vérifie que la localisation (GPS) est activée.' });
}

function watch() {
  if (watchId !== null) return;
  watchId = navigator.geolocation.watchPosition((p) => void send(p), geoError, { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 });
  document.addEventListener('visibilitychange', onVisible);
  void keepScreenOn();
}

function stopLocal() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null; last = null; lastSentPos = null;
  document.removeEventListener('visibilitychange', onVisible);
  void wakeLock?.release().catch(() => undefined); wakeLock = null;
  set({ active: false, starting: false, lastSent: null, accuracy: null });
}

export async function startTour() {
  if (!('geolocation' in navigator)) { set({ error: 'Ce téléphone ne permet pas la localisation.' }); return; }
  set({ starting: true, error: null });
  // demande l'autorisation avant d'ouvrir la tournée
  const ok = await new Promise<boolean>((resolve) => navigator.geolocation.getCurrentPosition(
    (p) => { last = p; resolve(true); }, (e) => { geoError(e); resolve(false); }, { enableHighAccuracy: true, timeout: 20_000 }));
  if (!ok) { set({ starting: false }); return; }
  const { error } = await supabase.rpc('shift_start');
  if (error) { set({ starting: false, error: errorMessage(error) }); return; }
  set({ active: true, starting: false });
  if (last) await send(last, true);
  watch();
}

export async function endTour() {
  stopLocal();
  const { error } = await supabase.rpc('shift_end');
  if (error) set({ error: errorMessage(error) });
}

/** Au rechargement de l'application : reprend la tournée encore ouverte */
async function resume(userId: string) {
  if (resumeChecked || !userId) return;
  resumeChecked = true;
  const { data } = await supabase.from('driver_shifts').select('id').eq('driver_id', userId).is('ended_at', null).maybeSingle();
  if (data && 'geolocation' in navigator) { set({ active: true }); watch(); }
}

/** Dernière position connue, pour la noter au moment d'une livraison */
export function currentPosition(): Promise<GeolocationPosition | null> {
  if (last && Date.now() - last.timestamp < 120_000) return Promise.resolve(last);
  if (!('geolocation' in navigator)) return Promise.resolve(null);
  return new Promise((resolve) => navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), { enableHighAccuracy: true, timeout: 8_000, maximumAge: 60_000 }));
}

/** Note la position du colis livré / en échec, seulement pendant une tournée (sans bloquer la livraison) */
export async function notePoint(orderId: string, action: 'en_route' | 'livree' | 'echec') {
  if (!state.active) return;
  const p = await currentPosition();
  if (!p) return;
  await supabase.rpc('delivery_point', { p_order: orderId, p_action: action, p_lat: p.coords.latitude, p_lng: p.coords.longitude, p_accuracy: p.coords.accuracy });
}

export function useTracking(userId: string) {
  const [s, setS] = useState(state);
  useEffect(() => { listeners.add(setS); void resume(userId); return () => { listeners.delete(setS); }; }, [userId]);
  return s;
}
