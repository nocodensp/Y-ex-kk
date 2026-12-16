// Yéex Ñàkk — fonction « notify » (Supabase Edge Function, Deno)
// • GET  → renvoie la clé publique VAPID dont les téléphones ont besoin pour s'abonner
// • POST { order_id } → appelée par la base à chaque changement de commande ; envoie une
//   notification aux bonnes personnes (téléconseillers, livreur, administrateur).
// Les clés VAPID sont créées automatiquement au premier appel et gardées dans la table
// app_secrets, inaccessible depuis l'application : aucune clé n'est saisie à la main.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import * as webpush from 'jsr:@negrel/webpush@0.5.0';
import { sendConversion, sendCreditReminder, sendOrderWhatsApp, type OrderRow } from './metaClient.ts';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const CONTACT = 'https://yeexnakk.com';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info',
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

let keysPromise: Promise<CryptoKeyPair> | null = null;
function vapidKeys(): Promise<CryptoKeyPair> {
  keysPromise ??= (async () => {
    const { data } = await sb.from('app_secrets').select('value').eq('name', 'vapid').maybeSingle();
    if (data?.value) return await webpush.importVapidKeys(data.value, { extractable: false });
    const keys = await webpush.generateVapidKeys({ extractable: true });
    const exported = await webpush.exportVapidKeys(keys);
    const { error } = await sb.from('app_secrets').insert({ name: 'vapid', value: exported });
    if (error) {
      // une autre exécution a créé les clés en même temps : on reprend celles enregistrées
      const again = await sb.from('app_secrets').select('value').eq('name', 'vapid').single();
      return await webpush.importVapidKeys(again.data!.value, { extractable: false });
    }
    return keys;
  })();
  return keysPromise;
}

const fcfa = (n: number) => `${new Intl.NumberFormat('fr-FR').format(n).replace(/\s/g, ' ')} F CFA`;

interface Profile { id: string; is_owner: boolean; permissions: string[]; active: boolean }

async function recipients(filter: (p: Profile) => boolean): Promise<string[]> {
  const { data } = await sb.from('profiles').select('id,is_owner,permissions,active,approved_at').eq('active', true).not('approved_at', 'is', null);
  return ((data ?? []) as Profile[]).filter(filter).map((p) => p.id);
}
const hasPerm = (p: Profile, perm: string) => p.is_owner || p.permissions.includes(perm);

async function send(userIds: string[], payload: Record<string, unknown>) {
  if (userIds.length === 0) return 0;
  // gardé dans le centre de notifications (icône cloche), même si le téléphone ne la reçoit pas
  const { error: logErr } = await sb.from('staff_notifications').insert([...new Set(userIds)].map((user_id) => ({
    user_id, title: String(payload.title ?? 'Yéex Ñàkk'), body: String(payload.body ?? ''), url: String(payload.url ?? '/'),
  })));
  if (logErr) console.error('historique', logErr.message);
  const { data: subs } = await sb.from('push_subscriptions').select('*').in('user_id', userIds);
  if (!subs?.length) return 0;
  const appServer = await webpush.ApplicationServer.new({ contactInformation: CONTACT, vapidKeys: await vapidKeys() });
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      const subscriber = appServer.subscribe({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } });
      await subscriber.pushTextMessage(JSON.stringify(payload), { urgency: webpush.Urgency.High, ttl: 3600 });
      sent++;
    } catch (e) {
      // abonnement expiré (téléphone changé, application désinstallée) : on le retire
      if (e instanceof webpush.PushMessageError && e.isGone()) {
        await sb.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
      } else {
        console.error('push', s.endpoint.slice(0, 60), String(e));
      }
    }
  }));
  return sent;
}

interface Device { id: string; push_endpoint: string; push_p256dh: string; push_auth: string; day: string | null; day_count: number }

