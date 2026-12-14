import { PageHeader } from '../../components/kit';
import { useCallback, useEffect, useState } from 'react';
import { supabase, errorMessage } from '../../lib/supabase';
import { clientPushState, deviceId, enableClientPush, type ClientPush } from '../../lib/device';
import { Modal } from '../../components/ui';
import { shopName } from '../../lib/settings';

interface Tpl { on: boolean; title: string; body: string }
interface Config {
  nouveau: Tpl;
  arrivee: Tpl;
  promo: Tpl & { min_pct: number };
  fin_flash: Tpl & { hours: number };
  quiet: { on: boolean; start: number; end: number };
  max_per_day: number;
}
type Kind = 'nouveau' | 'arrivee' | 'promo' | 'fin_flash' | 'manuel' | 'test';
interface Notif {
  id: string; kind: Kind; title: string; body: string; url: string; status: 'en_attente' | 'envoi' | 'envoye' | 'annule' | 'echec';
  scheduled_for: string; created_at: string; sent_at: string | null; targeted: number; delivered: number;
}

const DEFAULT: Config = {
  nouveau: { on: true, title: `Nouveau chez ${shopName()}`, body: '{produit} vient d\'arriver à {prix}. Les premiers servis !' },
  arrivee: { on: true, title: 'Ta réservation est arrivée', body: '{produit} est disponible. On t\'appelle très vite pour la livraison.' },
  promo: { on: true, min_pct: 50, title: '−{reduction} % sur {produit}', body: 'Maintenant {prix} au lieu de {ancien_prix}. Qui tarde, perd !' },
  fin_flash: { on: false, hours: 2, title: 'Plus que {heures} h !', body: 'La vente flash sur {produit} se termine bientôt. Profites-en avant la fin.' },
  quiet: { on: true, start: 22, end: 8 },
  max_per_day: 3,
};

const KIND_LABEL: Record<Kind, string> = {
  nouveau: 'Nouveau produit', arrivee: 'Réservation arrivée', promo: 'Grosse promo', fin_flash: 'Fin de vente flash', manuel: 'Message manuel', test: 'Test',
};
const STATUS: Record<Notif['status'], { l: string; c: string }> = {
  en_attente: { l: 'Programmée', c: 'st-nouvelle' }, envoi: { l: 'En cours', c: 'st-en_route' }, envoye: { l: 'Envoyée', c: 'st-livree' },
  annule: { l: 'Annulée', c: 'st-annulee' }, echec: { l: 'Échec', c: 'st-echec' },
};
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const fmt = (d: string) => new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

function merge(raw: Partial<Config> | null | undefined): Config {
  const r = raw ?? {};
  return {
    nouveau: { ...DEFAULT.nouveau, ...r.nouveau },
    arrivee: { ...DEFAULT.arrivee, ...r.arrivee },
    promo: { ...DEFAULT.promo, ...r.promo },
    fin_flash: { ...DEFAULT.fin_flash, ...r.fin_flash },
    quiet: { ...DEFAULT.quiet, ...r.quiet },
    max_per_day: Number(r.max_per_day) || DEFAULT.max_per_day,
  };
}

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)}>
      <i />
    </button>
  );
}

function AlertCard({ title, help, tpl, onChange, children, vars }: {
  title: string; help: string; tpl: Tpl; onChange: (t: Tpl) => void; children?: React.ReactNode; vars: string;
}) {
  return (
    <div className={`card stack notif-card ${tpl.on ? '' : 'is-off'}`}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'nowrap' }}>
        <div><h3 style={{ margin: 0, fontSize: 16 }}>{title}</h3><p className="small muted" style={{ margin: '2px 0 0' }}>{help}</p></div>
        <Switch on={tpl.on} onChange={(on) => onChange({ ...tpl, on })} label={title} />
      </div>
      {tpl.on && (
        <>
          {children}
          <label className="field"><span>Titre</span><input className="input" maxLength={80} value={tpl.title} onChange={(e) => onChange({ ...tpl, title: e.target.value })} /></label>
          <label className="field"><span>Message</span><textarea className="input" rows={2} maxLength={200} value={tpl.body} onChange={(e) => onChange({ ...tpl, body: e.target.value })} />
            <small>Mots remplacés automatiquement : {vars}</small></label>
        </>
      )}
    </div>
  );
}

