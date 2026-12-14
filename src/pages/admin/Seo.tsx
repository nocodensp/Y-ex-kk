import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { supabase, errorMessage, type Product } from '../../lib/supabase';
import { SITE_URL } from '../../lib/format';
import { scoreOf, type SeoResult } from '../../lib/seoScore';
import { SeoBadge, SeoScorePanel } from '../../components/SeoScore';
import { Empty, Icon, Modal, Spinner } from '../../components/ui';
import { useLiveRefresh } from '../../lib/useLiveRefresh';
import { shopName } from '../../lib/settings';

interface Stat { day: string; clicks: number; impressions: number; ctr: number; position: number }
interface PageStat extends Stat { page: string }
interface Query { page: string; query: string; clicks: number; impressions: number; ctr: number; position: number }
interface IndexStatus { page: string; verdict: string | null; coverage: string | null; indexing: string | null; fetch_state: string | null; last_crawl: string | null; rich_verdict: string | null; rich_items: string | null; checked_at: string }
interface Competitor { id: string; domain: string; label: string; created_at: string }
interface Authority { day: string; domain: string; score: number | null; rank: number | null; error: string | null }
interface LogRow { id: number; at: string; kind: string; ok: boolean; message: string }
interface Status { google: boolean; google_email: string | null; opr: boolean; google_saved_at: string | null; opr_saved_at: string | null }

type Tab = 'resume' | 'produits' | 'recherches' | 'autorite' | 'sante' | 'connexions';
const TABS: { k: Tab; l: string }[] = [
  { k: 'resume', l: 'Vue d’ensemble' }, { k: 'produits', l: 'Produits' }, { k: 'recherches', l: 'Recherches Google' },
  { k: 'autorite', l: 'Autorité et concurrents' }, { k: 'sante', l: 'Santé du site' }, { k: 'connexions', l: 'Connexions' },
];

const nf = new Intl.NumberFormat('fr-FR');
const n = (v: number) => nf.format(Math.round(v)).replace(/\s/g, ' ');
const pct = (v: number) => `${(v * 100).toFixed(1).replace('.', ',')} %`;
const pos = (v: number) => (v ? v.toFixed(1).replace('.', ',') : '—');
const dateFr = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const dayMinus = (k: number) => { const d = new Date(); d.setUTCDate(d.getUTCDate() - k); return isoDay(d); };

/** Somme d'une période : clics, affichages, taux de clic et position moyenne pondérée par les affichages */
function sum(rows: Stat[]) {
  const clicks = rows.reduce((a, r) => a + r.clicks, 0);
  const impressions = rows.reduce((a, r) => a + r.impressions, 0);
  const position = impressions ? rows.reduce((a, r) => a + r.position * r.impressions, 0) / impressions : 0;
  return { clicks, impressions, ctr: impressions ? clicks / impressions : 0, position };
}

/** Traduit le compte rendu technique d'une mise à jour en phrase lisible */
function logText(l: LogRow) {
  if (l.kind === 'demande') return 'Mise à jour demandée depuis l’onglet SEO';
  let j: Record<string, number | string> | null = null;
  try { j = JSON.parse(l.message); } catch { return l.message; }
  if (!j) return l.message;
  if (j.skipped) return String(j.skipped).includes('non connecté') ? 'Pas encore relié : rien à mettre à jour' : 'Déjà à jour cette semaine';
  if (l.kind === 'google') return `${j.days ?? 0} jour(s) de chiffres, ${j.queries ?? 0} recherche(s), ${j.inspected ?? 0} page(s) vérifiée(s) chez Google`;
  if (l.kind === 'autorite') return `${j.domains ?? 0} site(s) mesuré(s)`;
  return l.message;
}

const VERDICT: Record<string, { l: string; c: string }> = {
  PASS: { l: 'Sur Google', c: 'st-livree' }, PARTIAL: { l: 'Sur Google (avec alertes)', c: 'st-precommande' },
  NEUTRAL: { l: 'Pas encore sur Google', c: 'st-echec' }, FAIL: { l: 'Erreur', c: 'st-annulee' },
};

