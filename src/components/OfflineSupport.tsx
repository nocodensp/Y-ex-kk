import { useEffect, useRef, useState } from 'react';
import {
  flushQueuedOrders, OUTBOX_CHANGED, pendingOrderCount, publishWorkerOrderResult, registerOrderBackgroundSync,
} from '../lib/offlineOrders';

export function OfflineSupport() {
  const [online, setOnline] = useState(() => navigator.onLine);
  const [pending, setPending] = useState(0);
  const flushing = useRef(false);

  useEffect(() => {
    let alive = true;
    const refreshCount = () => { void pendingOrderCount().then((n) => { if (alive) setPending(n); }); };
    const flush = async () => {
      if (!navigator.onLine || flushing.current) return;
      flushing.current = true;
      try { await flushQueuedOrders(); } finally { flushing.current = false; refreshCount(); }
    };
    const onOnline = () => { setOnline(true); void registerOrderBackgroundSync(); void flush(); };
    const onOffline = () => setOnline(false);
    const onOutboxChanged = () => { refreshCount(); void flush(); };
    const onWorkerMessage = (event: MessageEvent) => {
      publishWorkerOrderResult(event.data);
      if (event.data?.type === 'yeex-order-result') refreshCount();
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener(OUTBOX_CHANGED, onOutboxChanged);
    navigator.serviceWorker?.addEventListener('message', onWorkerMessage);
    refreshCount();
    void registerOrderBackgroundSync();
    void flush();
    return () => {
      alive = false;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener(OUTBOX_CHANGED, onOutboxChanged);
      navigator.serviceWorker?.removeEventListener('message', onWorkerMessage);
    };
  }, []);

  if (online && pending === 0) return null;
  return (
    <aside className={`offline-status ${online ? 'is-syncing' : 'is-offline'}`} role="status" aria-live="polite">
      {!online
        ? 'Mode hors connexion : le catalogue déjà consulté peut rester disponible. Les commandes seront mises en attente ; les espaces équipe nécessitent une connexion.'
        : `Envoi automatique de ${pending} commande${pending > 1 ? 's' : ''} en attente…`}
    </aside>
  );
}
