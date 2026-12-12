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
