// Appareil du visiteur (anonyme) : installation de l'application et notifications clients.
import { publicSupabaseUrl, supabase } from './supabase';

const KEY = 'yn-device';
const SEEN = 'yn-device-seen';

export type Platform = 'android' | 'ios' | 'ordinateur' | 'autre';
export type ClientPush = 'on' | 'off' | 'denied' | 'unsupported' | 'ios-install';

export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isAndroid = () => /android/i.test(navigator.userAgent);
export const isMobile = () => isIos() || isAndroid() || /mobi/i.test(navigator.userAgent);
export const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches
  || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function platform(): Platform {
  if (isIos()) return 'ios';
  if (isAndroid()) return 'android';
  if (!/mobi|tablet/i.test(navigator.userAgent)) return 'ordinateur';
  return 'autre';
}

export function deviceId(): string {
  try {
    let id = localStorage.getItem(KEY);
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
      id = crypto.randomUUID();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

function b64ToUint8(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export const notifyFnUrl = () => `${publicSupabaseUrl}/functions/v1/notify`;

/** S'abonne aux notifications push de ce navigateur (sans redemander l'autorisation) */
export async function pushSubscription(): Promise<PushSubscription> {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const r = await fetch(notifyFnUrl(), { method: 'GET' });
    const { publicKey } = await r.json();
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(publicKey) });
  }
  return sub;
}

/** État des notifications clients sur cet appareil */
export async function clientPushState(): Promise<ClientPush> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return isIos() && !isInstalled() ? 'ios-install' : 'unsupported';
  }
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'off';
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    return (await reg?.pushManager.getSubscription()) ? 'on' : 'off';
  } catch {
    return 'off';
  }
}

/** Le visiteur accepte : autorisation du téléphone puis enregistrement de l'abonnement */
export async function enableClientPush(): Promise<ClientPush> {
  const current = await clientPushState();
  if (current === 'unsupported' || current === 'ios-install' || current === 'denied') return current;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    void registerDevice(true);
    return perm === 'denied' ? 'denied' : 'off';
  }
  const sub = await pushSubscription();
  const j = sub.toJSON();
  const { error } = await supabase.rpc('save_device_push', {
    p_id: deviceId(), p_endpoint: sub.endpoint, p_p256dh: j.keys!.p256dh, p_auth: j.keys!.auth,
  });
  if (error) throw error;
  window.dispatchEvent(new Event('yn-push-change'));
  return 'on';
}

/** Signale cet appareil (au plus toutes les 6 h, ou tout de suite si force) */
export async function registerDevice(force = false) {
  try {
    const now = Date.now();
    const last = Number(localStorage.getItem(SEEN) || 0);
    if (!force && now - last < 6 * 3600_000) return;
    localStorage.setItem(SEEN, String(now));
    const push = await clientPushState();
    await supabase.rpc('register_device', {
      p_id: deviceId(), p_platform: platform(), p_installed: isInstalled(),
      p_push: push === 'ios-install' ? 'unsupported' : push, p_ua: navigator.userAgent.slice(0, 200),
    });
    // abonnement déjà accordé mais pas encore enregistré (ex. ancien visiteur)
    if (push === 'on') {
      const sub = await pushSubscription();
      const j = sub.toJSON();
      await supabase.rpc('save_device_push', { p_id: deviceId(), p_endpoint: sub.endpoint, p_p256dh: j.keys!.p256dh, p_auth: j.keys!.auth });
    }
  } catch { /* hors ligne : on réessaiera */ }
}

/** Être prévenu quand ce produit arrive (appelé après une réservation) */
export async function watchProduct(productId: string) {
  try { await supabase.rpc('watch_product', { p_device: deviceId(), p_product: productId }); } catch { /* ignoré */ }
}
