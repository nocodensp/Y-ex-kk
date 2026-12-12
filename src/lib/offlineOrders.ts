import { errorMessage, publicSupabaseAnonKey, publicSupabaseUrl, supabase } from './supabase';

const DB_NAME = 'yeex-nakk-offline-v1';
const DB_VERSION = 1;
export const OUTBOX_CHANGED = 'yeex:outbox-changed';
export const OUTBOX_RESULT = 'yeex:outbox-result';

export interface OrderPayload {
  p_slug: string; p_quantity: number; p_name: string; p_phone: string;
  p_zone_id: string | null; p_zone_other: string | null; p_landmark: string; p_message: string; p_source: string;
}
export interface QueuedOrder {
  id: string; payload: OrderPayload; productName: string; totalShown: number; createdAt: number; attempts: number;
}
export interface SentOrder { ref: string; total: number; duplicate?: boolean; preorder?: boolean }

function openDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('config')) db.createObjectStore('config', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB indisponible'));
  });
}

async function storeRecord<T>(store: string, record: T) {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Écriture locale impossible'));
      tx.onabort = () => reject(tx.error ?? new Error('Écriture locale annulée'));
    });
  } finally { db.close(); }
}

async function removeRecord(store: string, id: IDBValidKey) {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Suppression locale impossible'));
    });
  } finally { db.close(); }
}

async function allOrders(): Promise<QueuedOrder[]> {
  const db = await openDb();
  try {
    return await new Promise<QueuedOrder[]>((resolve, reject) => {
      const request = db.transaction('outbox', 'readonly').objectStore('outbox').getAll();
      request.onsuccess = () => resolve((request.result as QueuedOrder[]).sort((a, b) => a.createdAt - b.createdAt));
      request.onerror = () => reject(request.error ?? new Error('Lecture locale impossible'));
    });
  } finally { db.close(); }
}

function announce(name: string, detail?: unknown) {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

export async function pendingOrderCount() {
  try { return (await allOrders()).length; } catch { return 0; }
}

export async function queueOrder(payload: OrderPayload, productName: string, totalShown: number, id = crypto.randomUUID()) {
  const order: QueuedOrder = { id, payload, productName, totalShown, createdAt: Date.now(), attempts: 0 };
  await storeRecord('outbox', order);
  return order.id;
}

export function signalOutboxChanged() { announce(OUTBOX_CHANGED); }

/** Give the service worker the public Supabase endpoint/key and request Background Sync where supported. */
export async function registerOrderBackgroundSync() {
  if (!('serviceWorker' in navigator) || !publicSupabaseUrl || !publicSupabaseAnonKey) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    await storeRecord('config', { key: 'supabase', url: publicSupabaseUrl, anonKey: publicSupabaseAnonKey });
    registration.active?.postMessage({ type: 'yeex-supabase-config', url: publicSupabaseUrl, anonKey: publicSupabaseAnonKey });
    const syncRegistration = registration as ServiceWorkerRegistration & { sync?: { register: (tag: string) => Promise<void> } };
    await syncRegistration.sync?.register('yeex-order-outbox');
  } catch { /* le repli foreground s'occupe de la prochaine ouverture ou reconnexion */ }
}

export function isNetworkError(error: unknown) {
  const message = (error as { message?: string })?.message ?? String(error);
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|offline|aborterror/i.test(message);
}

export async function flushQueuedOrders() {
  if (!navigator.onLine) return;
  let orders: QueuedOrder[];
  try { orders = await allOrders(); } catch { return; }
  for (const order of orders) {
    await storeRecord('outbox', { ...order, attempts: order.attempts + 1 });
    const { data, error } = await supabase.rpc('place_order', {
      ...order.payload, p_client_request_id: order.id,
    });
    if (error) {
      const status = (error as { status?: number }).status;
      if (isNetworkError(error) || status === 401 || status === 403 || status === 408 || status === 429 || (status ?? 0) >= 500) break;
      await removeRecord('outbox', order.id);
      announce(OUTBOX_RESULT, { id: order.id, status: 'rejected', message: errorMessage(error) });
      announce(OUTBOX_CHANGED);
      continue;
    }
    await removeRecord('outbox', order.id);
    announce(OUTBOX_RESULT, { id: order.id, status: 'sent', result: data as SentOrder });
    announce(OUTBOX_CHANGED);
  }
}

export function publishWorkerOrderResult(message: { type?: string; id?: string; status?: string; result?: SentOrder; message?: string }) {
  if (message.type !== 'yeex-order-result' || !message.id) return;
  announce(OUTBOX_RESULT, { id: message.id, status: message.status, result: message.result, message: message.message });
  void pendingOrderCount().then(() => announce(OUTBOX_CHANGED));
}
