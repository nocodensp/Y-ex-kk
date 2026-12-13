import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { isFresh, readLocal, TTL, writeLocal } from './publicCatalogCache';

export interface Settings {
  shop_name: string; whatsapp: string | null; call_hours: string; delivery_promise: string;
  /** numéro à appeler affiché dans le pied de page (sinon le numéro WhatsApp) */
  call_phone: string | null; address: string; facebook_url: string | null; tiktok_url: string | null;
}

const FALLBACK: Settings = {
  shop_name: 'Yéex Ñàkk',
  whatsapp: (import.meta.env.VITE_SHOP_WHATSAPP as string | undefined) || null,
  call_hours: 'Lun–Sam, 9 h–21 h',
  delivery_promise: 'Livraison en 24 h à Dakar',
  call_phone: null, address: 'Dakar, Sénégal', facebook_url: null, tiktok_url: null,
};

const saved = readLocal<Settings>('settings');
let cache: Settings | null = saved ? { ...FALLBACK, ...saved } : null;
let pending: Promise<Settings> | null = null;
const listeners = new Set<(s: Settings) => void>();

export function loadSettings(force = false): Promise<Settings> {
  // réglages gardés 10 min sur le téléphone : pas d'appel à la base à chaque page
  if (cache && !force && isFresh('settings', TTL.settings)) return Promise.resolve(cache);
  if (!force && cache && !navigator.onLine) return Promise.resolve(cache);
  if (pending && !force) return pending;
  const p: Promise<Settings> = (async () => {
    const { data } = await supabase.from('settings').select('*').eq('id', 1).maybeSingle();
    if (!data) return cache ?? FALLBACK;
    const next: Settings = { ...FALLBACK, ...data, whatsapp: (data.whatsapp as string | null) || FALLBACK.whatsapp };
    cache = next;
    writeLocal('settings', next);
    listeners.forEach((l) => l(next));
    return next;
  })().finally(() => { pending = null; });
  pending = p;
  return p;
}

/** Réglages de la boutique (numéro WhatsApp, horaires…), partagés et mis en cache */
export function useSettings(): Settings {
  const [s, setS] = useState<Settings>(cache ?? FALLBACK);
  useEffect(() => {
    listeners.add(setS);
    loadSettings().then(setS);
    return () => { listeners.delete(setS); };
  }, []);
  return s;
}