export function CustomerNotifs() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [list, setList] = useState<Notif[]>([]);
  const [push, setPush] = useState<ClientPush | null>(null);
  const [testMsg, setTestMsg] = useState<string | null>(null);
  const [manual, setManual] = useState({ title: '', body: '', url: '/', quiet: true });
  const [confirmManual, setConfirmManual] = useState(false);
  const [audience, setAudience] = useState<number | null>(null);
  const [editing, setEditing] = useState<Notif | null>(null);
  const [confirming, setConfirming] = useState<{ id: string; action: 'annuler' | 'supprimer' } | null>(null);

  const loadList = useCallback(async () => {
    const { data } = await supabase.from('customer_notifications').select('*').order('created_at', { ascending: false }).limit(60);
    setList((data ?? []) as Notif[]);
  }, []);

  useEffect(() => {
    supabase.from('settings').select('customer_notif').eq('id', 1).maybeSingle().then(({ data }) => setCfg(merge(data?.customer_notif as Partial<Config>)));
    void loadList();
    void clientPushState().then(setPush);
    supabase.rpc('device_stats').then(({ data }) => { if (data) setAudience((data as { push_on: number }).push_on); });
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void loadList(); }, 20_000);
    return () => window.clearInterval(t);
  }, [loadList]);

  if (!cfg) return <div className="card empty">Chargement…</div>;

  const set = (patch: Partial<Config>) => { setCfg({ ...cfg, ...patch }); setDirty(true); setSaved(null); };

  async function save() {
    setBusy(true); setErr(null);
    const { error } = await supabase.from('settings').update({ customer_notif: cfg }).eq('id', 1);
    setBusy(false);
    if (error) { setErr(errorMessage(error)); return; }
    setDirty(false); setSaved('Réglages enregistrés.');
  }

  async function test() {
    setTestMsg(null);
    try {
      let s = push;
      if (s !== 'on') { s = await enableClientPush(); setPush(s); }
      if (s !== 'on') {
        setTestMsg(s === 'denied' ? 'Les notifications sont bloquées sur cet appareil : autorise-les dans les réglages du navigateur.'
          : s === 'ios-install' ? 'Sur iPhone, installe d\'abord l\'application puis ouvre-la depuis son icône.'
          : 'Cet appareil ne peut pas recevoir de notifications.');
        return;
      }
      const tpl = cfg!.promo;
      const { error } = await supabase.rpc('send_customer_notification', {
        p_title: tpl.title.replace('{reduction}', '50').replace('{produit}', 'Produit test'),
        p_body: tpl.body.replace('{prix}', '5 000 F CFA').replace('{ancien_prix}', '10 000 F CFA').replace('{produit}', 'Produit test'),
        p_url: '/', p_device: deviceId(), p_respect_quiet: false,
      });
      if (error) throw error;
      setTestMsg('Test envoyé sur cet appareil. Il arrive dans quelques secondes.');
      setTimeout(loadList, 4000);
    } catch (e) {
      setTestMsg(errorMessage(e as { message: string }));
    }
  }

  async function sendManual() {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc('send_customer_notification', {
      p_title: manual.title, p_body: manual.body, p_url: manual.url || '/', p_device: null, p_respect_quiet: manual.quiet,
    });
    setBusy(false); setConfirmManual(false);
    if (error) { setErr(errorMessage(error)); return; }
    setManual({ title: '', body: '', url: '/', quiet: true });
    setSaved('Notification envoyée (ou programmée après les heures calmes).');
    setTimeout(loadList, 3000);
  }

  async function act(n: Notif, action: 'annuler' | 'supprimer') {
    const q = action === 'annuler'
      ? supabase.from('customer_notifications').update({ status: 'annule' }).eq('id', n.id)
      : supabase.from('customer_notifications').delete().eq('id', n.id);
    const { error } = await q;
    setConfirming(null);
    if (error) setErr(errorMessage(error)); else void loadList();
  }

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="card stack">
        <h2 style={{ margin: 0, fontSize: 18 }}>Notifications aux clients</h2>
        <p className="small muted" style={{ margin: 0 }}>
          Les clients qui ont accepté les alertes les reçoivent sur leur téléphone ou leur ordinateur, même l'application fermée.
          {audience !== null && <> Aujourd'hui, <b>{audience}</b> appareil{audience > 1 ? 's' : ''} accepte{audience > 1 ? 'nt' : ''} les alertes.</>}
        </p>
        <div className="row">
          <button className="btn btn-soft btn-sm" onClick={test}>Envoyer un test sur cet appareil</button>
        </div>
        {testMsg && <div className="alert">{testMsg}</div>}
      </div>

      <AlertCard title="Nouveau produit" help="Quand un produit est mis en ligne pour la première fois (avec photo et stock)."
        tpl={cfg.nouveau} onChange={(t) => set({ nouveau: t })} vars="{produit}, {prix}" />
      <AlertCard title="Réservation arrivée" help="Quand un produit « arrive bientôt » devient disponible : seuls ceux qui l'ont réservé sont prévenus."
        tpl={cfg.arrivee} onChange={(t) => set({ arrivee: t })} vars="{produit}, {prix}" />
      <AlertCard title="Grosse promo" help="Quand la réduction d'un produit atteint le seuil choisi (ex. une baisse de prix ou une nouvelle promo)."
        tpl={cfg.promo} onChange={(t) => set({ promo: { ...cfg.promo, ...t } })} vars="{produit}, {prix}, {ancien_prix}, {reduction}">
        <label className="field"><span>Réduction minimale</span>
          <div className="row" style={{ alignItems: 'center' }}>
            <input className="input" type="number" min={5} max={95} step={5} style={{ width: 100 }} value={cfg.promo.min_pct}
              onChange={(e) => set({ promo: { ...cfg.promo, min_pct: Math.min(95, Math.max(5, Number(e.target.value) || 50)) } })} />
            <span>% ou plus</span>
          </div>
        </label>
      </AlertCard>
      <AlertCard title="Fin de vente flash" help="Un rappel avant la fin d'une vente flash, pour les produits encore en stock."
        tpl={cfg.fin_flash} onChange={(t) => set({ fin_flash: { ...cfg.fin_flash, ...t } })} vars="{produit}, {prix}, {heures}">
        <label className="field"><span>Prévenir</span>
          <div className="row" style={{ alignItems: 'center' }}>
            <input className="input" type="number" min={1} max={48} style={{ width: 100 }} value={cfg.fin_flash.hours}
              onChange={(e) => set({ fin_flash: { ...cfg.fin_flash, hours: Math.min(48, Math.max(1, Number(e.target.value) || 2)) } })} />
            <span>heure(s) avant la fin</span>
          </div>
        </label>
      </AlertCard>

      <div className="card stack">
        <h3 style={{ margin: 0, fontSize: 16 }}>Pour ne pas déranger</h3>
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <span>Heures calmes : rien n'est envoyé la nuit, les alertes partent le matin</span>
          <Switch on={cfg.quiet.on} onChange={(on) => set({ quiet: { ...cfg.quiet, on } })} label="Heures calmes" />
        </div>
        {cfg.quiet.on && (
          <div className="row" style={{ alignItems: 'center' }}>
            <span>De</span>
            <select className="input" style={{ width: 96 }} value={cfg.quiet.start} onChange={(e) => set({ quiet: { ...cfg.quiet, start: Number(e.target.value) } })}>
              {HOURS.map((h) => <option key={h} value={h}>{h} h</option>)}
            </select>
            <span>à</span>
            <select className="input" style={{ width: 96 }} value={cfg.quiet.end} onChange={(e) => set({ quiet: { ...cfg.quiet, end: Number(e.target.value) } })}>
              {HOURS.map((h) => <option key={h} value={h}>{h} h</option>)}
            </select>
          </div>
        )}
        <label className="field"><span>Maximum par jour et par appareil</span>
          <div className="row" style={{ alignItems: 'center' }}>
            <input className="input" type="number" min={1} max={20} style={{ width: 100 }} value={cfg.max_per_day}
              onChange={(e) => set({ max_per_day: Math.min(20, Math.max(1, Number(e.target.value) || 3)) })} />
            <span>alerte(s). Les réservations arrivées ne comptent pas.</span>
          </div>
        </label>
      </div>

      {err && <div className="alert alert-ko">{err}</div>}
      {saved && <div className="alert alert-ok">{saved}</div>}
      <button className="btn btn-primary btn-block" onClick={save} disabled={busy || !dirty}>{busy ? 'Enregistrement…' : dirty ? 'Enregistrer les réglages' : 'Réglages à jour'}</button>

      <div className="card stack">
        <h3 style={{ margin: 0, fontSize: 16 }}>Envoyer un message à tous</h3>
        <p className="small muted" style={{ margin: 0 }}>Pour une annonce spéciale : arrivage, événement, jour de fête…</p>
        <label className="field"><span>Titre</span><input className="input" maxLength={80} value={manual.title} onChange={(e) => setManual({ ...manual, title: e.target.value })} placeholder="Ex. Tabaski : −30 % sur tout" /></label>
        <label className="field"><span>Message</span><textarea className="input" rows={2} maxLength={200} value={manual.body} onChange={(e) => setManual({ ...manual, body: e.target.value })} /></label>
        <label className="field"><span>Page ouverte quand on touche l'alerte</span><input className="input" value={manual.url} onChange={(e) => setManual({ ...manual, url: e.target.value })} placeholder="/ ou /p/nom-du-produit" /></label>
        <label className="row" style={{ alignItems: 'center', gap: 8 }}><input type="checkbox" checked={manual.quiet} onChange={(e) => setManual({ ...manual, quiet: e.target.checked })} /> Respecter les heures calmes</label>
        {!confirmManual
          ? <button className="btn btn-soft" disabled={!manual.title.trim() || !manual.body.trim()} onClick={() => setConfirmManual(true)}>Envoyer</button>
          : <div className="alert stack">
              <span>Envoyer « {manual.title} » à {audience ?? 'tous les'} appareil{audience === 1 ? '' : 's'} ?</span>
              <div className="row"><button className="btn btn-primary btn-sm" disabled={busy} onClick={sendManual}>Oui, envoyer</button><button className="btn btn-ghost btn-sm" onClick={() => setConfirmManual(false)}>Non</button></div>
            </div>}
      </div>

      <div className="card stack">
        <h3 style={{ margin: 0, fontSize: 16 }}>Historique</h3>
        {list.length === 0 ? <p className="small muted">Aucune notification pour le moment.</p> : list.map((n) => (
          <div key={n.id} className="notif-log">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span className="small muted">{KIND_LABEL[n.kind]} · {n.status === 'en_attente' ? `prévue ${fmt(n.scheduled_for)}` : fmt(n.sent_at ?? n.created_at)}</span>
              <span className={`pill ${STATUS[n.status].c}`}>{STATUS[n.status].l}</span>
            </div>
            <b>{n.title}</b>
            <span className="small">{n.body}</span>
            {(n.status === 'envoye' || n.status === 'echec') && <span className="small muted">Reçue par {n.delivered} appareil{n.delivered > 1 ? 's' : ''} sur {n.targeted}</span>}
            {confirming?.id === n.id ? (
              <div className="alert alert-ko stack">
                <span>{confirming.action === 'annuler' ? 'Annuler cet envoi programmé ?' : 'Supprimer cette notification de l\'historique ?'}</span>
                <div className="row"><button className="btn btn-ko btn-sm" onClick={() => act(n, confirming.action)}>Oui</button><button className="btn btn-ghost btn-sm" onClick={() => setConfirming(null)}>Non</button></div>
              </div>
            ) : (
              <div className="row">
                {n.status === 'en_attente' && <button className="btn btn-ghost btn-sm" onClick={() => setEditing(n)}>Modifier</button>}
                {n.status === 'en_attente' && <button className="btn btn-ghost btn-sm" onClick={() => setConfirming({ id: n.id, action: 'annuler' })}>Annuler l'envoi</button>}
                {n.status !== 'envoi' && <button className="btn btn-ghost btn-sm" onClick={() => setConfirming({ id: n.id, action: 'supprimer' })}>Supprimer</button>}
              </div>
            )}
          </div>
        ))}
      </div>

      {editing && <EditNotif n={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void loadList(); }} />}
    </div>
  );
}

