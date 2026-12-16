// Yéex Ñàkk — messages au client et suivi Meta, côté serveur.
//
// 1) WhatsApp : dès qu'une commande est enregistrée, le client reçoit le modèle de message
//    « commande_recue » (API WhatsApp Cloud de Meta).
// 2) API Conversions : la même commande est envoyée à Meta comme « Purchase » (dédoublonnée avec
//    le pixel du site grâce au même identifiant d'événement), puis « CommandeConfirmee » quand
//    l'équipe confirme la commande au téléphone.
//
// Tout est désactivé tant que les secrets ne sont pas renseignés dans Supabase
// (Edge Functions → Secrets) : rien ne casse si un réglage manque.
//   WHATSAPP_TOKEN            clé d'accès permanente (utilisateur système Meta Business)
//   WHATSAPP_PHONE_NUMBER_ID  identifiant du numéro WhatsApp dans l'API Cloud
//   WHATSAPP_TEMPLATE         facultatif, « commande_recue » par défaut
//   META_CAPI_TOKEN           clé d'accès de l'API Conversions (Gestionnaire d'événements)
//   META_TEST_EVENT_CODE      facultatif, pour voir les événements dans « Événements de test »

const GRAPH = 'https://graph.facebook.com/v21.0';
const PIXEL_ID = Deno.env.get('META_PIXEL_ID') ?? '1730083612007453';
const SITE = 'https://yeexnakk.com';

export interface OrderRow {
  id: string; ref: string; status: string; is_preorder?: boolean;
  product_name: string; quantity: number; total: number;
  customer_name: string; customer_phone: string; source: string; created_at: string;
  product_slug?: string | null;
}

const fcfa = (n: number) => `${new Intl.NumberFormat('fr-FR').format(n).replace(/\s/g, ' ')} F CFA`;
/** 77xxxxxxx → 22177xxxxxxx (format international attendu par Meta) */
const intl = (phone: string) => { const d = phone.replace(/\D/g, ''); return d.length === 9 ? `221${d}` : d; };
const firstName = (name: string) => name.trim().split(/\s+/)[0]?.slice(0, 40) || 'cher client';

async function sha256(v: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Message WhatsApp « commande reçue » au client. Renvoie un court compte rendu pour les journaux. */
export async function sendOrderWhatsApp(o: OrderRow): Promise<string> {
  const token = Deno.env.get('WHATSAPP_TOKEN');
  const phoneId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID');
  if (!token || !phoneId) return 'whatsapp: non configuré';
  const template = Deno.env.get('WHATSAPP_TEMPLATE') || 'commande_recue';
  const params = [firstName(o.customer_name), o.ref, `${o.product_name} × ${o.quantity}`, fcfa(o.total)];
  const res = await fetch(`${GRAPH}/${phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: intl(o.customer_phone),
      type: 'template',
      template: {
        name: template,
        language: { code: 'fr' },
        components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }],
      },
    }),
  });
  if (!res.ok) return `whatsapp: erreur ${res.status} ${(await res.text()).slice(0, 300)}`;
  return 'whatsapp: envoyé';
}

/** Événement serveur vers le pixel (API Conversions). */
export async function sendConversion(o: OrderRow, eventName: 'Purchase' | 'Lead' | 'CommandeConfirmee'): Promise<string> {
  const token = Deno.env.get('META_CAPI_TOKEN');
  if (!token) return 'capi: non configuré';
  // même identifiant que le pixel du site pour l'achat : Meta ne le compte qu'une fois
  const eventId = eventName === 'CommandeConfirmee' ? `confirm-${o.ref}` : `order-${o.ref}`;
  const body: Record<string, unknown> = {
    data: [{
      event_name: eventName,
      event_time: Math.floor((eventName === 'CommandeConfirmee' ? Date.now() : Date.parse(o.created_at)) / 1000),
      event_id: eventId,
      action_source: 'website',
      event_source_url: o.product_slug ? `${SITE}/p/${o.product_slug}` : SITE,
      // seul le téléphone, haché (SHA-256) comme Meta l'exige : jamais en clair
      user_data: { ph: [await sha256(intl(o.customer_phone))], country: [await sha256('sn')] },
      custom_data: {
        currency: 'XOF', value: o.total, order_id: o.ref,
        content_name: o.product_name, content_type: 'product', num_items: o.quantity,
        ...(o.product_slug ? { content_ids: [o.product_slug] } : {}),
      },
    }],
  };
  const test = Deno.env.get('META_TEST_EVENT_CODE');
  if (test) body.test_event_code = test;
  const res = await fetch(`${GRAPH}/${PIXEL_ID}/events?access_token=${encodeURIComponent(token)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!res.ok) return `capi ${eventName}: erreur ${res.status} ${(await res.text()).slice(0, 300)}`;
  return `capi ${eventName}: envoyé`;
}

/** Rappel de crédit au client, modèle WhatsApp « rappel_credit » (catégorie Utilité, à faire valider par Meta).
 *  Paramètres dans l'ordre : prénom, boutique, reste à payer, produits, date prévue. */
export async function sendCreditReminder(c: { client_name: string; phone: string; items: string; rest: number; due_on: string }, shop: string): Promise<string> {
  const token = Deno.env.get('WHATSAPP_TOKEN');
  const phoneId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID');
  if (!token || !phoneId) return 'whatsapp: non configuré';
  const template = Deno.env.get('WHATSAPP_CREDIT_TEMPLATE') || 'rappel_credit';
  const date = new Date(`${c.due_on}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
  const params = [firstName(c.client_name), shop.slice(0, 60), fcfa(c.rest), c.items.slice(0, 120), date];
  const res = await fetch(`${GRAPH}/${phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', to: intl(c.phone), type: 'template',
      template: { name: template, language: { code: 'fr' }, components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }] },
    }),
  });
  if (!res.ok) return `whatsapp: erreur ${res.status} ${(await res.text()).slice(0, 300)}`;
  return 'whatsapp: envoyé';
}
