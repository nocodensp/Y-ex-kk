import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, errorMessage } from '../../lib/supabase';
import { useLiveRefresh } from '../../lib/useLiveRefresh';
import { Icon, Modal } from '../../components/ui';
import { RichText } from '../../components/RichText';
import { ChipList, DangerConfirm, EmptyState, ModalFoot, ModalHead, Note, PageHeader, Panel, SectionTitle, Tabs, type TabItem } from '../../components/kit';
import {
  COUNTRIES, countryName, currentSeason, daysUntil, linkTarget, metaAds, MONTHS, nextSeason, openExternal, seasonsFor, tiktokSearch,
  trendsEmbed, trendsExplore, upcomingEvents,
} from '../../lib/calendrier';

type Tab = 'maintenant' | 'google' | 'pubs' | 'clients' | 'ia';
const TABS: TabItem<Tab>[] = [
  { key: 'maintenant', label: 'Quoi vendre maintenant', icon: 'calendar' },
  { key: 'google', label: 'Google en direct', icon: 'up' },
  { key: 'pubs', label: 'Pubs des concurrents', icon: 'target' },
  { key: 'clients', label: 'Recherches de tes clients', icon: 'search' },
  { key: 'ia', label: 'Analyse IA', icon: 'spark' },
];
interface Feed { geo: string; items: { title: string; traffic: string; picture: string; produit?: string; pourquoi?: string; news: { title: string; url: string; source: string }[] }[]; fetched_at: string; filtre?: 'claude' | 'aucun' | 'erreur'; total?: number }
interface Search { day: string; query: string; results: number; searches: number }
export interface Analysis { id: string; kind: string; country: string; topic: string; status: 'en_cours' | 'terminee' | 'erreur'; result: string; sources: { title: string; url: string }[]; error: string; created_at: string }
interface Sub { plan: string | null; credits: number; period_end: string | null }

const dayMonth = (d: Date) => d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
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
      <PageHeader icon="up" title="Tendances" subtitle="Ce qui se vend, quand et pourquoi. Choisis le pays, puis explore."
        actions={(
          <label className="select-pill"><Icon name="pin" size={16} /><small>Pays</small>
            <select value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Pays">
              {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </label>
        )} />
      <Tabs label="Rubriques des tendances" items={TABS} value={tab} onChange={setTab} />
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
      <ModalHead icon="search" title={idea} subtitle={`Vérifie la demande au ${countryName(country)} avant d’acheter le stock.`} />
      <div className="trend-embed">
        <iframe title={`Intérêt pour ${q} sur Google`} src={trendsEmbed([q], country)} loading="lazy" />
      </div>
      <div className="link-tiles">
        <a className="link-tile" href={trendsExplore(q, country)} target="_blank" rel="noreferrer"><Icon name="up" size={18} /> Courbe Google Trends <Icon name="external" size={15} /></a>
        <a className="link-tile" href={metaAds(q, country)} target={linkTarget(metaAds(q, country))} rel="noreferrer"><Icon name="target" size={18} /> Pubs Facebook <Icon name="external" size={15} /></a>
        <a className="link-tile" href={tiktokSearch(`${q} ${countryName(country)}`)} target={linkTarget(tiktokSearch(''))} rel="noreferrer"><Icon name="bolt" size={18} /> Vidéos TikTok <Icon name="external" size={15} /></a>
      </div>
      <p className="small muted">Si la courbe ne s’affiche pas, Google limite parfois l’affichage intégré : ouvre « Courbe Google Trends ».</p>
      <ModalFoot>
        <button className="btn btn-ghost" onClick={onClose}>Fermer</button>
        <button className="btn btn-primary" onClick={onIa}><Icon name="spark" size={16} /> Analyse IA de ce produit</button>
      </ModalFoot>
    </Modal>
  );
}