function EditNotif({ n, onClose, onSaved }: { n: Notif; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(n.title);
  const [body, setBody] = useState(n.body);
  const local = new Date(new Date(n.scheduled_for).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const [when, setWhen] = useState(local);
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    const { error } = await supabase.from('customer_notifications').update({ title: title.trim(), body: body.trim(), scheduled_for: new Date(when).toISOString() }).eq('id', n.id);
    if (error) setErr(errorMessage(error)); else onSaved();
  }
  return (
    <Modal label="Modifier la notification" onClose={onClose}>
      <h2>Modifier la notification</h2>
      <label className="field"><span>Titre</span><input className="input" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="field"><span>Message</span><textarea className="input" rows={3} maxLength={200} value={body} onChange={(e) => setBody(e.target.value)} /></label>
      <label className="field"><span>Envoyer le</span><input className="input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
      {err && <div className="alert alert-ko">{err}</div>}
      <button className="btn btn-primary btn-block" disabled={!title.trim() || !body.trim()} onClick={save}>Enregistrer</button>
      <button className="btn btn-ghost btn-block" onClick={onClose}>Annuler</button>
    </Modal>
  );
}

/** Page Réglages › Notifications clients */
export default function NotifsPage() {
  return (
    <>
      <PageHeader icon="bell" title="Notifications clients" subtitle="Les messages envoyés aux clients qui ont installé l’application." />
      <CustomerNotifs />
    </>
  );
}