/** Notifications clients : envoie tout ce qui attend dans la file customer_notifications */
async function sendCustomerQueue() {
  const now = new Date().toISOString();
  const { data: due } = await sb.from('customer_notifications').update({ status: 'envoi' })
    .eq('status', 'en_attente').lte('scheduled_for', now).select('*');
  if (!due?.length) return 0;
  const { data: st } = await sb.from('settings').select('customer_notif').eq('id', 1).maybeSingle();
  const maxPerDay = Math.max(1, Number((st?.customer_notif as { max_per_day?: number } | null)?.max_per_day) || 3);
  const today = now.slice(0, 10);
  const appServer = await webpush.ApplicationServer.new({ contactInformation: CONTACT, vapidKeys: await vapidKeys() });
  let total = 0;
  for (const n of due) {
    let q = sb.from('devices').select('id,push_endpoint,push_p256dh,push_auth,day,day_count').not('push_endpoint', 'is', null);
    if (n.kind === 'test' || (n.kind === 'manuel' && n.target_device)) q = q.eq('id', n.target_device);
    else q = q.eq('push_status', 'on');
    let devices = ((await q).data ?? []) as Device[];
    if (n.kind === 'arrivee') {
      // seulement les appareils qui ont réservé ce produit
      const { data: w } = await sb.from('device_watches').select('device_id').eq('product_id', n.product_id);
      const ids = new Set((w ?? []).map((x) => x.device_id));
      devices = devices.filter((d) => ids.has(d.id));
    } else if (n.kind !== 'test') {
      // pas plus de N notifications par jour et par appareil
      devices = devices.filter((d) => d.day !== today || d.day_count < maxPerDay);
    }
    const ok: string[] = [];
    const payload = JSON.stringify({ title: n.title, body: n.body, url: n.url, tag: `client-${n.kind}-${n.product_id ?? n.id}` });
    for (let i = 0; i < devices.length; i += 50) {
      await Promise.all(devices.slice(i, i + 50).map(async (d) => {
        try {
          const sub = appServer.subscribe({ endpoint: d.push_endpoint, keys: { p256dh: d.push_p256dh, auth: d.push_auth } });
          await sub.pushTextMessage(payload, { urgency: webpush.Urgency.Normal, ttl: 86400 });
          ok.push(d.id);
        } catch (e) {
          if (e instanceof webpush.PushMessageError && e.isGone()) {
            await sb.from('devices').update({ push_endpoint: null, push_status: 'off' }).eq('id', d.id);
          } else console.error('push client', d.id, String(e));
        }
      }));
    }
    if (ok.length && n.kind !== 'test' && n.kind !== 'arrivee') await sb.rpc('devices_bump', { p_ids: ok });
    await sb.from('customer_notifications').update({
      status: devices.length && !ok.length ? 'echec' : 'envoye', sent_at: new Date().toISOString(), targeted: devices.length, delivered: ok.length,
    }).eq('id', n.id);
    total += ok.length;
  }
  return total;
}

