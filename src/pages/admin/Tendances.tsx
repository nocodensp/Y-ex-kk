import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, errorMessage } from '../../lib/supabase';
import { useLiveRefresh } from '../../lib/useLiveRefresh';
import { Icon, Modal, Empty } from '../../components/ui';
import { RichText } from '../../components/RichText';
import {
  COUNTRIES, countryName, currentSeason, daysUntil, metaAds, MONTHS, nextSeason, seasonsFor, tiktokSearch,
  trendsEmbed, trendsExplore, upcomingEvents,
} from '../../lib/calendrier';

type Tab = 'maintenant' | 'google' | 'pubs' | 'clients' | 'ia';
const TABS: { key: Tab; label: string }[] = [
  { key: 'maintenant', label: 'Quoi vendre maintenant' },
  { key: 'google', label: 'Google en direct' },
  { key: 'pubs', label: 'Pubs des concurrents' },
  { key: 'clients', label: 'Ce que cherchent tes clients' },
  { key: 'ia', label: 'Analyse IA' },
];
interface Feed { geo: string; items: { title: string; traffic: string; picture: string; news: { title: string; url: string; source: string }[] }[]; fetched_at: string }
interface Search { day: string; query: string; results: number; searches: number }
export interface Analysis { id: string; kind: string; country: string; topic: string; status: 'en_cours' | 'terminee' | 'erreur'; result: string; sources: { title: string; url: string }[]; error: string; created_at: string }
interface Sub { plan: string | null; credits: number; period_end: string | null }

const fmtDate = (d: Date) => d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long' });
const KIND_LABEL: Record<string, string> = { tendances: 'Produits tendance', periode: 'Période ou fête', produit: 'Potentiel d’un produit', pub: 'Idées de publicités' };

export default function Tendances() {
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(location.search).get('onglet') as Tab) || 'maintenant');
  const [country, setCountryState] = useState(() => { try { return localStorage.getItem('yn-pays') || 'SN'; } catch { return 'SN'; } });
  const setCountry = (c: string) => { setCountryState(c); try { localStorage.setItem('yn-pays', c); } catch { /* */ } };
  const [idea, setIdea] = useState<string | null>(null);
  const [iaPreset, setIaPreset] = useState<{ kind: string; topic: string } | null>(null);
  const goIa = (kind: string, topic: string) => { setIaPreset({ kind, topic }); setIdea(null); setTab('ia'); };

  return (
    <>
      <div className="page-head">
        <div><h1>Tendances</h1><p className="muted small">Ce qui se vend, quand, et pourquoi. Choisis le pays, puis explore.</p></div>
        <label className="field" style={{ margin: 0, minWidth: 200 }}><span>Pays</span>
          <select className="input" value={country} onChange={(e) => setCountry(e.target.value)}>
            {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </select></label>
      </div>
      <div className="segmented seo-tabs" role="tablist" style={{ marginBottom: 14, maxWidth: '100%', overflowX: 'auto' }}>
        {TABS.map((t) => <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'on' : ''} onClick={() => setTab(t.key)}>
          {t.key === 'ia' && <Icon name="spark" size={16} />} {t.label}</button>)}
      </div>
      {tab === 'maintenant' && <Maintenant country={country} onIdea={setIdea} onIa={goIa} />}
      {tab === 'google' && <GoogleLive country={country} onIdea={setIdea} />}
      {tab === 'pubs' && <Pubs country={country} />}
      {tab === 'clients' && <Clients onIdea={setIdea} />}
      {tab === 'ia' && <IaTab country={country} preset={iaPreset} />}
      {idea && <IdeaPanel idea={idea} country={country} onClose={() => setIdea(null)} onIa={() => goIa('produit', idea)} />}
    </>
  );
}

