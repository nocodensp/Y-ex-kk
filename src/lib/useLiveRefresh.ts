import { useEffect, useRef } from 'react';
import { supabase } from './supabase';

interface Options {
  /** tables suivies en temps réel : un changement recharge l'écran en ~1 seconde */
  tables?: string[];
  /** filet de sécurité : relecture régulière, uniquement quand l'écran est visible */
  every?: number;
  enabled?: boolean;
}

/**
 * Garde un écran à jour sans surcharger la base :
 * • temps réel sur les tables indiquées (plusieurs changements rapprochés = une seule relecture) ;
 * • relecture au retour sur l'onglet / l'application, et au retour du réseau ;
 * • relecture régulière (par défaut 60 s) seulement quand l'écran est affiché.
 */
export function useLiveRefresh(load: () => unknown, { tables = [], every = 60_000, enabled = true }: Options = {}) {
  const ref = useRef(load);
  ref.current = load;
  const key = tables.join(',');
  useEffect(() => {
    if (!enabled) return;
    let last = Date.now();
    let timer: number | undefined;
    const run = () => { last = Date.now(); void ref.current(); };
    const soon = () => { window.clearTimeout(timer); timer = window.setTimeout(run, 500); };
    const visible = () => document.visibilityState === 'visible';
    const ch = tables.length ? supabase.channel(`live-${key}-${Math.random().toString(36).slice(2)}`) : null;
    if (ch) {
      for (const table of tables) ch.on('postgres_changes', { event: '*', schema: 'public', table }, soon);
      ch.subscribe();
    }
    const tick = window.setInterval(() => { if (visible() && Date.now() - last >= every - 1000) run(); }, every);
    const back = () => { if (visible() && Date.now() - last > 5000) run(); };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    window.addEventListener('online', run);
    return () => {
      if (ch) void supabase.removeChannel(ch);
      window.clearInterval(tick); window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
      window.removeEventListener('online', run);
    };
  }, [key, every, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
}
