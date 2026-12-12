import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase, type Order } from './supabase';
import { notify } from './notify';

interface Options {
  /** filtre appliqué à la requête (ex. statuts) */
  build: (q: ReturnType<typeof base>) => ReturnType<typeof base>;
  /** l'utilisateur doit-il être alerté pour cette commande nouvellement visible ? */
  alertWhen?: (o: Order, previous: Order | undefined) => string | null;
  deps?: unknown[];
}

const base = () => supabase.from('orders').select('*');

/** Liste de commandes tenue à jour en temps réel, avec alerte sonore et notification. */
export function useOrders({ build, alertWhen, deps = [] }: Options) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const known = useRef(new Map<string, Order>());
  const first = useRef(true);

  const load = useCallback(async () => {
    const { data, error } = await build(base());
    if (error) { setError(error.message); setLoading(false); return; }
    const list = (data ?? []) as Order[];
    if (!first.current && alertWhen) {
      for (const o of list) {
        const msg = alertWhen(o, known.current.get(o.id));
        if (msg) notify('Yéex Ñàkk', msg, o.id);
      }
    }
    known.current = new Map(list.map((o) => [o.id, o]));
    first.current = false;
    setOrders(list);
    setError(null);
    setLoading(false);
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    load();
    const ch = supabase.channel(`orders-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => load())
      .subscribe();
    // filet de sécurité si le temps réel est coupé (réseau mobile)
    const t = setInterval(load, 60000);
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { supabase.removeChannel(ch); clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, [load]);

  return { orders, loading, error, reload: load };
}