/** Une idée de produit : vérifier la demande gratuitement en un clic */
function IdeaPanel({ idea, country, onClose, onIa }: { idea: string; country: string; onClose: () => void; onIa: () => void }) {
  const q = idea.split(/[(,]/)[0].trim();
  return (
    <Modal label={idea} onClose={onClose} wide>
      <h2>{idea}</h2>
      <p className="muted small">Vérifie la demande au {countryName(country)} avant d’acheter le stock.</p>
      <div className="trend-embed">
        <iframe title={`Intérêt pour ${q} sur Google`} src={trendsEmbed([q], country)} loading="lazy" />
      </div>
      <div className="idea-links">
        <a className="btn btn-soft" href={trendsExplore(q, country)} target="_blank" rel="noreferrer">Courbe complète sur Google Trends</a>
        <a className="btn btn-soft" href={metaAds(q, country)} target="_blank" rel="noreferrer">Qui en fait la pub sur Facebook</a>
        <a className="btn btn-soft" href={tiktokSearch(`${q} ${countryName(country)}`)} target="_blank" rel="noreferrer">Vidéos TikTok</a>
        <button className="btn btn-primary" onClick={onIa}><Icon name="spark" size={16} /> Analyse IA de ce produit</button>
      </div>
      <p className="small muted">Si la courbe Google ne s’affiche pas, Google limite parfois l’affichage : utilise « Courbe complète ».</p>
      <button className="btn btn-ghost btn-block" onClick={onClose}>Fermer</button>
    </Modal>
  );
}

function Ideas({ list, onIdea }: { list: string[]; onIdea: (i: string) => void }) {
  return <div className="idea-chips">{list.map((i) => <button key={i} className="idea-chip" onClick={() => onIdea(i)}>{i}</button>)}</div>;
}

function Maintenant({ country, onIdea, onIa }: { country: string; onIdea: (i: string) => void; onIa: (kind: string, topic: string) => void }) {
  const events = useMemo(() => upcomingEvents(country).slice(0, 8), [country]);
  const now = currentSeason(country);
  const next = nextSeason(country);
  const urgent = events.filter((e) => daysUntil(e.date) - e.lead <= 7);
  return (
    <div className="stack">
      {urgent.length > 0 && (
        <div className="alert alert-warn">
          <b>À préparer maintenant :</b> {urgent.map((e) => `${e.name} (dans ${daysUntil(e.date)} j)`).join(' · ')}. C’est le moment de commander ton stock.
        </div>
      )}
      <div className="grid2">
        <div className="card season-card">
          <span className="eyebrow">Saison en cours · {countryName(country)}</span>
          <h2>{now.name}</h2>
          {now.tip && <p className="small muted">{now.tip}</p>}
          <Ideas list={now.ideas} onIdea={onIdea} />
        </div>
        <div className="card season-card">
          <span className="eyebrow">Saison suivante · à partir de {MONTHS[next.months[0]]}</span>
          <h2>{next.name}</h2>
          {next.tip && <p className="small muted">{next.tip}</p>}
          <Ideas list={next.ideas} onIdea={onIdea} />
        </div>
      </div>
      <h2 className="section-title">Les prochaines fêtes et grands moments</h2>
      <div className="event-list">
        {events.map((e) => {
          const d = daysUntil(e.date);
          const order = new Date(e.date.getTime() - e.lead * 86_400_000);
          return (
            <div key={e.key} className="card event-card">
              <div className="event-head">
                <div><b className="event-name">{e.name}</b>
                  <span className="small muted">{fmtDate(e.date)}{e.estimated ? ' (date estimée, ± 1 jour selon la lune)' : ''}</span></div>
                <span className={`pill ${d <= 14 ? 'st-echec' : d <= 45 ? 'st-a_rappeler' : 'st-confirmee'}`}>{d === 0 ? "aujourd'hui" : `dans ${d} j`}</span>
              </div>
              <p className="small"><b>Stock prêt avant le {order.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}.</b> {e.tip}</p>
              <Ideas list={e.ideas} onIdea={onIdea} />
              <button className="btn btn-ghost btn-sm" onClick={() => onIa('periode', e.name)}><Icon name="spark" size={14} /> Analyse IA pour {e.name}</button>
            </div>
          );
        })}
      </div>
      <details className="card">
        <summary><b>Toutes les saisons de l’année</b></summary>
        <div className="stack" style={{ marginTop: 10 }}>
          {seasonsFor(country).map((s) => (
            <div key={s.name}><b>{s.name}</b> <span className="small muted">({s.months.map((m) => MONTHS[m]).join(', ')})</span><Ideas list={s.ideas} onIdea={onIdea} /></div>
          ))}
        </div>
      </details>
    </div>
  );
}

function GoogleLive({ country, onIdea }: { country: string; onIdea: (i: string) => void }) {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [kw, setKw] = useState('');
  const [compare, setCompare] = useState<string[]>([]);
  const load = useCallback(() => supabase.from('trend_feeds').select('*').eq('geo', country).maybeSingle()
    .then(({ data }) => { setFeed(data as Feed | null); setLoaded(true); }), [country]);
  useEffect(() => { setLoaded(false); void load(); }, [load]);
  useLiveRefresh(load, { tables: ['trend_feeds'], every: 5 * 60_000 });
  const refresh = useCallback(async () => {
    setErr(null);
    const { error } = await supabase.rpc('tendances_actualiser', { p_geo: country });
    if (error) setErr(errorMessage(error));
  }, [country]);
  // première visite d'un pays : on va chercher les tendances
  useEffect(() => { if (loaded && !feed) void refresh(); }, [loaded, feed, refresh]);
  const addKw = () => { const k = kw.trim(); if (k && compare.length < 5 && !compare.includes(k)) setCompare([...compare, k]); setKw(''); };
  return (
    <div className="stack">
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div><h2>Ce que les gens cherchent sur Google aujourd’hui</h2>
            <p className="small muted">{countryName(country)} · source officielle Google Trends · {feed ? `mis à jour ${new Date(feed.fetched_at).toLocaleString('fr-FR')}` : 'chargement…'}</p></div>
          <button className="btn btn-soft btn-sm" onClick={refresh}>Actualiser</button>
        </div>
        <p className="small muted">Ce sont toutes les recherches qui montent (actualité, sport, produits…). Repère celles qui peuvent devenir une vente.</p>
        {err && <div className="alert alert-ko">{err}</div>}
        {!feed?.items?.length ? <Empty title={loaded ? 'Recherche des tendances en cours…' : 'Chargement…'}>Les résultats arrivent en quelques secondes.</Empty> : (
          <div className="trend-list">
            {feed.items.map((it, i) => (
              <div key={i} className="trend-item">
                {it.picture ? <img src={it.picture} alt="" loading="lazy" /> : <span className="trend-rank">{i + 1}</span>}
                <div className="trend-text">
                  <b>{it.title}</b>
                  <span className="small muted">{it.traffic} recherches{it.news?.[0] ? ` · ${it.news[0].source}` : ''}</span>
                  {it.news?.[0] && <a className="small" href={it.news[0].url} target="_blank" rel="noreferrer">{it.news[0].title}</a>}
                </div>
                <button className="btn btn-ghost btn-sm" onClick={() => onIdea(it.title)}>Vérifier</button>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="card">
        <h2>Comparer des produits sur Google</h2>
        <p className="small muted">Écris jusqu’à 5 produits (ex. ventilateur, climatiseur) pour voir lequel est le plus recherché sur 12 mois.</p>
        <div className="row">
          <input className="input" style={{ flex: '1 1 200px' }} value={kw} maxLength={60} placeholder="Nom d’un produit" onChange={(e) => setKw(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addKw(); }} />
          <button className="btn btn-primary" onClick={addKw} disabled={compare.length >= 5}>Ajouter</button>
        </div>
        {compare.length > 0 && <>
          <div className="idea-chips">{compare.map((k) => <button key={k} className="idea-chip on" onClick={() => setCompare(compare.filter((x) => x !== k))} aria-label={`Retirer ${k}`}>{k} ×</button>)}</div>
          <div className="trend-embed"><iframe key={compare.join('|') + country} title="Comparaison Google Trends" src={trendsEmbed(compare, country)} loading="lazy" /></div>
          <a className="small" href={trendsExplore(compare.join(','), country)} target="_blank" rel="noreferrer">Ouvrir la comparaison sur Google Trends</a>
        </>}
      </div>
    </div>
  );
}

const AD_PRESETS = ['ventilateur', 'montre', 'parfum', 'chaussures', 'robe', 'téléphone', 'écouteurs', 'crème', 'sac', 'mixeur', 'lampe solaire', 'perruque'];
function Pubs({ country }: { country: string }) {
  const [q, setQ] = useState('');
  const go = (term: string) => window.open(metaAds(term, country), '_blank', 'noreferrer');
  return (
    <div className="stack">
      <div className="card">
        <h2>Ce que les autres vendeurs mettent en publicité</h2>
        <p className="small muted">La bibliothèque publicitaire de Facebook et Instagram est publique et gratuite. Un produit en pub depuis plusieurs semaines par plusieurs boutiques au {countryName(country)} se vend probablement bien : regarde la date de début des pubs, les prix et les visuels.</p>
        <div className="row">
          <input className="input" style={{ flex: '1 1 200px' }} value={q} maxLength={60} placeholder="Produit à rechercher" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && q.trim()) go(q.trim()); }} />
          <button className="btn btn-primary" onClick={() => q.trim() && go(q.trim())}>Voir les pubs</button>
          <a className="btn btn-soft" href={tiktokSearch(`${q || 'boutique'} ${countryName(country)}`)} target="_blank" rel="noreferrer">Sur TikTok</a>
        </div>
        <div className="idea-chips">{AD_PRESETS.map((p) => <button key={p} className="idea-chip" onClick={() => go(p)}>{p}</button>)}</div>
      </div>
      <div className="card">
        <h3>Comment lire une pub qui marche</h3>
        <ul className="small">
          <li><b>Active depuis plus de 3 semaines</b> : le vendeur gagne de l’argent, sinon il l’aurait arrêtée.</li>
          <li><b>Plusieurs versions de la même pub</b> : il investit sur ce produit.</li>
          <li><b>Plusieurs boutiques vendent le même produit</b> : la demande est réelle ; démarque-toi par le prix, l’offre ou la livraison.</li>
          <li><b>Commentaires « prix ? », « dispo à … ? »</b> : signe d’intérêt.</li>
        </ul>
      </div>
    </div>
  );
}

function Clients({ onIdea }: { onIdea: (i: string) => void }) {
  const [rows, setRows] = useState<Search[] | null>(null);
  const load = useCallback(() => {
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    return supabase.from('store_searches_daily').select('*').gte('day', since).then(({ data }) => setRows((data ?? []) as Search[]));
  }, []);
  useEffect(() => { void load(); }, [load]);
  useLiveRefresh(load, { every: 5 * 60_000 });
  const grouped = useMemo(() => {
    const m = new Map<string, { query: string; searches: number; results: number }>();
    (rows ?? []).forEach((r) => { const g = m.get(r.query) ?? { query: r.query, searches: 0, results: r.results }; g.searches += r.searches; g.results = r.results; m.set(r.query, g); });
    return [...m.values()].sort((a, b) => b.searches - a.searches);
  }, [rows]);
  const missing = grouped.filter((g) => g.results === 0);
  if (!rows) return <div className="empty">Chargement…</div>;
  return (
    <div className="stack">
      <div className="card">
        <h2>Produits demandés que tu n’as pas</h2>
        <p className="small muted">Recherches faites sur ta boutique ces 30 derniers jours qui n’ont donné aucun résultat : ce sont des ventes possibles.</p>
        {missing.length === 0 ? <Empty title="Rien pour l’instant">Les recherches sans résultat apparaîtront ici.</Empty> : (
          <div className="idea-chips">{missing.slice(0, 30).map((g) => <button key={g.query} className="idea-chip warn" onClick={() => onIdea(g.query)}>{g.query} · {g.searches}×</button>)}</div>
        )}
      </div>
      <div className="card">
        <h2>Toutes les recherches de tes clients</h2>
        {grouped.length === 0 ? <Empty title="Pas encore de recherches">Chaque recherche faite dans la boutique (3 lettres ou plus) est comptée ici, sans nom ni numéro.</Empty> : (
          <div className="tablewrap"><table className="t rt">
            <thead><tr><th>Recherche</th><th>Fois</th><th>Résultats trouvés</th><th></th></tr></thead>
            <tbody>{grouped.slice(0, 100).map((g) => (
              <tr key={g.query}><td className="head">{g.query}</td><td data-label="Fois" className="tab">{g.searches}</td>
                <td data-label="Résultats">{g.results === 0 ? <span className="pill st-echec">aucun</span> : g.results}</td>
                <td><button className="btn btn-ghost btn-sm" onClick={() => onIdea(g.query)}>Vérifier</button></td></tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </div>
  );
}

export function IaTab({ country, preset }: { country: string; preset: { kind: string; topic: string } | null }) {
  const [sub, setSub] = useState<Sub | null>(null);
  const [linked, setLinked] = useState<boolean | null>(null);
  const [list, setList] = useState<Analysis[]>([]);
  const [kind, setKind] = useState(preset?.kind ?? 'tendances');
  const [topic, setTopic] = useState(preset?.topic ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Analysis | null>(null);
  const [del, setDel] = useState<Analysis | null>(null);
  const load = useCallback(async () => {
    const [s, a, st] = await Promise.all([
      supabase.from('ia_subscription').select('*').eq('id', 1).maybeSingle(),
      supabase.from('ia_analyses').select('*').order('created_at', { ascending: false }).limit(50),
      supabase.rpc('ia_status'),
    ]);
    setSub(s.data as Sub | null); setList((a.data ?? []) as Analysis[]); setLinked(Boolean((st.data as { linked?: boolean } | null)?.linked));
  }, []);
  useEffect(() => { void load(); }, [load]);
  useLiveRefresh(load, { tables: ['ia_analyses', 'ia_subscription'], every: 30_000 });
  useEffect(() => { if (preset) { setKind(preset.kind); setTopic(preset.topic); } }, [preset]);
  useEffect(() => { if (open) setOpen(list.find((x) => x.id === open.id) ?? null); }, [list]); // eslint-disable-line react-hooks/exhaustive-deps

  const active = Boolean(sub?.plan && sub.period_end && new Date(sub.period_end) > new Date());
  async function run() {
    setErr(null);
    if ((kind === 'produit' || kind === 'periode') && topic.trim().length < 3) { setErr('Écris le produit ou la période à analyser.'); return; }
    setBusy(true);
    const { error } = await supabase.rpc('ia_lancer', { p_kind: kind, p_country: country, p_topic: topic.trim() });
    setBusy(false);
    if (error) setErr(errorMessage(error)); else { setTopic(''); void load(); }
  }
  async function remove(a: Analysis) {
    const { error } = await supabase.from('ia_analyses').delete().eq('id', a.id);
    setDel(null); if (open?.id === a.id) setOpen(null);
    if (error) setErr(errorMessage(error)); else void load();
  }

  if (!sub) return <div className="empty">Chargement…</div>;
  if (!active) return (
    <div className="card ia-paywall">
      <span className="ia-badge"><Icon name="spark" size={16} /> Option payante</span>
      <h2>L’analyse IA lit le web pour toi</h2>
      <p>Choisis un pays et une question (« quels produits vendre pour la Tabaski ? », « ce produit va-t-il marcher ? »). L’IA cherche les signaux récents sur le web — boutiques, publicités, actualité, saison — et te rend un plan clair avec les prix indicatifs et le moment d’agir, sources à l’appui.</p>
      <ul className="small">
        <li>Produits tendance du moment, par pays</li><li>Quoi vendre pour une fête ou une saison</li>
        <li>Potentiel d’un produit avant d’acheter le stock</li><li>Idées de publicités qui vendent</li>
      </ul>
      <Link className="btn btn-primary" to="/admin/abonnement">Voir les formules et m’abonner</Link>
    </div>
  );
  return (
    <div className="stack">
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2><Icon name="spark" /> Nouvelle analyse</h2>
          <span className="pill st-confirmee">{sub.credits} analyse(s) restante(s) · jusqu’au {new Date(sub.period_end!).toLocaleDateString('fr-FR')}</span>
        </div>
        {linked === false && <div className="alert alert-warn">Le service IA n’est pas encore relié : <Link to="/admin/abonnement">Abonnement › Connexion</Link>.</div>}
        <div className="grid2">
          <label className="field"><span>Type d’analyse</span>
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
              {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select></label>
          <label className="field"><span>{kind === 'produit' ? 'Produit' : kind === 'periode' ? 'Période ou fête' : 'Précision (facultatif)'}</span>
            <input className="input" value={topic} maxLength={200} onChange={(e) => setTopic(e.target.value)}
              placeholder={kind === 'produit' ? 'ex. ventilateur rechargeable' : kind === 'periode' ? 'ex. Tabaski, rentrée, saison des pluies' : 'ex. mode femme, électroménager'} /></label>
        </div>
        <p className="small muted">Pays : <b>{countryName(country)}</b> (à changer en haut de la page). Une analyse prend 1 à 3 minutes et utilise 1 crédit, rendu si elle échoue.</p>
        {err && <div className="alert alert-ko">{err}</div>}
        <button className="btn btn-primary" onClick={run} disabled={busy}>{busy ? 'Envoi…' : 'Lancer l’analyse'}</button>
      </div>
      <h2 className="section-title">Mes analyses</h2>
      {list.length === 0 ? <Empty title="Aucune analyse">Lance ta première analyse ci-dessus.</Empty> : (
        <div className="stack">{list.map((a) => (
          <div key={a.id} className="card ia-row">
            <div><b>{KIND_LABEL[a.kind]}{a.topic ? ` · ${a.topic}` : ''}</b>
              <span className="small muted"> {countryName(a.country)} · {new Date(a.created_at).toLocaleString('fr-FR')}</span></div>
            <div className="row">
              {a.status === 'en_cours' && <span className="pill st-a_rappeler">En cours…</span>}
              {a.status === 'erreur' && <span className="pill st-echec" title={a.error}>Échec</span>}
              {a.status === 'terminee' && <button className="btn btn-soft btn-sm" onClick={() => setOpen(a)}>Lire</button>}
              <button className="btn btn-ghost btn-sm" onClick={() => setDel(a)}>Supprimer</button>
            </div>
            {a.status === 'erreur' && <p className="small" style={{ color: 'var(--ko)', margin: 0 }}>{a.error}</p>}
          </div>
        ))}</div>
      )}
      {open && (
        <Modal label="Analyse IA" onClose={() => setOpen(null)} wide>
          <h2>{KIND_LABEL[open.kind]}{open.topic ? ` · ${open.topic}` : ''}</h2>
          <p className="small muted">{countryName(open.country)} · {new Date(open.created_at).toLocaleString('fr-FR')} · estimation à vérifier sur le terrain</p>
          <RichText text={open.result} />
          {open.sources.length > 0 && <details><summary><b>Sources ({open.sources.length})</b></summary>
            <ul className="small">{open.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.title || s.url}</a></li>)}</ul></details>}
          <button className="btn btn-ghost btn-block" onClick={() => setOpen(null)}>Fermer</button>
        </Modal>
      )}
      {del && (
        <Modal label="Supprimer l’analyse" onClose={() => setDel(null)}>
          <h2>Supprimer cette analyse ?</h2>
          <p>« {KIND_LABEL[del.kind]}{del.topic ? ` · ${del.topic}` : ''} » sera effacée définitivement. Le crédit utilisé n’est pas rendu.</p>
          <div className="row"><button className="btn btn-ko" onClick={() => remove(del)}>Oui, supprimer</button><button className="btn btn-ghost" onClick={() => setDel(null)}>Non</button></div>
        </Modal>
      )}
    </div>
  );
}
