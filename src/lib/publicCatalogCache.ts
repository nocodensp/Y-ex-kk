import type { Product, Zone } from './supabase';

const DB_NAME = 'yeex-nakk-public-catalog-v1';
function openDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('products')) request.result.createObjectStore('products', { keyPath: 'slug' });
      if (!request.result.objectStoreNames.contains('zones')) request.result.createObjectStore('zones', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Cache catalogue indisponible'));
  });
}

async function writeMany<T>(store: string, values: T[]) {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      for (const value of values) tx.objectStore(store).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Écriture cache impossible'));
    });
  } finally { db.close(); }
}

async function readOne<T>(store: string, key: IDBValidKey): Promise<T | null> {
  const db = await openDb();
  try {
    return await new Promise<T | null>((resolve, reject) => {
      const request = db.transaction(store, 'readonly').objectStore(store).get(key);
      request.onsuccess = () => resolve((request.result as T | undefined) ?? null);
      request.onerror = () => reject(request.error ?? new Error('Lecture cache impossible'));
    });
  } finally { db.close(); }
}

async function readAll<T>(store: string): Promise<T[]> {
  const db = await openDb();
  try {
    return await new Promise<T[]>((resolve, reject) => {
      const request = db.transaction(store, 'readonly').objectStore(store).getAll();
      request.onsuccess = () => resolve(request.result as T[]);
      request.onerror = () => reject(request.error ?? new Error('Lecture cache impossible'));
    });
  } finally { db.close(); }
}

export const cacheProducts = (products: Product[]) => writeMany('products', products);
export const cacheZones = (zones: Zone[]) => writeMany('zones', zones);
export const readCachedProducts = () => readAll<Product>('products');
export const readCachedProduct = (slug: string) => readOne<Product>('products', slug);
export const readCachedZones = () => readAll<Zone>('zones');

async function replaceAll<T>(store: string, values: T[]) {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      const os = tx.objectStore(store);
      os.clear();
      for (const value of values) os.put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Écriture cache impossible'));
    });
  } finally { db.close(); }
}

/** Catalogue complet : remplace l'ancien (les produits retirés disparaissent aussi du téléphone) */
export const replaceCachedProducts = (products: Product[]) => replaceAll('products', products);
export const replaceCachedZones = (zones: Zone[]) => replaceAll('zones', zones);

// Fraîcheur : tant qu'une donnée a été chargée il y a moins de X secondes, on ne redemande
// rien à la base : la page s'affiche instantanément depuis le téléphone.
const FRESH = 'yn-fresh-';
export function isFresh(key: string, maxAgeMs: number) {
  try { return Date.now() - Number(localStorage.getItem(FRESH + key) || 0) < maxAgeMs; } catch { return false; }
}
export function markFresh(key: string) {
  try { localStorage.setItem(FRESH + key, String(Date.now())); } catch { /* stockage plein */ }
}

/** Petit cache clé → valeur dans le stockage local (annonces, réglages) */
export function readLocal<T>(key: string): T | null {
  try { const v = localStorage.getItem('yn-cache-' + key); return v ? (JSON.parse(v) as T) : null; } catch { return null; }
}
export function writeLocal<T>(key: string, value: T) {
  try { localStorage.setItem('yn-cache-' + key, JSON.stringify(value)); markFresh(key); } catch { /* stockage plein */ }
}

/** Durées pendant lesquelles on ne redemande pas la base */
export const TTL = { products: 60_000, banners: 5 * 60_000, zones: 60 * 60_000, settings: 10 * 60_000 };
