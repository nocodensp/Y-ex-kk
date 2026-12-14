// Ajouté au service worker de la PWA : affiche les notifications reçues même application fermée,
// et ouvre la bonne page quand on touche la notification.
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(d.title || 'Yéex Ñàkk', {
    body: d.body || '',
    tag: d.tag,
    renotify: Boolean(d.tag),
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-panier-96.png',
    vibrate: [200, 100, 200],
    data: { url: d.url || '/' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if ('focus' in c) { c.navigate(url); return c.focus(); }
    }
    return self.clients.openWindow(url);
  }));
});

// Queue de commandes hors ligne. Background Sync la transmet même si la PWA
// est fermée quand le navigateur prend en charge cette API.
const OUTBOX_DB = 'yeex-nakk-offline-v1';
function openOutboxDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(OUTBOX_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('config')) db.createObjectStore('config', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB indisponible'));
  });
}
function readOutbox(store, key) {
  return openOutboxDb().then((db) => new Promise((resolve, reject) => {
    const request = db.transaction(store, 'readonly').objectStore(store).get(key);
    request.onsuccess = () => { const value = request.result; db.close(); resolve(value); };
    request.onerror = () => { const error = request.error; db.close(); reject(error); };
  }));
}
function readAllOutbox() {
  return openOutboxDb().then((db) => new Promise((resolve, reject) => {
    const request = db.transaction('outbox', 'readonly').objectStore('outbox').getAll();
    request.onsuccess = () => { const value = request.result; db.close(); resolve(value); };
    request.onerror = () => { const error = request.error; db.close(); reject(error); };
  }));
}
function removeOutbox(id) {
  return openOutboxDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction('outbox', 'readwrite');
    tx.objectStore('outbox').delete(id);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { const error = tx.error; db.close(); reject(error); };
  }));
}
function storeOutbox(store, value) {
  return openOutboxDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { const error = tx.error; db.close(); reject(error); };
  }));
}
async function tellOutboxClients(message) {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  clients.forEach((client) => client.postMessage(message));
}

self.addEventListener('message', (event) => {
  const message = event.data;
  if (message && message.type === 'yeex-supabase-config' && message.url && message.anonKey) {
    event.waitUntil(storeOutbox('config', { key: 'supabase', url: message.url, anonKey: message.anonKey }));
  }
});

async function sendOutbox() {
  const config = await readOutbox('config', 'supabase');
  if (!config || !config.url || !config.anonKey) throw new Error('Configuration de synchronisation absente');
  const orders = await readAllOutbox();
  for (const order of orders) {
    const response = await fetch(`${config.url.replace(/\/$/, '')}/rest/v1/rpc/place_order`, {
      method: 'POST',
      headers: { apikey: config.anonKey, Authorization: `Bearer ${config.anonKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...order.payload, p_client_request_id: order.id }),
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403 || response.status === 408 || response.status === 429 || response.status >= 500) throw new Error(`Nouvel essai requis (${response.status})`);
      let message = 'La commande doit être corrigée avant envoi.';
      try {
        const body = await response.json();
        const reasons = {
          TELEPHONE_INVALIDE: 'Le numéro de téléphone saisi ne semble pas valide. Vérifie-le puis repasse la commande.',
          NOM_MANQUANT: 'Indique ton prénom et ton nom avant de repasser la commande.',
          QUANTITE_INVALIDE: 'La quantité sélectionnée n’est plus valable. Reprends la commande.',
          PRODUIT_INDISPONIBLE: 'Ce produit n’est plus disponible. Consulte la boutique avant de recommander.',
          VENTE_TERMINEE: 'Cette vente flash est terminée. Consulte les offres en cours.',
          STOCK_INSUFFISANT: 'Le stock a changé avant l’envoi. Vérifie la disponibilité puis repasse la commande.',
          TROP_DE_COMMANDES: 'La limite de commandes pour ce numéro est atteinte. Contacte la boutique.',
          ZONE_INVALIDE: 'Le quartier sélectionné n’est plus valide. Choisis une zone et repasse la commande.',
          ZONE_MANQUANTE: 'Indique le quartier ou la ville avant de repasser la commande.',
        };
        message = reasons[body.message] || body.message || message;
      } catch { /* réponse non JSON */ }
      await removeOutbox(order.id);
      await tellOutboxClients({ type: 'yeex-order-result', id: order.id, status: 'rejected', message });
      continue;
    }
    const result = await response.json();
    await removeOutbox(order.id);
    await tellOutboxClients({ type: 'yeex-order-result', id: order.id, status: 'sent', result });
  }
}

self.addEventListener('sync', (event) => {
  if (event.tag === 'yeex-order-outbox') event.waitUntil(sendOutbox());
});