function Maintenant({ country, onIdea, onIa }: { country: string; onIdea: (i: string) => void; onIa: (kind: string, topic: string) => void }) {
  const events = useMemo(() => upcomingEvents(country).slice(0, 9), [country]);
  const now = currentSeason(country);
  const next = nextSeason(country);
  const urgent = events.filter((e) => daysUntil(e.date) - e.lead <= 7);
  return (
    <>
      {urgent.length > 0 && (
        <Note tone="warn" icon="clock">
          <b>À préparer maintenant :</b> {urgent.map((e) => `${e.name} (dans ${daysUntil(e.date)} j)`).join(' · ')}. C’est le moment de commander ton stock.
        </Note>
      )}
      <div className="seasons">
        <div className="card season season-now">
          <span className="eyebrow"><Icon name="sun" size={14} /> Saison en cours · {countryName(country)}</span>
          <h2>{now.name}</h2>
          {now.tip && <p>{now.tip}</p>}
          <ChipList items={now.ideas} onPick={onIdea} max={8} />
        </div>
        <div className="card season">
          <span className="eyebrow"><Icon name="calendar" size={14} /> Ensuite · à partir de {MONTHS[next.months[0]]}</span>
          <h2>{next.name}</h2>
          {next.tip && <p>{next.tip}</p>}
          <ChipList items={next.ideas} onPick={onIdea} max={6} />
        </div>
      </div>

      <SectionTitle title="Les prochaines fêtes" subtitle="Touche un produit pour vérifier sa demande. La date de stock tient compte du délai pour se préparer." />
      <div className="events">
        {events.map((e) => {
          const d = daysUntil(e.date);
          const order = new Date(e.date.getTime() - e.lead * 86_400_000);
          const late = d - e.lead <= 7;
          return (
            <article key={e.key} className={`card ev ${late ? 'hot' : ''}`}>
              <div className="ev-top">
                <div className="ev-date" aria-hidden="true"><b>{e.date.getDate()}</b><small>{e.date.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '')}</small></div>
                <div className="ev-id">
                  <span className="ev-name">{e.name}</span>
                  <span className="ev-sub">{e.date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}{e.estimated ? ' · date estimée' : ''}</span>
                </div>
                <span className={`ev-when ${d <= 14 ? 'soon' : d <= 45 ? 'mid' : ''}`}>{d === 0 ? 'aujourd’hui' : `J-${d}`}</span>
              </div>
              <div className="ev-stock"><Icon name="box" size={16} /><span><b>Stock prêt avant le {dayMonth(order)}.</b> {e.tip}</span></div>
              <ChipList items={e.ideas} onPick={onIdea} max={5} />
              <div className="ev-foot">
                <button className="btn-link" onClick={() => onIa('periode', e.name)}><Icon name="spark" size={15} /> Analyse IA de cette fête</button>
              </div>
            </article>
          );
        })}
      </div>

      <details className="card pnl all-seasons">
        <summary>Toutes les saisons de l’année <Icon name="down" size={18} /></summary>
        <div className="season-rows">
          {seasonsFor(country).map((s) => (
            <div key={s.name} className="season-row">
              <b>{s.name}<small>{s.months.map((m) => MONTHS[m]).join(', ')}</small></b>
              <ChipList items={s.ideas} onPick={onIdea} max={10} />
            </div>
          ))}
        </div>
      </details>
    </>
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
  // liste pas encore triée par l'IA : on demande une fois un nouveau tri
  const asked = useRef('');
  useEffect(() => {
    if (feed && feed.filtre !== 'claude' && asked.current !== country) { asked.current = country; void refresh(); }
  }, [feed, country, refresh]);
  const sorted = feed?.filtre === 'claude';
  const addKw = () => { const k = kw.trim(); if (k && compare.length < 5 && !compare.includes(k)) setCompare([...compare, k]); setKw(''); };
  return (
    <div className="two-col wide-left">
      <Panel icon="up" title="Produits qui montent aujourd’hui"
        subtitle={<>{countryName(country)} · Google Trends{sorted ? ` · ${feed!.items.length} sur ${feed!.total ?? feed!.items.length} recherches` : ''} · {feed ? `mis à jour à ${new Date(feed.fetched_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : 'chargement…'}</>}
        action={<button className="btn btn-soft btn-sm" onClick={refresh}><Icon name="refresh" size={15} /> Actualiser</button>}>
        {err && <Note tone="ko">{err}</Note>}
        {feed && !sorted && <Note tone="warn">{feed.filtre === 'erreur'
          ? 'Le tri par l’IA n’a pas pu se faire : toutes les recherches sont affichées. Touche « Actualiser » dans 10 minutes.'
          : <>Tri par l’IA en attente : toutes les recherches sont affichées, y compris celles qui ne se vendent pas. Il faut que la clé du service IA soit reliée dans <Link to="/admin/abonnement">Abonnement IA</Link>.</>}</Note>}
        {sorted && !feed!.items.length
          ? <EmptyState icon="tag" title="Aucun produit dans les recherches du jour">Aujourd’hui, les recherches qui montent parlent d’actualité, pas de produits. Regarde l’onglet « Quoi vendre maintenant ».</EmptyState>
          : !feed?.items?.length
          ? <EmptyState icon="up" title={loaded ? 'Recherche des tendances…' : 'Chargement…'}>Les résultats arrivent en quelques secondes.</EmptyState>
          : (
            <div className="trend-rows">
              {feed.items.map((it, i) => (
                <div key={i} className="trend-row">
                  <span className="trend-n">{i + 1}</span>
                  {it.picture ? <img className="trend-pic" src={it.picture} alt="" loading="lazy" /> : <span className="trend-pic"><Icon name="search" /></span>}
                  <div className="trend-body">
                    <b>{it.produit || it.title}</b>
                    <span className="trend-meta"><span className="traffic">{it.traffic} recherches</span>{it.produit && <span>· recherche « {it.title} »</span>}{!it.produit && it.news?.[0] && <span>· {it.news[0].source}</span>}</span>
                    {it.pourquoi && <span className="trend-why">{it.pourquoi}</span>}
                    {it.news?.[0] && <a href={it.news[0].url} target="_blank" rel="noreferrer">{it.news[0].title}</a>}
                  </div>
                  <button className="btn btn-ghost btn-sm" onClick={() => onIdea(it.produit || it.title)}>Vérifier</button>
                </div>
              ))}
            </div>
          )}
        <p className="small muted">{sorted ? 'L’IA ne garde que les recherches qui peuvent devenir une vente, et dit quel produit proposer.' : 'Toutes les recherches qui montent : actualité, sport, produits…'}</p>
      </Panel>
      <Panel icon="chart" title="Comparer des produits" subtitle="Jusqu’à 5 produits, sur 12 mois : lequel est le plus recherché ?">
        <div className="add-row">
          <input className="input" value={kw} maxLength={60} placeholder="ex. ventilateur" onChange={(e) => setKw(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addKw(); }} />
          <button className="btn btn-primary" onClick={addKw} disabled={compare.length >= 5 || !kw.trim()}><Icon name="plus" size={16} /> Ajouter</button>
        </div>
        {compare.length === 0
          ? <EmptyState icon="chart" title="Ajoute un premier produit">La courbe Google s’affiche ici.</EmptyState>
          : <>
            <div className="idea-chips">{compare.map((k) => <button key={k} className="idea-chip on" onClick={() => setCompare(compare.filter((x) => x !== k))} aria-label={`Retirer ${k}`}>{k} ×</button>)}</div>
            <div className="trend-embed"><iframe key={compare.join('|') + country} title="Comparaison Google Trends" src={trendsEmbed(compare, country)} loading="lazy" /></div>
            <a className="btn-link" href={trendsExplore(compare.join(','), country)} target="_blank" rel="noreferrer">Ouvrir sur Google Trends <Icon name="external" size={14} /></a>
          </>}
      </Panel>
    </div>
  );
}

const AD_PRESETS = ['ventilateur', 'montre', 'parfum', 'chaussures', 'robe', 'téléphone', 'écouteurs', 'crème', 'sac', 'mixeur', 'lampe solaire', 'perruque'];
const AD_TIPS = [
  ['Active depuis plus de 3 semaines', 'Le vendeur gagne de l’argent, sinon il l’aurait arrêtée.'],
  ['Plusieurs versions de la même pub', 'Il investit sur ce produit : la demande est là.'],
  ['Plusieurs boutiques sur le même produit', 'Démarque-toi par le prix, l’offre ou la livraison.'],
  ['Commentaires « prix ? », « dispo ? »', 'Signe d’intérêt réel des acheteurs.'],
];
function Pubs({ country }: { country: string }) {
  const [q, setQ] = useState('');
  const go = (term: string) => openExternal(metaAds(term, country));
  return (
    <>
      <Panel icon="target" title="Ce que les autres vendeurs mettent en pub"
        subtitle={`Bibliothèque publicitaire Facebook et Instagram, publique et gratuite, filtrée sur ${countryName(country)}.`}>
        <div className="add-row">
          <span className="search-in" style={{ maxWidth: 'none' }}><Icon name="search" size={18} />
            <input className="input" value={q} maxLength={60} placeholder="Produit à rechercher" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && q.trim()) go(q.trim()); }} /></span>
          <button className="btn btn-primary" onClick={() => q.trim() && go(q.trim())} disabled={!q.trim()}>Voir les pubs</button>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <span className="small muted">Idées :</span>
          <ChipList items={AD_PRESETS} onPick={go} max={12} />
        </div>
        <a className="btn-link" href={tiktokSearch(`${q || 'boutique'} ${countryName(country)}`)} target={linkTarget(tiktokSearch(''))} rel="noreferrer">Chercher aussi sur TikTok <Icon name="external" size={14} /></a>
      </Panel>
      <SectionTitle title="Comment repérer une pub qui marche" />
      <div className="tips">
        {AD_TIPS.map(([t, d], i) => <div key={t} className="tip"><span className="tip-n">{i + 1}</span><b>{t}</b><span>{d}</span></div>)}
      </div>
    </>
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
  if (!rows) return <EmptyState icon="search" title="Chargement…" />;
  return (
    <>
      <Panel icon="alert" title="Demandés, mais pas dans ta boutique" subtitle="Recherches des 30 derniers jours sans aucun résultat : ce sont des ventes possibles.">
        {missing.length === 0
          ? <EmptyState icon="check" title="Rien pour l’instant">Les recherches sans résultat apparaîtront ici.</EmptyState>
          : <ChipList tone="warn" items={missing.map((g) => g.query)} onPick={onIdea} max={30} />}
      </Panel>
      <Panel icon="search" title="Toutes les recherches de tes clients" subtitle="Chaque recherche de 3 lettres ou plus, sans nom ni numéro.">
        {grouped.length === 0 ? <EmptyState icon="search" title="Pas encore de recherches">Elles s’afficheront ici dès que tes clients utiliseront la recherche de la boutique.</EmptyState> : (
          <div className="tablewrap"><table className="t rt">
            <thead><tr><th>Recherche</th><th>Fois</th><th>Résultats</th><th></th></tr></thead>
            <tbody>{grouped.slice(0, 100).map((g) => (
              <tr key={g.query}><td className="head"><b>{g.query}</b></td><td data-label="Fois" className="tab">{g.searches}</td>
                <td data-label="Résultats">{g.results === 0 ? <span className="risk-badge r-high">aucun</span> : <span className="tab">{g.results}</span>}</td>
                <td className="acts"><button className="btn btn-ghost btn-sm" onClick={() => onIdea(g.query)}>Vérifier</button></td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Panel>
    </>
  );
}

const FEATS = ['Produits tendance du moment, par pays', 'Quoi vendre pour une fête ou une saison', 'Potentiel d’un produit avant d’acheter le stock', 'Idées de publicités qui vendent'];

export function IaTab({ country, preset }: { country: string; preset: { kind: string; topic: string } | null }) {
  const [sub, setSub] = useState<Sub | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [linked, setLinked] = useState<boolean | null>(null);
  const [list, setList] = useState<Analysis[]>([]);
  const [kind, setKind] = useState(preset?.kind ?? 'tendances');
  const [topic, setTopic] = useState(preset?.topic ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Analysis | null>(null);
  const load = useCallback(async () => {
    const [s, a, st] = await Promise.all([
      supabase.from('ia_subscription').select('*').eq('id', 1).maybeSingle(),
      supabase.from('ia_analyses').select('*').order('created_at', { ascending: false }).limit(50),
      supabase.rpc('ia_status'),
    ]);
    setSub(s.data as Sub | null); setList((a.data ?? []) as Analysis[]); setLinked(Boolean((st.data as { linked?: boolean } | null)?.linked)); setLoaded(true);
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
    setOpen(null);
    if (error) setErr(errorMessage(error)); else void load();
  }

  if (!loaded) return <EmptyState icon="spark" title="Chargement…" />;
  if (!active) return (
    <div className="paywall">
      <div className="paywall-main">
        <span className="ia-badge"><Icon name="spark" size={15} /> Option payante</span>
        <h2>L’analyse IA lit le web pour toi</h2>
        <p>Pose ta question (« quoi vendre pour la Tabaski ? », « ce produit va-t-il marcher ? »). L’IA cherche les signaux récents — boutiques, publicités, actualité, saison — et te rend un plan clair : produits, prix indicatifs, moment d’agir, sources à l’appui.</p>
        <Link className="btn btn-buy" to="/admin/abonnement">Voir les formules et m’abonner</Link>
      </div>
      <ul className="paywall-feats">{FEATS.map((f) => <li key={f}><Icon name="check" size={18} />{f}</li>)}</ul>
    </div>
  );
  return (
    <>
      <Panel icon="spark" title="Nouvelle analyse" subtitle={<>Pays : <b>{countryName(country)}</b> · 1 à 3 minutes · 1 crédit, rendu si l’analyse échoue</>}
        action={<span className="status-dot on">{sub!.credits} crédit{sub!.credits > 1 ? 's' : ''} · jusqu’au {new Date(sub!.period_end!).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span>}>
        {linked === false && <Note tone="warn">Le service IA n’est pas encore relié : <Link to="/admin/abonnement">Abonnement IA › Connexion</Link>.</Note>}
        <div className="fgrid c2">
          <label className="field"><span>Type d’analyse</span>
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
              {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select></label>
          <label className="field"><span>{kind === 'produit' ? 'Produit' : kind === 'periode' ? 'Période ou fête' : 'Précision (facultatif)'}</span>
            <input className="input" value={topic} maxLength={200} onChange={(e) => setTopic(e.target.value)}
              placeholder={kind === 'produit' ? 'ex. ventilateur rechargeable' : kind === 'periode' ? 'ex. Tabaski, rentrée' : 'ex. mode femme, électroménager'} /></label>
        </div>
        {err && <Note tone="ko">{err}</Note>}
        <div><button className="btn btn-primary" onClick={run} disabled={busy}><Icon name="spark" size={16} /> {busy ? 'Envoi…' : 'Lancer l’analyse'}</button></div>
      </Panel>
      <Panel icon="msg" title="Mes analyses" subtitle="Elles se mettent à jour toutes seules quand elles sont prêtes.">
        {list.length === 0 ? <EmptyState icon="spark" title="Aucune analyse">Lance ta première analyse ci-dessus.</EmptyState> : (
          <div className="alist">{list.map((a) => (
            <div key={a.id} className="arow">
              <span className="arow-ic"><Icon name={a.kind === 'pub' ? 'target' : a.kind === 'periode' ? 'calendar' : a.kind === 'produit' ? 'box' : 'up'} size={18} /></span>
              <div className="arow-body"><b>{KIND_LABEL[a.kind]}{a.topic ? ` · ${a.topic}` : ''}</b>
                <span>{countryName(a.country)} · {new Date(a.created_at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></div>
              <div className="arow-acts">
                {a.status === 'en_cours' && <span className="risk-badge r-mid">En cours…</span>}
                {a.status === 'erreur' && <span className="risk-badge r-high">Échec</span>}
                <button className={`btn btn-sm ${a.status === 'terminee' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setOpen(a)}>{a.status === 'terminee' ? 'Lire' : 'Détails'}</button>
              </div>
              {a.status === 'erreur' && <p className="arow-err">{a.error}</p>}
            </div>
          ))}</div>
        )}
      </Panel>
      {open && (
        <Modal label="Analyse IA" onClose={() => setOpen(null)} wide>
          <ModalHead icon="spark" title={`${KIND_LABEL[open.kind]}${open.topic ? ` · ${open.topic}` : ''}`}
            subtitle={`${countryName(open.country)} · ${new Date(open.created_at).toLocaleString('fr-FR')} · estimation à vérifier sur le terrain`} />
          {open.status === 'terminee' ? <RichText text={open.result} />
            : open.status === 'erreur' ? <Note tone="ko">{open.error}</Note>
            : <Note icon="clock">Analyse en cours : le résultat s’affichera ici automatiquement.</Note>}
          {open.sources.length > 0 && <details><summary className="btn-link">Sources ({open.sources.length})</summary>
            <ul className="small">{open.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.title || s.url}</a></li>)}</ul></details>}
          <ModalFoot>
            <DangerConfirm label="Supprimer" question={<>Supprimer définitivement cette analyse ? Le crédit utilisé n’est pas rendu.</>} onConfirm={() => remove(open)} />
            <button className="btn btn-ghost" onClick={() => setOpen(null)}>Fermer</button>
          </ModalFoot>
        </Modal>
      )}
    </>
  );
}
