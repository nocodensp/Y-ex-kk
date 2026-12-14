// Yéex Ñàkk — fonction « croissance » (Supabase Edge Function, Deno)
// Appelée uniquement par la base (en-tête secret) :
//  • action "rss"     : recherches Google du moment pour un pays (flux officiel gratuit de Google Trends) ;
//  • action "rss_all" : la même chose chaque matin pour les pays déjà consultés ;
//  • action "ia"      : analyse IA (Claude + recherche web) d'une demande enregistrée dans ia_analyses.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import Anthropic from 'npm:@anthropic-ai/sdk';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

async function secret(name: string) {
  const { data } = await sb.from('app_secrets').select('value').eq('name', name).maybeSingle();
  return data?.value as Record<string, string> | undefined;
}

// ---------------------------------------------------------------- Google Trends : recherches du moment
const tag = (xml: string, name: string) => {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&#39;|&apos;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim() : '';
};
async function rss(geo: string) {
  const r = await fetch(`https://trends.google.com/trending/rss?geo=${geo}`, { headers: { 'User-Agent': 'Mozilla/5.0 (YeexNakk tendances)' } });
  if (!r.ok) throw new Error(`Google Trends a répondu ${r.status}`);
  const xml = await r.text();
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 25).map(([, it]) => {
    const news = [...it.matchAll(/<ht:news_item>([\s\S]*?)<\/ht:news_item>/g)].slice(0, 2).map(([, n]) => ({
      title: tag(n, 'ht:news_item_title'), url: tag(n, 'ht:news_item_url'), source: tag(n, 'ht:news_item_source'),
    }));
    return { title: tag(it, 'title'), traffic: tag(it, 'ht:approx_traffic'), date: tag(it, 'pubDate'), picture: tag(it, 'ht:picture'), news };
  });
  const tri = await trier(geo, items);
  await sb.from('trend_feeds').upsert({ geo, items: tri.items, filtre: tri.filtre, total: items.length, fetched_at: new Date().toISOString() });
  return tri.items.length;
}

// ---------------------------------------------------------------- tri par Claude : ne garder que ce qui peut se vendre
type Item = { title: string; traffic: string; date: string; picture: string; news: { title: string; url: string; source: string }[] };
const TRI_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['produits'],
  properties: {
    produits: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['index', 'produit', 'pourquoi'],
        properties: { index: { type: 'integer' }, produit: { type: 'string' }, pourquoi: { type: 'string' } },
      },
    },
  },
};
async function trier(geo: string, items: Item[]): Promise<{ items: (Item & { produit?: string; pourquoi?: string })[]; filtre: string }> {
  const key = (await secret('ia_anthropic'))?.key;
  if (!key || !items.length) return { items, filtre: 'aucun' };
  const pays = COUNTRY[geo] ?? geo;
  const liste = items.map((it, i) => `${i}. ${it.title}${it.news[0] ? ` — ${it.news[0].title}` : ''}`).join('\n');
  try {
    const client = new Anthropic({ apiKey: key });
    const r = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: TRI_SCHEMA } },
      messages: [{ role: 'user', content: `Voici les recherches Google qui montent aujourd'hui au ${pays}, avec un titre d'actualité :\n${liste}\n\nUne boutique en ligne de ventes flash (paiement à la livraison) veut savoir lesquelles peuvent devenir une vente. Garde uniquement les recherches qui sont un produit physique qu'elle peut acheter et revendre (téléphone, vêtement, appareil, cosmétique, accessoire…), ou qui créent directement une envie d'acheter un tel produit (match → maillots, fête → tenues, chaleur → ventilateurs). Écarte tout le reste : personnes, politique, faits divers, résultats sportifs sans produit à vendre, sites, applications, services, jeux d'argent, médicaments, armes, symboles ou mots isolés sans produit derrière.\nPour chaque recherche gardée : index = son numéro, produit = ce qu'il faut vendre en 2 à 6 mots, pourquoi = une phrase courte. Si rien ne convient, renvoie une liste vide.` }],
    } as Anthropic.Beta.MessageCreateParamsNonStreaming);
    if (r.stop_reason === 'refusal' || r.stop_reason === 'max_tokens') return { items, filtre: 'erreur' };
    const text = r.content.filter((b) => b.type === 'text').map((b) => (b as Anthropic.Beta.BetaTextBlock).text).join('');
    const out = JSON.parse(text) as { produits: { index: number; produit: string; pourquoi: string }[] };
    const gardes = out.produits
      .filter((p) => Number.isInteger(p.index) && items[p.index])
      .filter((p, i, a) => a.findIndex((q) => q.index === p.index) === i)
      .map((p) => ({ ...items[p.index], produit: p.produit.slice(0, 80), pourquoi: p.pourquoi.slice(0, 200) }));
    return { items: gardes, filtre: 'claude' };
  } catch {
    return { items, filtre: 'erreur' };
  }
}

