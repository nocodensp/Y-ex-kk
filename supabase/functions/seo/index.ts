// Yéex Ñàkk — fonction « seo » (Supabase Edge Function, Deno)
// Appelée par la base (chaque matin et avec le bouton « Mettre à jour » de l'onglet SEO).
// 1. Google Search Console (gratuit) : clics, affichages, position par jour, pour le site et chaque page,
//    recherches qui amènent sur chaque page, et état d'indexation de chaque produit.
// 2. Open PageRank (gratuit) : note d'autorité du site et des concurrents, une fois par semaine.
// Les clés sont lues dans app_secrets (collées par le propriétaire dans l'onglet SEO).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const SITE = 'sc-domain:yeexnakk.com';
const ORIGIN = 'https://yeexnakk.com';
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

async function secret(name: string) {
  const { data } = await sb.from('app_secrets').select('value').eq('name', name).maybeSingle();
  return data?.value as Record<string, string> | undefined;
}
async function log(kind: string, ok: boolean, message: string) {
  await sb.from('seo_sync_log').insert({ kind, ok, message: message.slice(0, 600) });
}
const day = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => { const d = new Date(); d.setUTCDate(d.getUTCDate() - n); return day(d); };

// ---------------------------------------------------------------- Google : jeton d'accès avec le compte de service
const b64url = (buf: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof buf === 'string' ? new TextEncoder().encode(buf) : buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = ''; bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
async function googleToken(sa: Record<string, string>) {
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/webmasters.readonly', aud: sa.token_uri, iat: now, exp: now + 3600 }));
  const sig = b64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claim}`)));
  const r = await fetch(sa.token_uri, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Connexion Google refusée : ${j.error_description || j.error || r.status}`);
  return j.access_token as string;
}