export default function Seo() {
  const [tab, setTab] = useState<Tab>('resume');
  const [products, setProducts] = useState<Product[] | null>(null);
  const [site, setSite] = useState<Stat[]>([]);
  const [pages, setPages] = useState<PageStat[]>([]);
  const [queries, setQueries] = useState<Query[]>([]);
  const [index, setIndex] = useState<IndexStatus[]>([]);
  const [competitors, setCompetitors] = useState<Competitor[]>([]);
  const [authority, setAuthority] = useState<Authority[]>([]);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [status, setStatus] = useState<Status | null>(null);
  const [detail, setDetail] = useState<Product | null>(null);
  const [syncMsg, setSyncMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const since = dayMinus(120);
    const [p, s, pg, q, ix, c, a, l, st] = await Promise.all([
      supabase.from('products').select('*').is('archived_at', null).order('created_at', { ascending: false }),
      supabase.from('seo_site_stats').select('*').gte('day', since).order('day'),
      supabase.from('seo_page_stats').select('*').gte('day', dayMinus(56)).limit(20000),
      supabase.from('seo_queries').select('*').order('impressions', { ascending: false }).limit(3000),
      supabase.from('seo_index_status').select('*'),
      supabase.from('seo_competitors').select('*').order('created_at'),
      supabase.from('seo_authority').select('*').order('day').limit(2000),
      supabase.from('seo_sync_log').select('*').order('at', { ascending: false }).limit(20),
      supabase.rpc('seo_status'),
    ]);
    setProducts((p.data ?? []) as Product[]); setSite((s.data ?? []) as Stat[]); setPages((pg.data ?? []) as PageStat[]);
    setQueries((q.data ?? []) as Query[]); setIndex((ix.data ?? []) as IndexStatus[]); setCompetitors((c.data ?? []) as Competitor[]);
    setAuthority((a.data ?? []) as Authority[]); setLogs((l.data ?? []) as LogRow[]); setStatus((st.data ?? null) as Status | null);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useLiveRefresh(load, { tables: ['products'], every: 5 * 60_000 });

  async function syncNow() {
    setSyncMsg(null);
    const { error } = await supabase.rpc('seo_sync_now');
    if (error) { setSyncMsg({ ok: false, text: errorMessage(error) }); return; }
    setSyncMsg({ ok: true, text: 'Mise à jour lancée : les chiffres arrivent d’ici une minute.' });
    window.setTimeout(() => { void load(); }, 25000);
    window.setTimeout(() => { void load(); }, 70000);
  }

  // ---- calculs
  const scores = useMemo(() => {
    const list = products ?? [];
    return new Map<string, SeoResult>(list.map((p) => [p.id, scoreOf(p, list.filter((o) => o.id !== p.id).map((o) => o.description))]));
  }, [products]);
  const live = (products ?? []).filter((p) => p.active);
  const avgScore = live.length ? Math.round(live.reduce((a, p) => a + (scores.get(p.id)?.total ?? 0), 0) / live.length) : 0;
  const cur = sum(site.filter((r) => r.day > dayMinus(29)));
  const prev = sum(site.filter((r) => r.day <= dayMinus(29) && r.day > dayMinus(57)));
  const idxMap = new Map(index.map((i) => [i.page, i]));
  const indexed = live.filter((p) => idxMap.get(`/p/${p.slug}`)?.verdict === 'PASS').length;
  const pageAgg = useMemo(() => {
    const m = new Map<string, { cur: Stat[]; prev: Stat[] }>();
    for (const r of pages) {
      const e = m.get(r.page) ?? { cur: [], prev: [] };
      (r.day > dayMinus(29) ? e.cur : e.prev).push(r);
      m.set(r.page, e);
    }
    return m;
  }, [pages]);
  const lastAuth = useMemo(() => {
    const m = new Map<string, Authority[]>();
    for (const a of authority) m.set(a.domain, [...(m.get(a.domain) ?? []), a]);
    return m;
  }, [authority]);
  const myAuth = lastAuth.get('yeexnakk.com')?.at(-1);
  // une mise à jour « sautée » (Google pas encore relié) ne compte pas comme une vraie mise à jour
  const lastSync = logs.find((l) => l.kind === 'google' && !l.message.includes('skipped'));

  if (!products) return <Spinner />;

  // actions prioritaires
  const todo: { text: ReactNode; level: 'ko' | 'wait' }[] = [];
  if (status && !status.google) todo.push({ level: 'ko', text: <>Relie Google Search Console pour suivre tes positions : onglet <b>Connexions</b>.</> });
  if (status && !status.opr) todo.push({ level: 'wait', text: <>Relie Open PageRank (gratuit) pour suivre ton autorité : onglet <b>Connexions</b>.</> });
  if (lastSync && !lastSync.ok) todo.push({ level: 'ko', text: <>Dernière mise à jour Google en échec : {lastSync.message}</> });
  const weak = live.filter((p) => (scores.get(p.id)?.total ?? 0) < 50);
  if (weak.length) todo.push({ level: 'ko', text: <>{weak.length} produit{weak.length > 1 ? 's ont' : ' a'} un score SEO faible (moins de 50) : {weak.slice(0, 3).map((p) => p.name).join(', ')}{weak.length > 3 ? '…' : ''}</> });
  const noKw = live.filter((p) => !p.seo_keyword?.trim());
  if (noKw.length) todo.push({ level: 'wait', text: <>{noKw.length} produit{noKw.length > 1 ? 's' : ''} sans mot-clé principal.</> });
  const notIndexed = live.filter((p) => { const v = idxMap.get(`/p/${p.slug}`)?.verdict; return v && v !== 'PASS'; });
  if (notIndexed.length) todo.push({ level: 'wait', text: <>{notIndexed.length} produit{notIndexed.length > 1 ? 's' : ''} pas encore sur Google. Pour un produit important : Search Console › Inspection de l’URL › Demander une indexation.</> });
  const lowCtr = [...pageAgg.entries()].map(([page, e]) => ({ page, ...sum(e.cur) })).filter((x) => x.impressions >= 50 && x.ctr < 0.02);
  if (lowCtr.length) todo.push({ level: 'wait', text: <>{lowCtr.length} page{lowCtr.length > 1 ? 's' : ''} vue{lowCtr.length > 1 ? 's' : ''} sur Google mais peu cliquée{lowCtr.length > 1 ? 's' : ''} : rends le nom et le début de la description plus attirants.</> });

  return (
    <>
      <div className="page-head">
        <h1>SEO et référencement</h1>
        <div className="row">
          <a className="btn btn-soft btn-sm" href="https://search.google.com/search-console?resource_id=sc-domain%3Ayeexnakk.com" target="_blank" rel="noreferrer">Ouvrir Search Console</a>
          <button className="btn btn-primary btn-sm" onClick={syncNow}>Mettre à jour maintenant</button>
        </div>
      </div>
      {syncMsg && <div className={`alert ${syncMsg.ok ? 'alert-ok' : 'alert-ko'}`} role="status" style={{ marginBottom: 12 }}>{syncMsg.text}</div>}
      <div className="segmented seo-tabs" role="tablist" style={{ marginBottom: 14, maxWidth: '100%', overflowX: 'auto' }}>
        {TABS.map((t) => <button key={t.k} role="tab" aria-selected={tab === t.k} className={tab === t.k ? 'on' : ''} onClick={() => setTab(t.k)}>{t.l}</button>)}
      </div>

      {tab === 'resume' && (
        <div className="stack">
          <div className="kpis">
            <Kpi l="Clics depuis Google" v={n(cur.clicks)} s={<Trend now={cur.clicks} before={prev.clicks} />} />
            <Kpi l="Affichages sur Google" v={n(cur.impressions)} s={<Trend now={cur.impressions} before={prev.impressions} />} />
            <Kpi l="Position moyenne" v={pos(cur.position)} s={<Trend now={cur.position} before={prev.position} lowerIsBetter />} />
            <Kpi l="Taux de clic" v={pct(cur.ctr)} s="clics ÷ affichages" />
            <Kpi l="Produits sur Google" v={`${indexed}/${live.length}`} s={index.length ? 'vérifié par Google' : 'en attente de Google'} />
            <Kpi l="Score SEO moyen" v={`${avgScore}/100`} s={`${live.length} produit${live.length > 1 ? 's' : ''} en ligne`} />
            <Kpi l="Autorité du site" v={myAuth?.score != null ? `${myAuth.score.toFixed(1).replace('.', ',')}/10` : '—'} s={myAuth ? `Open PageRank · ${dateFr(myAuth.day)}` : 'pas encore mesurée'} />
          </div>
          <p className="small muted">Chiffres des 28 derniers jours, comparés aux 28 jours d’avant. Google les publie avec 2 à 3 jours de retard. Dernière mise à jour : {lastSync ? new Date(lastSync.at).toLocaleString('fr-FR') : 'jamais'}.</p>
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Évolution sur Google</h3>
            {site.length ? <Chart rows={site} /> : <Empty title="Pas encore de chiffres">Les premières données Google arrivent quelques jours après la mise en ligne. Vérifie l’onglet Connexions.</Empty>}
          </div>
          <div className="card">
            <h3 style={{ marginTop: 0 }}>À faire en priorité</h3>
            {todo.length ? todo.map((t, i) => <div key={i} className="seo-check"><span className={`dot ${t.level}`}>!</span><span>{t.text}</span></div>)
              : <div className="seo-check"><span className="dot ok">✓</span><span>Rien d’urgent : continue à publier régulièrement des fiches complètes.</span></div>}
          </div>
        </div>
      )}

      {tab === 'produits' && (
        <div className="card" style={{ padding: 0 }}>
          {!products.length ? <Empty title="Aucun produit" /> : (
            <div className="tablewrap"><table className="t rt">
              <thead><tr><th>Produit</th><th>Score</th><th>Mot-clé</th><th>Google</th><th>Affichages</th><th>Clics</th><th>Position</th><th></th></tr></thead>
              <tbody>{[...products].sort((a, b) => (scores.get(a.id)?.total ?? 0) - (scores.get(b.id)?.total ?? 0)).map((p) => {
                const sc = scores.get(p.id)!; const e = pageAgg.get(`/p/${p.slug}`); const c = sum(e?.cur ?? []); const pv = sum(e?.prev ?? []);
                const ix = idxMap.get(`/p/${p.slug}`);
                return (
                  <tr key={p.id}>
                    <td className="head"><b style={{ fontWeight: 600 }}>{p.name}</b><div className="muted small">/p/{p.slug}{!p.active && ' · masqué'}</div></td>
                    <td data-label="Score"><SeoBadge score={sc.total} level={sc.level} /></td>
                    <td data-label="Mot-clé">{p.seo_keyword || <span className="muted">—</span>}</td>
                    <td data-label="Google">{ix?.verdict ? <span className={`pill ${VERDICT[ix.verdict]?.c ?? ''}`}>{VERDICT[ix.verdict]?.l ?? ix.verdict}</span> : <span className="muted small">pas vérifié</span>}</td>
                    <td data-label="Affichages" className="tab">{n(c.impressions)} <Trend now={c.impressions} before={pv.impressions} small /></td>
                    <td data-label="Clics" className="tab">{n(c.clicks)}</td>
                    <td data-label="Position" className="tab">{pos(c.position)} <Trend now={c.position} before={pv.position} lowerIsBetter small /></td>
                    <td className="acts"><button className="btn btn-ghost btn-sm" onClick={() => setDetail(p)}>Détails</button></td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          )}
        </div>
      )}

      {tab === 'recherches' && <Queries queries={queries} />}
      {tab === 'autorite' && <AuthorityTab lastAuth={lastAuth} competitors={competitors} connected={!!status?.opr} onChange={load} goConnect={() => setTab('connexions')} />}
      {tab === 'sante' && <Health status={status} logs={logs} />}
      {tab === 'connexions' && <Connections status={status} logs={logs} onChange={load} />}

      {detail && <ProductDetail p={detail} result={scores.get(detail.id)!} stats={pages.filter((r) => r.page === `/p/${detail.slug}`)} queries={queries.filter((q) => q.page === `/p/${detail.slug}`)} ix={idxMap.get(`/p/${detail.slug}`)} onClose={() => setDetail(null)} />}
    </>
  );
}

function Kpi({ l, v, s }: { l: string; v: ReactNode; s: ReactNode }) {
  return <div className="kpi"><span className="l">{l}</span><span className="v">{v}</span><span className="s">{s}</span></div>;
}

function Trend({ now, before, lowerIsBetter = false, small = false }: { now: number; before: number; lowerIsBetter?: boolean; small?: boolean }) {
  if (!before || !now) return small ? null : <>pas encore de comparaison</>;
  const diff = lowerIsBetter ? before - now : now - before;
  const rel = lowerIsBetter ? diff : (diff / before) * 100;
  if (Math.abs(rel) < 0.5) return <span className="muted small">{small ? '=' : 'stable'}</span>;
  const label = lowerIsBetter ? `${diff > 0 ? '▲' : '▼'} ${Math.abs(diff).toFixed(1).replace('.', ',')} place${Math.abs(diff) >= 2 ? 's' : ''}` : `${diff > 0 ? '▲' : '▼'} ${Math.abs(Math.round(rel))} %`;
  return <span className={`small ${diff > 0 ? 'seo-trend-up' : 'seo-trend-down'}`}>{label}{small ? '' : ' vs 28 j avant'}</span>;
}

/** Petit graphique sans bibliothèque : affichages (orange) et clics (violet) par jour */
function Chart({ rows }: { rows: Stat[] }) {
  const W = 640, H = 160, P = 24;
  const maxI = Math.max(1, ...rows.map((r) => r.impressions)), maxC = Math.max(1, ...rows.map((r) => r.clicks));
  const x = (i: number) => P + (i * (W - 2 * P)) / Math.max(1, rows.length - 1);
  const line = (k: 'impressions' | 'clicks', max: number) => rows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${(H - P - (r[k] / max) * (H - 2 * P)).toFixed(1)}`).join(' ');
  return (
    <>
      <div className="seo-legend"><span><i style={{ background: 'var(--orange)' }} />Affichages (max {n(maxI)})</span><span><i style={{ background: 'var(--violet-txt)' }} />Clics (max {n(maxC)})</span></div>
      <svg className="seo-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Évolution des affichages et des clics sur Google">
        <line className="ax" x1={P} x2={W - P} y1={H - P} y2={H - P} />
        <path className="l2" d={line('impressions', maxI)} /><path className="l1" d={line('clicks', maxC)} />
        <text x={P} y={H - 6}>{dateFr(rows[0].day)}</text><text x={W - P} y={H - 6} textAnchor="end">{dateFr(rows[rows.length - 1].day)}</text>
      </svg>
    </>
  );
}

function Queries({ queries }: { queries: Query[] }) {
  const [q, setQ] = useState('');
  const agg = useMemo(() => {
    const m = new Map<string, Query & { pages: Set<string> }>();
    for (const r of queries) {
      const e = m.get(r.query) ?? { ...r, clicks: 0, impressions: 0, position: 0, pages: new Set<string>() };
      e.position = (e.position * e.impressions + r.position * r.impressions) / Math.max(1, e.impressions + r.impressions);
      e.clicks += r.clicks; e.impressions += r.impressions; e.pages.add(r.page); m.set(r.query, e);
    }
    return [...m.values()].sort((a, b) => b.impressions - a.impressions);
  }, [queries]);
  const list = agg.filter((r) => !q || r.query.includes(q.toLowerCase()));
  return (
    <div className="card stack">
      <p className="small muted" style={{ margin: 0 }}>Ce que les gens ont tapé sur Google avant de voir {shopName()} (28 derniers jours). Une position de 1 à 10 = première page de Google. Ces mots sont d’excellents mots-clés pour tes fiches.</p>
      <input className="input" placeholder="Filtrer les recherches…" value={q} onChange={(e) => setQ(e.target.value)} />
      {!list.length ? <Empty title="Pas encore de recherches">Elles apparaissent quand Google commence à montrer tes pages, en général après une à deux semaines.</Empty> : (
        <div className="tablewrap"><table className="t rt">
          <thead><tr><th>Recherche</th><th>Affichages</th><th>Clics</th><th>Position</th><th>Page</th></tr></thead>
          <tbody>{list.slice(0, 300).map((r) => (
            <tr key={r.query}><td className="head">{r.query}</td><td data-label="Affichages" className="tab">{n(r.impressions)}</td><td data-label="Clics" className="tab">{n(r.clicks)}</td>
              <td data-label="Position" className="tab"><b style={{ color: r.position <= 10 ? 'var(--ok)' : undefined }}>{pos(r.position)}</b></td>
              <td data-label="Page" className="small muted">{[...r.pages].slice(0, 2).join(', ')}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}

function ProductDetail({ p, result, stats, queries, ix, onClose }: { p: Product; result: SeoResult; stats: PageStat[]; queries: Query[]; ix?: IndexStatus; onClose: () => void }) {
  const byDay = [...stats].sort((a, b) => a.day.localeCompare(b.day));
  return (
    <Modal label={`SEO de ${p.name}`} onClose={onClose} wide>
      <h2>{p.name}</h2>
      <div className="stack">
        <SeoScorePanel result={result} slug={p.slug} name={p.name} price={p.price} description={p.description} />
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Ce que Google sait de cette page</h3>
          {ix ? <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            <li>État : <b>{VERDICT[ix.verdict ?? '']?.l ?? ix.verdict ?? '—'}</b>{ix.coverage ? ` · ${ix.coverage}` : ''}</li>
            <li>Dernier passage du robot Google : {dateFr(ix.last_crawl)}</li>
            <li>Fiche produit enrichie : {ix.rich_verdict === 'PASS' ? <b style={{ color: 'var(--ok)' }}>valide</b> : ix.rich_verdict ?? 'pas encore lue'}{ix.rich_items ? ` (${ix.rich_items})` : ''}</li>
            <li>Vérifié le {dateFr(ix.checked_at)}</li>
          </ul> : <p className="small muted" style={{ margin: 0 }}>Pas encore vérifié : relie Google dans l’onglet Connexions, puis « Mettre à jour maintenant ».</p>}
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Évolution sur Google (8 dernières semaines)</h3>
          {byDay.length > 1 ? <Chart rows={byDay} /> : <p className="small muted" style={{ margin: 0 }}>Pas encore de chiffres pour ce produit.</p>}
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Recherches qui mènent à ce produit</h3>
          {queries.length ? <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{queries.slice(0, 15).map((q) => <li key={q.query}><b>{q.query}</b> — {n(q.impressions)} affichages, {n(q.clicks)} clics, position {pos(q.position)}</li>)}</ul>
            : <p className="small muted" style={{ margin: 0 }}>Aucune pour l’instant.</p>}
        </div>
        <div className="row">
          <Link className="btn btn-primary btn-sm" to="/admin/produits">Modifier dans Produits</Link>
          <a className="btn btn-soft btn-sm" target="_blank" rel="noreferrer" href={`https://search.google.com/test/rich-results?url=${encodeURIComponent(`${SITE_URL}/p/${p.slug}`)}`}>Tester la fiche chez Google</a>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>Fermer</button>
        </div>
      </div>
    </Modal>
  );
}

function AuthorityTab({ lastAuth, competitors, connected, onChange, goConnect }: { lastAuth: Map<string, Authority[]>; competitors: Competitor[]; connected: boolean; onChange: () => void; goConnect: () => void }) {
  const [domain, setDomain] = useState('');
  const [label, setLabel] = useState('');
  const [edit, setEdit] = useState<Competitor | null>(null);
  const [del, setDel] = useState<Competitor | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const rows = [{ domain: 'yeexnakk.com', label: `${shopName()} (toi)`, me: true }, ...competitors.map((c) => ({ domain: c.domain, label: c.label || c.domain, me: false }))]
    .map((r) => { const h = lastAuth.get(r.domain) ?? []; return { ...r, last: h.at(-1), first: h[0] }; })
    .sort((a, b) => (b.last?.score ?? -1) - (a.last?.score ?? -1));
  const clean = (d: string) => d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');

  async function add(e: FormEvent) {
    e.preventDefault(); setErr(null);
    const d = clean(domain);
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) { setErr('Écris une adresse de site valide, par exemple jumia.sn'); return; }
    const { error } = await supabase.from('seo_competitors').insert({ domain: d, label: label.trim() });
    if (error) { setErr(error.message.includes('duplicate') ? 'Ce site est déjà dans la liste.' : errorMessage(error)); return; }
    setDomain(''); setLabel(''); onChange();
  }
  async function saveEdit(e: FormEvent) {
    e.preventDefault(); if (!edit) return; setErr(null);
    const d = clean(edit.domain);
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) { setErr('Adresse de site invalide.'); return; }
    const { error } = await supabase.from('seo_competitors').update({ domain: d, label: edit.label.trim() }).eq('id', edit.id);
    if (error) { setErr(errorMessage(error)); return; }
    setEdit(null); onChange();
  }
  async function remove() {
    if (!del) return;
    const { error } = await supabase.from('seo_competitors').delete().eq('id', del.id);
    if (error) { setErr(errorMessage(error)); return; }
    setDel(null); onChange();
  }

  return (
    <div className="stack">
      <div className="card">
        <h3 style={{ marginTop: 0 }}>C’est quoi, l’autorité ?</h3>
        <p className="small" style={{ margin: 0 }}>Quand un autre site met un lien vers le tien, c’est comme une <b>recommandation</b>. Plus tu as de recommandations, et plus elles viennent de sites eux-mêmes connus (un journal, une grande boutique), plus Google fait confiance à ton site et le place haut. La note d’autorité (de 0 à 10 ici, avec Open PageRank, gratuit) résume cela. <b>Ce n’est pas une note de Google</b> : Google garde la sienne secrète. C’est une estimation, utile pour te comparer à tes concurrents et suivre ta progression mois après mois.</p>
      </div>
      {!connected && <div className="alert alert-ko">Open PageRank n’est pas encore relié : les notes ne peuvent pas être mesurées. <button className="btn btn-ghost btn-sm" onClick={goConnect}>Relier maintenant</button></div>}
      <div className="card seo-authority">
        <h3 style={{ marginTop: 0 }}>Classement</h3>
        {rows.map((r) => (
          <div key={r.domain} className={`seo-auth-row ${r.me ? 'me' : ''}`}>
            <b>{r.label}<div className="muted small" style={{ fontWeight: 400 }}>{r.domain}</div></b>
            <span className="seo-bar"><span style={{ width: `${((r.last?.score ?? 0) / 10) * 100}%` }} /></span>
            <b className="tab">{r.last?.score != null ? r.last.score.toFixed(1).replace('.', ',') : '—'}</b>
            <span className="small muted">{r.last?.error ? 'introuvable' : r.first && r.last && r.first.day !== r.last.day && r.first.score != null && r.last.score != null
              ? <span className={r.last.score >= r.first.score ? 'seo-trend-up' : 'seo-trend-down'}>{r.last.score >= r.first.score ? '▲' : '▼'} depuis le {dateFr(r.first.day)}</span>
              : r.last ? dateFr(r.last.day) : 'pas encore mesuré'}</span>
          </div>
        ))}
        <p className="small muted" style={{ margin: 0 }}>Mise à jour automatique une fois par semaine (ou avec « Mettre à jour maintenant »).</p>
      </div>
      <div className="card stack">
        <h3 style={{ margin: 0 }}>Tes concurrents</h3>
        <form className="row" onSubmit={add}>
          <input className="input" style={{ flex: '2 1 180px' }} placeholder="Adresse du site (ex. jumia.sn)" value={domain} onChange={(e) => setDomain(e.target.value)} />
          <input className="input" style={{ flex: '1 1 140px' }} placeholder="Nom (facultatif)" value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} />
          <button className="btn btn-primary btn-sm"><Icon name="plus" size={16} /> Ajouter</button>
        </form>
        {err && <div className="alert alert-ko">{err}</div>}
        {!competitors.length ? <p className="small muted" style={{ margin: 0 }}>Ajoute 3 à 5 boutiques en ligne qui vendent les mêmes produits que toi à Dakar.</p> : competitors.map((c) => (
          <div key={c.id} className="row" style={{ justifyContent: 'space-between', borderTop: '1px solid var(--ligne)', paddingTop: 8 }}>
            <span><b>{c.label || c.domain}</b> <span className="muted small">{c.domain}</span></span>
            <span className="row"><button className="btn btn-ghost btn-sm" onClick={() => setEdit({ ...c })}>Modifier</button><button className="btn btn-ko btn-sm" onClick={() => setDel(c)}>Supprimer</button></span>
          </div>
        ))}
      </div>
      {edit && (
        <Modal label="Modifier le concurrent" onClose={() => setEdit(null)}>
          <form className="stack" onSubmit={saveEdit}>
            <h2>Modifier le concurrent</h2>
            <label className="field"><span>Adresse du site</span><input className="input" value={edit.domain} onChange={(e) => setEdit({ ...edit, domain: e.target.value })} /></label>
            <label className="field"><span>Nom</span><input className="input" value={edit.label} maxLength={40} onChange={(e) => setEdit({ ...edit, label: e.target.value })} /></label>
            {err && <div className="alert alert-ko">{err}</div>}
            <button className="btn btn-primary btn-block">Enregistrer</button>
            <button type="button" className="btn btn-ghost btn-block" onClick={() => setEdit(null)}>Annuler</button>
          </form>
        </Modal>
      )}
      {del && (
        <Modal label="Supprimer le concurrent" onClose={() => setDel(null)}>
          <h2>Supprimer « {del.label || del.domain} » ?</h2>
          <p className="small muted">Il ne sera plus mesuré. Les notes déjà relevées restent dans l’historique.</p>
          <div className="row"><button className="btn btn-ko" onClick={remove}>Oui, supprimer</button><button className="btn btn-ghost" onClick={() => setDel(null)}>Non</button></div>
        </Modal>
      )}
    </div>
  );
}

function Health({ status, logs }: { status: Status | null; logs: LogRow[] }) {
  const [checks, setChecks] = useState<{ k: string; ok: boolean | null; text: string }[]>([]);
  useEffect(() => {
    const base = /^(localhost|127\.)/.test(location.hostname) ? SITE_URL : '';
    const get = (path: string) => fetch(`${base}${path}`, { cache: 'no-store' }).then(async (r) => ({ ok: r.ok, text: await r.text(), headers: r.headers })).catch(() => null);
    void Promise.all([get('/sitemap.xml'), get('/robots.txt'), get('/46ec87989e366419b25cbda3a428452b.txt'), get('/p/verification-produit-inexistant-yn')]).then(([sm, rb, key, nf]) => {
      const urls = sm?.ok ? (sm.text.match(/<loc>/g) ?? []).length : 0;
      setChecks([
        { k: 'sitemap', ok: sm ? sm.ok && urls > 0 : null, text: sm ? (sm.ok ? `Plan du site en ligne : ${urls} adresse${urls > 1 ? 's' : ''} (accueil, catégories, produits)` : 'Plan du site injoignable') : 'Plan du site : vérification impossible depuis cet ordinateur' },
        { k: 'robots', ok: rb ? rb.ok && rb.text.includes('Sitemap:') : null, text: rb ? 'robots.txt en ligne et indique le plan du site' : 'robots.txt : vérification impossible depuis cet ordinateur' },
        { k: 'indexnow', ok: key ? key.ok : null, text: key?.ok ? 'IndexNow actif : Bing, Yahoo, DuckDuckGo prévenus à chaque produit publié ou modifié' : 'Clé IndexNow introuvable' },
        { k: '404', ok: nf ? !nf.ok : null, text: 'Un produit supprimé renvoie bien « introuvable » (pas de page vide dans Google)' },
      ]);
    });
  }, []);
  const g = logs.find((l) => l.kind === 'google'); const a = logs.find((l) => l.kind === 'autorite');
  const all = [
    { k: 'https', ok: true, text: 'Site sécurisé (HTTPS) et adresse unique yeexnakk.com (www redirigé)' },
    { k: 'render', ok: true, text: 'Pages produits envoyées à Google déjà remplies (titre, prix, photos, fiche produit enrichie)' },
    ...checks,
    { k: 'gsc', ok: status ? status.google && (g ? g.ok : null) : null, text: status?.google ? (g ? (g.ok ? `Google Search Console relié · mis à jour le ${new Date(g.at).toLocaleString('fr-FR')}` : `Google Search Console : ${g.message}`) : 'Google Search Console relié · première mise à jour en attente') : 'Google Search Console pas encore relié (onglet Connexions)' },
    { k: 'opr', ok: status ? status.opr && (a ? a.ok : null) : null, text: status?.opr ? (a && !a.ok ? `Open PageRank : ${a.message}` : 'Open PageRank relié (autorité mesurée chaque semaine)') : 'Open PageRank pas encore relié (onglet Connexions)' },
  ];
  const tools = [
    { l: 'Vitesse du site (PageSpeed)', u: `https://pagespeed.web.dev/analysis?url=${encodeURIComponent(SITE_URL)}` },
    { l: 'Test des fiches enrichies Google', u: `https://search.google.com/test/rich-results?url=${encodeURIComponent(SITE_URL)}` },
    { l: 'Google Search Console', u: 'https://search.google.com/search-console?resource_id=sc-domain%3Ayeexnakk.com' },
    { l: 'Bing Webmaster Tools', u: 'https://www.bing.com/webmasters' },
    { l: 'Fiche d’établissement Google', u: 'https://business.google.com/' },
    { l: 'Autorité (vérificateur gratuit Ahrefs)', u: 'https://ahrefs.com/website-authority-checker' },
  ];
  return (
    <div className="stack">
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Vérifications</h3>
        {all.map((c) => <div key={c.k} className="seo-check"><span className={`dot ${c.ok === null ? 'wait' : c.ok ? 'ok' : 'ko'}`}>{c.ok === null ? '…' : c.ok ? '✓' : '!'}</span><span>{c.text}</span></div>)}
      </div>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Outils gratuits</h3>
        <div className="row">{tools.map((t) => <a key={t.u} className="btn btn-soft btn-sm" href={t.u} target="_blank" rel="noreferrer">{t.l}</a>)}</div>
      </div>
    </div>
  );
}

function Connections({ status, logs, onChange }: { status: Status | null; logs: LogRow[]; onChange: () => void }) {
  const [gkey, setGkey] = useState('');
  const [okey, setOkey] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState<'google' | 'opr' | null>(null);
  const [copied, setCopied] = useState(false);
  async function save(kind: 'google' | 'opr', value: string) {
    setMsg(null);
    const { error } = await supabase.rpc('seo_save_key', { p_kind: kind, p_value: value });
    if (error) { setMsg({ ok: false, text: errorMessage(error) }); return; }
    setGkey(''); setOkey(''); setConfirm(null);
    setMsg({ ok: true, text: value ? 'Clé enregistrée. Clique sur « Mettre à jour maintenant » en haut de la page.' : 'Connexion retirée.' });
    onChange();
  }
  return (
    <div className="stack">
      {msg && <div className={`alert ${msg.ok ? 'alert-ok' : 'alert-ko'}`} role="status">{msg.text}</div>}
      <div className="card stack">
        <h3 style={{ margin: 0 }}>Google Search Console {status?.google ? <span className="pill st-livree">Relié</span> : <span className="pill st-echec">Pas relié</span>}</h3>
        <p className="small muted" style={{ margin: 0 }}>Gratuit. Donne tes vraies positions, clics et affichages sur Google, produit par produit.</p>
        {status?.google ? (
          <>
            <div className="small">Compte de service : <b style={{ overflowWrap: 'anywhere' }}>{status.google_email}</b>{' '}
              <button className="btn btn-ghost btn-sm" onClick={async () => { await navigator.clipboard.writeText(status.google_email ?? ''); setCopied(true); }}>{copied ? 'Copié' : 'Copier'}</button></div>
            <p className="small muted" style={{ margin: 0 }}>Cette adresse doit être ajoutée dans Search Console › Paramètres › Utilisateurs et autorisations (droit « Restreint » suffit).</p>
            {confirm === 'google'
              ? <div className="alert alert-ko stack"><span><b>Retirer la connexion Google ?</b> Les chiffres déjà relevés restent ; les nouveaux n’arriveront plus.</span><div className="row"><button className="btn btn-ko btn-sm" onClick={() => save('google', '')}>Oui, retirer</button><button className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>Non</button></div></div>
              : <button className="btn btn-ko btn-sm" style={{ justifySelf: 'start' }} onClick={() => setConfirm('google')}>Retirer la connexion</button>}
          </>
        ) : (
          <ol className="small" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4 }}>
            <li>Sur <a href="https://console.cloud.google.com/" target="_blank" rel="noreferrer">console.cloud.google.com</a>, crée un projet « Yeex Nakk SEO » et active l’API « Google Search Console API ».</li>
            <li>Dans « IAM et administration › Comptes de service », crée un compte de service, puis dans « Clés » : Ajouter une clé › JSON. Un fichier .json est téléchargé.</li>
            <li>Dans Search Console › Paramètres › Utilisateurs et autorisations, ajoute l’adresse du compte de service (…@….iam.gserviceaccount.com).</li>
            <li>Ouvre le fichier .json avec le Bloc-notes, copie tout son contenu et colle-le ci-dessous.</li>
          </ol>
        )}
        <textarea className="textarea" rows={3} placeholder={status?.google ? 'Coller une nouvelle clé pour la remplacer (facultatif)' : 'Colle ici tout le contenu du fichier .json'} value={gkey} onChange={(e) => setGkey(e.target.value)} spellCheck={false} />
        <button className="btn btn-primary btn-sm" style={{ justifySelf: 'start' }} disabled={!gkey.trim()} onClick={() => save('google', gkey)}>Enregistrer la clé Google</button>
      </div>
      <div className="card stack">
        <h3 style={{ margin: 0 }}>Open PageRank (autorité) {status?.opr ? <span className="pill st-livree">Relié</span> : <span className="pill st-echec">Pas relié</span>}</h3>
        <p className="small muted" style={{ margin: 0 }}>Gratuit. Mesure chaque semaine la note d’autorité de ton site et de tes concurrents.</p>
        {!status?.opr && <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
          <li>Crée un compte gratuit sur <a href="https://www.domcop.com/openpagerank/" target="_blank" rel="noreferrer">domcop.com/openpagerank</a>.</li>
          <li>Copie ta clé API (« API Key ») et colle-la ci-dessous.</li>
        </ol>}
        {status?.opr && (confirm === 'opr'
          ? <div className="alert alert-ko stack"><span><b>Retirer la connexion Open PageRank ?</b> Les notes déjà relevées restent.</span><div className="row"><button className="btn btn-ko btn-sm" onClick={() => save('opr', '')}>Oui, retirer</button><button className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>Non</button></div></div>
          : <button className="btn btn-ko btn-sm" style={{ justifySelf: 'start' }} onClick={() => setConfirm('opr')}>Retirer la connexion</button>)}
        <div className="link-copy">
          <input className="input" placeholder={status?.opr ? 'Nouvelle clé (facultatif)' : 'Clé API Open PageRank'} value={okey} onChange={(e) => setOkey(e.target.value)} spellCheck={false} autoComplete="off" />
          <button className="btn btn-primary btn-sm" disabled={!okey.trim()} onClick={() => save('opr', okey)}>Enregistrer</button>
        </div>
      </div>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Historique des mises à jour</h3>
        {!logs.length ? <p className="small muted" style={{ margin: 0 }}>Aucune mise à jour pour l’instant.</p>
          : logs.map((l) => <div key={l.id} className="seo-check"><span className={`dot ${l.ok ? 'ok' : 'ko'}`}>{l.ok ? '✓' : '!'}</span><span><b>{new Date(l.at).toLocaleString('fr-FR')}</b> · {l.kind === 'google' ? 'Google' : l.kind === 'autorite' ? 'Autorité' : 'Demande'} — <span className="muted">{logText(l)}</span></span></div>)}
      </div>
    </div>
  );
}