// ---------------------------------------------------------------- analyse IA
const COUNTRY: Record<string, string> = {
  SN: 'Sénégal', CI: "Côte d'Ivoire", ML: 'Mali', GN: 'Guinée', BF: 'Burkina Faso', CM: 'Cameroun',
  BJ: 'Bénin', TG: 'Togo', NE: 'Niger', MR: 'Mauritanie', GA: 'Gabon', MA: 'Maroc', FR: 'France',
};
function brief(kind: string, country: string, topic: string) {
  const pays = COUNTRY[country] ?? country;
  const today = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const base = `Nous sommes le ${today}. Tu conseilles une boutique en ligne de ventes flash au ${pays} : les clients commandent sur le site ou par WhatsApp et paient à la livraison. Elle cherche quoi vendre pour gagner de l'argent.`;
  const ask: Record<string, string> = {
    tendances: `Quels produits se vendent le mieux en ligne au ${pays} en ce moment ? Cherche sur le web des signaux récents (boutiques en ligne locales, publicités Facebook et TikTok, actualité, saison, fêtes à venir).${topic ? ` Concentre-toi sur : ${topic}.` : ''}`,
    periode: `Quels produits vendre au ${pays} pour cette période ou cet événement : « ${topic || 'les prochaines semaines'} » ? Pense au calendrier, aux habitudes locales, aux prix pratiqués et au moment idéal pour commander le stock.`,
    produit: `Évalue le potentiel de ce produit au ${pays} : « ${topic} ». Demande, concurrence, prix de vente constatés, saison, risques, idées d'offres.`,
    pub: `Propose des idées de publicités et de messages qui vendent au ${pays} pour : « ${topic || 'la boutique'} » (Facebook, TikTok, statut WhatsApp), avec accroches en français et, si utile, en wolof.`,
  };
  return `${base}\n\n${ask[kind] ?? ask.tendances}\n\nRéponds en français simple, pour un commerçant pressé :\n## En bref (3 phrases)\n## Produits ou idées recommandés (5 à 10 : pour chacun, pourquoi, prix de vente indicatif en F CFA, niveau de confiance)\n## Quand agir\n## À éviter\nUtilise des listes à puces et **le gras** pour l'essentiel. Ne donne pas de chiffres de ventes inventés : dis d'où vient chaque signal et précise quand c'est une estimation.`;
}

async function analyse(id: string) {
  const { data: row } = await sb.from('ia_analyses').select('*').eq('id', id).maybeSingle();
  if (!row || row.status !== 'en_cours') return;
  const key = (await secret('ia_anthropic'))?.key;
  const fail = async (error: string) => {
    await sb.from('ia_analyses').update({ status: 'erreur', error: error.slice(0, 500), finished_at: new Date().toISOString() }).eq('id', id);
    // le crédit est rendu quand l'analyse n'a pas pu se faire
    const { data: s } = await sb.from('ia_subscription').select('credits').eq('id', 1).maybeSingle();
    if (s) await sb.from('ia_subscription').update({ credits: s.credits + 1 }).eq('id', 1);
  };
  if (!key) return fail('La clé de l’analyse IA n’est pas reliée.');
  const client = new Anthropic({ apiKey: key });
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: brief(row.kind, row.country, row.topic) }];
  try {
    let response: Anthropic.Beta.BetaMessage | null = null;
    // la recherche web peut demander plusieurs tours (« pause_turn ») : on relance jusqu'à 4 fois
    for (let i = 0; i < 4; i++) {
      response = await client.beta.messages.create({
        model: 'claude-opus-5-5',
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium' },
        tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 8, user_location: { type: 'approximate', country: row.country } }],
        messages,
      } as Anthropic.Beta.MessageCreateParamsNonStreaming);
      if (response.stop_reason !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: response.content });
    }
    if (!response) return fail('Pas de réponse.');
    if (response.stop_reason === 'refusal') return fail('L’analyse a été refusée par le service IA. Reformule la demande.');
    const text = response.content.filter((b) => b.type === 'text').map((b) => (b as Anthropic.Beta.BetaTextBlock).text).join('').trim();
    const sources: { title: string; url: string }[] = [];
    for (const b of response.content) {
      if (b.type === 'web_search_tool_result' && Array.isArray((b as { content: unknown }).content)) {
        for (const r of (b as { content: { type: string; title: string; url: string }[] }).content) {
          if (r.type === 'web_search_result' && !sources.some((s) => s.url === r.url)) sources.push({ title: r.title, url: r.url });
        }
      }
    }
    if (!text) return fail('L’analyse est revenue vide. Réessaie.');
    await sb.from('ia_analyses').update({ status: 'terminee', result: text, sources: sources.slice(0, 15), finished_at: new Date().toISOString() }).eq('id', id);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return fail('La clé de l’analyse IA est refusée : colle une nouvelle clé dans Abonnement › Connexion.');
    if (e instanceof Anthropic.RateLimitError) return fail('Le service IA est très demandé : réessaie dans une minute.');
    if (e instanceof Anthropic.APIError) return fail(`Service IA : ${e.message}`);
    return fail(`Erreur : ${(e as Error).message}`);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'GET') return json({ ok: true });
  const cfg = await secret('croissance_config');
  if (!cfg || req.headers.get('x-croissance-secret') !== cfg.secret) return json({ error: 'interdit' }, 401);
  const body = await req.json().catch(() => ({}));
  try {
    if (body.action === 'rss' && /^[A-Z]{2}$/.test(body.geo)) return json({ items: await rss(body.geo) });
    if (body.action === 'rss_all') {
      const { data } = await sb.from('trend_feeds').select('geo');
      const geos = [...new Set(['SN', ...(data ?? []).map((r) => r.geo as string)])];
      for (const g of geos) { try { await rss(g); } catch { /* un pays en échec n'arrête pas les autres */ } }
      return json({ geos: geos.length });
    }
    if (body.action === 'ia' && typeof body.id === 'string') { await analyse(body.id); return json({ ok: true }); }
    return json({ error: 'action inconnue' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