/** Message WhatsApp au client et événements Meta. Ne bloque jamais les notifications de l'équipe. */
async function clientAndMeta(o: OrderRow & { product_id: string }) {
  const tasks: Promise<string>[] = [];
  const { data: p } = await sb.from('products').select('slug').eq('id', o.product_id).maybeSingle();
  const order = { ...o, product_slug: p?.slug ?? null };
  if (o.status === 'nouvelle' && !o.is_preorder) {
    tasks.push(sendOrderWhatsApp(order), sendConversion(order, 'Purchase'));
  } else if (o.status === 'precommande') {
    tasks.push(sendConversion(order, 'Lead'));
  } else if (o.status === 'confirmee') {
    // une seule fois, même si le livreur change ensuite
    const { error: dup } = await sb.from('push_log').insert({ key: `capi-confirm:${o.id}` });
    if (!dup) tasks.push(sendConversion(order, 'CommandeConfirmee'));
  }
  for (const r of await Promise.allSettled(tasks)) console.log(o.ref, r.status === 'fulfilled' ? r.value : String(r.reason));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  try {
    if (req.method === 'GET') {
      const keys = await vapidKeys();
      return json({ publicKey: await webpush.exportApplicationServerKey(keys) });
    }
    // Secret partagé avec la base : variable d'environnement si définie, sinon celui que la base
    // a généré elle-même dans app_secrets (aucune clé à recopier à la main).
    let expected = Deno.env.get('NOTIFY_WEBHOOK_SECRET') ?? '';
    if (!expected) {
      const { data: cfg } = await sb.from('app_secrets').select('value').eq('name', 'notify_config').maybeSingle();
      expected = (cfg?.value as { secret?: string } | undefined)?.secret ?? '';
    }
    if (!expected || req.headers.get('x-notify-secret') !== expected) {
      return json({ error: 'unauthorized' }, 401);
    }
    const body = await req.json();
    const { order_id, member_id } = body;
    if (body.event === 'customer_queue') return json({ ok: true, sent: await sendCustomerQueue() });
    const METHOD: Record<string, string> = { especes: 'en main propre', wave: 'par Wave', orange_money: 'par Orange Money', autre: '' };
    if (body.event === 'cash_declared' && body.driver_id) {
      // le livreur dit avoir envoyé l'argent : la boutique doit vérifier puis confirmer
      const { data: d } = await sb.from('profiles').select('full_name').eq('id', body.driver_id).maybeSingle();
      const ids = await recipients((p) => hasPerm(p, 'commandes'));
      const sent = await send(ids, {
        title: 'Argent envoyé par un livreur : à confirmer',
        body: `${d?.full_name ?? 'Un livreur'} dit avoir remis ${fcfa(Number(body.total) || 0)} ${METHOD[body.method] ?? ''} (${body.count} livraison${body.count > 1 ? 's' : ''})`,
        url: '/admin/paiements', tag: `cash-${body.driver_id}`,
      });
      return json({ ok: true, sent });
    }
    if (body.event === 'cash_received' && order_id) {
      const { data: o } = await sb.from('orders').select('id, ref, driver_id, total, cash_remitted_amount').eq('id', order_id).maybeSingle();
      if (!o?.driver_id) return json({ ok: true, skipped: 'introuvable' });
      const sent = await send([o.driver_id], {
        title: 'Argent bien reçu par la boutique',
        body: `${o.ref} — ${fcfa(o.cash_remitted_amount ?? o.total)} confirmés${o.cash_remitted_amount !== null && o.cash_remitted_amount !== o.total ? ` (attendu ${fcfa(o.total)})` : ''}`,
        url: '/livraison', tag: `recu-${o.id}`,
      });
      return json({ ok: true, sent });
    }
    if (body.event === 'credits_due') {
      // chaque matin : crédits clients à encaisser
      const parts = [
        body.late ? `${body.late} en retard (${fcfa(Number(body.late_amount) || 0)})` : '',
        body.today ? `${body.today} à payer aujourd'hui` : '',
        body.soon ? `${body.soon} bientôt` : '',
      ].filter(Boolean);
      const ids = await recipients((p) => hasPerm(p, 'credits'));
      const sent = await send(ids, {
        title: 'Crédits clients à encaisser', body: `${parts.join(' · ')} — envoie les rappels en un geste.`,
        url: '/admin/credits', tag: 'credits-du-jour',
      });
      return json({ ok: true, sent });
    }
    if (body.event === 'credits_auto') {
      // rappels automatiques par WhatsApp (seulement quand l'API WhatsApp est branchée)
      const [{ data: s }, { data: shop }] = await Promise.all([
        sb.from('credit_settings').select('remind_days_before, repeat_every_days').eq('id', 1).single(),
        sb.from('settings').select('shop_name').eq('id', 1).maybeSingle(),
      ]);
      const today = new Date().toISOString().slice(0, 10);
      const limit = new Date(Date.now() + (s?.remind_days_before ?? 1) * 86400000).toISOString().slice(0, 10);
      const { data: list } = await sb.from('credits').select('id, client_name, phone, items, amount, paid_amount, due_on, last_reminded_at, reminders_count')
        .eq('status', 'en_cours').eq('auto_remind', true).lte('due_on', limit);
      const repeatMs = (s?.repeat_every_days ?? 2) * 86400000 - 3600000;
      const results: string[] = [];
      for (const c of list ?? []) {
        if (c.last_reminded_at && Date.now() - new Date(c.last_reminded_at).getTime() < repeatMs) continue;
        const { error: dupC } = await sb.from('push_log').insert({ key: `credit:${c.id}:${today}` });
        if (dupC) continue;
        const r = await sendCreditReminder({ ...c, rest: c.amount - c.paid_amount }, shop?.shop_name ?? 'la boutique');
        results.push(r);
        if (r === 'whatsapp: envoyé') {
          await sb.from('credits').update({ reminders_count: (c.reminders_count ?? 0) + 1, last_reminded_at: new Date().toISOString() }).eq('id', c.id);
        }
      }
      console.log('rappels crédits', results);
      return json({ ok: true, results });
    }
    if (member_id) {
      // quelqu'un vient de créer son compte avec un lien d'invitation : il attend une validation
      const { data: m } = await sb.from('profiles').select('id, full_name, invited_as, approved_at, active').eq('id', member_id).maybeSingle();
      if (!m || m.approved_at || !m.active) return json({ ok: true, skipped: 'rien à valider' });
      const { error: dupM } = await sb.from('push_log').insert({ key: `membre:${m.id}:${Date.now() - (Date.now() % 600000)}` });
      if (dupM) return json({ ok: true, skipped: 'déjà envoyé' });
      const ids = await recipients((p) => hasPerm(p, 'equipe'));
      const sent = await send(ids, {
        title: 'Nouvelle demande d’accès à valider',
        body: `${m.full_name}${m.invited_as && m.invited_as !== m.full_name ? ` (invité comme « ${m.invited_as} »)` : ''} attend ta validation`,
        url: '/admin/equipe', tag: `m-${m.id}`,
      });
      return json({ ok: true, sent });
    }
    if (!order_id) return json({ error: 'order_id manquant' }, 400);
    const { data: o } = await sb.from('orders').select('*').eq('id', order_id).maybeSingle();
    if (!o) return json({ ok: true, skipped: 'introuvable' });

    // une seule notification par étape de chaque commande, même si la fonction est rappelée
    const key = `${o.id}:${o.status}:${o.driver_id ?? '-'}`;
    const { error: dup } = await sb.from('push_log').insert({ key });
    if (dup) return json({ ok: true, skipped: 'déjà envoyé' });

    // client : WhatsApp « commande reçue » ; Meta : achat puis confirmation (API Conversions)
    await clientAndMeta(o as OrderRow & { product_id: string });

    const what = `${o.product_name} × ${o.quantity}${o.free_items ? ` (+${o.free_items} offert${o.free_items > 1 ? 's' : ''})` : ''}`;
    let ids: string[] = [];
    let payload: Record<string, unknown> = {};
    if (o.status === 'precommande') {
      ids = await recipients((p) => hasPerm(p, 'commandes'));
      payload = { title: 'Nouvelle réservation', body: `${o.customer_name} — ${what} — produit bientôt disponible`, url: '/admin/commandes', tag: `r-${o.id}` };
    } else if (o.status === 'nouvelle' && o.is_preorder) {
      ids = await recipients((p) => hasPerm(p, 'appels'));
      payload = { title: 'Produit arrivé : réservation à appeler', body: `${o.customer_name} — ${what} — ${fcfa(o.total)}`, url: '/appels', tag: `c-${o.id}` };
    } else if (o.status === 'nouvelle') {
      ids = await recipients((p) => hasPerm(p, 'appels') || hasPerm(p, 'commandes'));
      payload = { title: 'Nouvelle commande à appeler', body: `${o.customer_name} — ${what} — ${fcfa(o.total)}`, url: '/appels', tag: `c-${o.id}` };
    } else if (o.status === 'confirmee' && o.driver_id) {
      ids = [o.driver_id];
      payload = { title: 'Nouvelle livraison', body: `${o.customer_name} · ${o.zone_label} — ${what} — encaisser ${fcfa(o.total)}`, url: '/livraison', tag: `l-${o.id}` };
    } else if (o.status === 'confirmee' && !o.driver_id) {
      ids = await recipients((p) => hasPerm(p, 'commandes'));
      payload = { title: 'Commande confirmée sans livreur', body: `${o.ref} · ${o.zone_label} — attribue un livreur`, url: '/admin/commandes', tag: `a-${o.id}` };
    } else if (o.status === 'echec') {
      ids = await recipients((p) => hasPerm(p, 'appels'));
      payload = { title: 'Échec de livraison à rappeler', body: `${o.customer_name} — ${o.failure_reason ?? ''}`, url: '/appels', tag: `e-${o.id}` };
    } else if (o.status === 'livree') {
      // l'administration (droit Commandes ou blocs argent/activité) + le téléconseiller qui a confirmé
      ids = await recipients((p) => hasPerm(p, 'commandes') || hasPerm(p, 'tb_argent') || hasPerm(p, 'tb_activite') || p.id === o.agent_id);
      payload = { title: 'Livrée et payée', body: `${o.ref} · ${o.customer_name} — ${fcfa(o.total)} encaissés, argent à récupérer`, url: '/admin', tag: `p-${o.id}` };
    }
    const sent = await send(ids, payload);
    return json({ ok: true, sent });
  } catch (e) {
    console.error(e);
    return json({ error: String(e) }, 500);
  }
});
