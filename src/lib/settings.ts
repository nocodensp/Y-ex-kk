import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export interface Settings { shop_name: string; whatsapp: string | null; call_hours: string; delivery_promise: string }

const FALLBACK: Settings = {
  shop_name: 'Yéex Ñàkk',
  whatsapp: (import.meta.env.VITE_SHOP_WHATSAPP as string | undefined) || null,
  call_hours: 'Lun–Sam, 9 h–21 h',
  delivery_promise: 'Livraison en 24 h à Dakar',
};

let cache: Settings | null = null;
let pending: Promise<Settings> | null = null;
const listeners = new Set<(s: Settings) => void>();

export function loadSettings(force = false): Promise<Settings> {
  if (cache && !force) return Promise.resolve(cache);
  if (pending && !force) return pending;
  const p: Promise<Settings> = (async () => {
    const { data } = await supabase.from('settings').select('*').eq('id', 1).maybeSingle();
    const next: Settings = { ...FALLBACK, ...(data ?? {}), whatsapp: (data?.whatsapp as string | null) || FALLBACK.whatsapp };
    cache = next;
    listeners.forEach((l) => l(next));
    return next;
  })();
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