async function gsc(token: string, body: Record<string, unknown>) {
  const r = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(SITE)}/searchAnalytics/query`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) {
    const msg = j.error?.message || String(r.status);
    throw new Error(r.status === 403
      ? `Google refuse l'accès : ajoute l'adresse du compte de service comme utilisateur dans Search Console (Paramètres › Utilisateurs et autorisations). Détail : ${msg}`
      : `Search Console : ${msg}`);
  }
  return (j.rows ?? []) as { keys: string[]; clicks: number; impressions: number; ctr: number; position: number }[];
}
const pathOf = (url: string) => { try { const u = new URL(url); return u.pathname + u.search; } catch { return url; } };

async function syncGoogle(force: boolean) {
  const sa = await secret('seo_google');
  if (!sa) return { skipped: 'google non connecté' };
  const token = await googleToken(sa);
  const { count } = await sb.from('seo_site_stats').select('day', { count: 'exact', head: true });
  const start = daysAgo(count ? 12 : 120), end = daysAgo(0);

  const site = await gsc(token, { startDate: start, endDate: end, dimensions: ['date'], rowLimit: 500 });
  if (site.length) {
    const { error } = await sb.from('seo_site_stats').upsert(site.map((r) => ({ day: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })));
    if (error) throw error;
  }
  const pages = await gsc(token, { startDate: start, endDate: end, dimensions: ['date', 'page'], rowLimit: 25000 });
  for (let i = 0; i < pages.length; i += 1000) {
    const { error } = await sb.from('seo_page_stats').upsert(pages.slice(i, i + 1000).map((r) => ({ day: r.keys[0], page: pathOf(r.keys[1]), clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })));
    if (error) throw error;
  }
  const queries = await gsc(token, { startDate: daysAgo(28), endDate: end, dimensions: ['page', 'query'], rowLimit: 5000 });
  await sb.from('seo_queries').delete().neq('page', '');
  const qrows = new Map<string, Record<string, unknown>>();
  for (const r of queries) { const page = pathOf(r.keys[0]); qrows.set(`${page}|${r.keys[1]}`, { page, query: r.keys[1], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position }); }
  const qlist = [...qrows.values()];
  for (let i = 0; i < qlist.length; i += 1000) { const { error } = await sb.from('seo_queries').insert(qlist.slice(i, i + 1000)); if (error) throw error; }

  // état d'indexation : chaque produit en ligne, revérifié tous les 3 jours (40 pages par passage au plus)
  const { data: prods } = await sb.from('products').select('slug').eq('active', true).is('archived_at', null);
  const wanted = ['/', ...(prods ?? []).map((p) => `/p/${p.slug}`)];
  const { data: known } = await sb.from('seo_index_status').select('page,checked_at');
  const fresh = new Map((known ?? []).map((k) => [k.page, new Date(k.checked_at).getTime()]));
  const limit = Date.now() - (force ? 3600e3 : 3 * 86400e3);
  const todo = wanted.filter((p) => (fresh.get(p) ?? 0) < limit).slice(0, 40);
  let inspected = 0;
  for (const page of todo) {
    const r = await fetch('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ inspectionUrl: ORIGIN + page, siteUrl: SITE, languageCode: 'fr-FR' }),
    });
    if (!r.ok) break; // quota atteint : on reprendra au prochain passage
    const j = await r.json();
    const ix = j.inspectionResult?.indexStatusResult ?? {};
    const rich = j.inspectionResult?.richResultsResult;
    await sb.from('seo_index_status').upsert({
      page, verdict: ix.verdict ?? null, coverage: ix.coverageState ?? null, indexing: ix.indexingState ?? null,
      fetch_state: ix.pageFetchState ?? null, last_crawl: ix.lastCrawlTime ?? null, google_canonical: ix.googleCanonical ?? null,
      rich_verdict: rich?.verdict ?? null,
      rich_items: rich?.detectedItems?.map((d: { richResultType: string }) => d.richResultType).join(', ') ?? null,
      checked_at: new Date().toISOString(),
    });
    inspected++;
  }
  return { days: site.length, pages: pages.length, queries: qlist.length, inspected };
}

// ---------------------------------------------------------------- autorité : Open PageRank (gratuit)
async function syncAuthority(force: boolean) {
  const opr = await secret('seo_opr');
  if (!opr) return { skipped: 'Open PageRank non connecté' };
  const today = daysAgo(0);
  const { data: last } = await sb.from('seo_authority').select('day').order('day', { ascending: false }).limit(1);
  if (!force && last?.[0] && Date.now() - new Date(last[0].day).getTime() < 6 * 86400e3) return { skipped: 'déjà à jour cette semaine' };
  const { data: comp } = await sb.from('seo_competitors').select('domain');
  const domains = ['yeexnakk.com', ...(comp ?? []).map((c) => c.domain)].slice(0, 100);
  const qs = domains.map((d) => `domains[]=${encodeURIComponent(d)}`).join('&');
  const r = await fetch(`https://openpagerank.com/api/v1.0/getPageRank?${qs}`, { headers: { 'API-OPR': opr.key } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !Array.isArray(j.response)) throw new Error(`Open PageRank : ${j.error || j.message || r.status}`);
  const rows = j.response.map((x: { domain: string; page_rank_decimal: number | string; rank: string | null; status_code: number; error: string }) => ({
    day: today, domain: String(x.domain).toLowerCase(),
    score: x.status_code === 200 ? Number(x.page_rank_decimal) || 0 : null,
    rank: x.rank ? Number(x.rank) : null, error: x.status_code === 200 ? null : (x.error || 'introuvable'),
  }));
  const { error } = await sb.from('seo_authority').upsert(rows);
  if (error) throw error;
  return { domains: rows.length };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: true, service: 'seo' });
  const cfg = await secret('seo_config');
  if (!cfg || req.headers.get('x-seo-secret') !== cfg.secret) return json({ error: 'interdit' }, 401);
  const { force = false } = await req.json().catch(() => ({}));
  const out: Record<string, unknown> = {};
  try { out.google = await syncGoogle(force); await log('google', true, JSON.stringify(out.google)); }
  catch (e) { out.google = { error: (e as Error).message }; await log('google', false, (e as Error).message); }
  try { out.authority = await syncAuthority(force); await log('autorite', true, JSON.stringify(out.authority)); }
  catch (e) { out.authority = { error: (e as Error).message }; await log('autorite', false, (e as Error).message); }
  await sb.from('seo_sync_log').delete().lt('at', new Date(Date.now() - 60 * 86400e3).toISOString());
  return json(out);
});
