import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { supabase, errorMessage, type Order, type Profile, type Role, type Zone } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { ALL_DASH, DASH_BLOCKS, DASH_GROUPS, isPending, PERMS, ROLE_LABEL, ROLE_PRESET, type Perm } from '../../lib/perms';
import { fcfa, normalizePhone, phone as fmtPhone, publicOrigin, startOfToday, waLink } from '../../lib/format';
import { loadSettings, useSettings } from '../../lib/settings';
import { Icon, Modal } from '../../components/ui';
import { CustomerNotifs } from './CustomerNotifs';
import { useLiveRefresh } from '../../lib/useLiveRefresh';

interface Invitation {
  token: string; role: Role; full_name: string; permissions: string[]; zone_ids: string[];
  created_at: string; expires_at: string; used_at: string | null; used_by: string | null;
}

type Tab = 'membres' | 'invitations' | 'boutique' | 'notifications' | 'guide';
const TABS: { k: Tab; l: string }[] = [
  { k: 'membres', l: 'Membres' }, { k: 'invitations', l: 'Invitations' },
  { k: 'boutique', l: 'Boutique' }, { k: 'notifications', l: 'Notifications clients' }, { k: 'guide', l: 'Comment inviter' },
];

const inviteUrl = (token: string) => `${publicOrigin()}/rejoindre/${token}`;

/** Espace de travail : l'équipe, ses droits, les invitations et les réglages de la boutique */
export default function Team() {
  const { profile: me } = useAuth();
  const [tab, setTab] = useState<Tab>('membres');
  const [team, setTeam] = useState<Profile[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [invites, setInvites] = useState<Invitation[]>([]);
  const [today, setToday] = useState<Order[]>([]);
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<Profile | null>(null);
  const [removing, setRemoving] = useState<Profile | null>(null);
  const [showRemoved, setShowRemoved] = useState(false);
  const [teamErr, setTeamErr] = useState<string | null>(null);

  const loadTeam = () => supabase.from('profiles').select('*').order('created_at').then(({ data }) => setTeam((data ?? []) as Profile[]));
  const loadInvites = () => supabase.from('invitations').select('*').order('created_at', { ascending: false }).limit(100)
    .then(({ data }) => setInvites((data ?? []) as Invitation[]));
  const loadAll = () => {
    loadTeam(); loadInvites();
    supabase.from('zones').select('*').order('sort_order').then(({ data }) => setZones((data ?? []) as Zone[]));
    supabase.from('orders').select('*').gte('updated_at', startOfToday()).then(({ data }) => setToday((data ?? []) as Order[]));
  };
  useEffect(loadAll, []); // eslint-disable-line react-hooks/exhaustive-deps
  // nouvelle demande d'accès, invitation utilisée, activité du jour : visibles sans recharger la page
  useLiveRefresh(loadAll, { tables: ['profiles', 'invitations', 'orders'] });

  const zoneNames = (ids: string[]) => ids.map((id) => zones.find((z) => z.id === id)?.name).filter(Boolean).join(', ');
  const nameOf = (id: string | null) => team.find((p) => p.id === id)?.full_name ?? '—';
  const owner = team.find((p) => p.is_owner);
  const requests = team.filter((p) => !p.is_owner && isPending(p) && p.active);
  const others = team.filter((p) => !p.is_owner && !p.removed_at && !(isPending(p) && p.active));
  const removed = team.filter((p) => !p.is_owner && p.removed_at);
  async function restore(p: Profile) {
    setTeamErr(null);
    const { error } = await supabase.rpc('restore_member', { p_member: p.id });
    if (error) setTeamErr(errorMessage(error)); else loadTeam();
  }
  const [reviewing, setReviewing] = useState<Profile | null>(null);
  const pending = invites.filter((i) => !i.used_at && new Date(i.expires_at) > new Date());
  // les liens ne durent que 15 minutes : on rafraîchit l'affichage chaque minute
  const [, tick] = useState(0);
  useEffect(() => { const id = window.setInterval(() => tick((n) => n + 1), 60000); return () => window.clearInterval(id); }, []);
  const activity = useMemo(() => {
    const m = new Map<string, { confirmed: number; delivered: number; cash: number; fees: number; unpaid: number }>();
    const get = (id: string) => { if (!m.has(id)) m.set(id, { confirmed: 0, delivered: 0, cash: 0, fees: 0, unpaid: 0 }); return m.get(id)!; };
    today.forEach((o) => {
      if (o.agent_id && o.confirmed_at && o.confirmed_at >= startOfToday()) get(o.agent_id).confirmed++;
      if (o.driver_id && o.status === 'livree' && o.delivered_at && o.delivered_at >= startOfToday()) {
        const a = get(o.driver_id); a.delivered++; a.cash += o.total; a.fees += o.delivery_fee;
        if (!o.driver_fee_paid_at) a.unpaid += o.delivery_fee;
      }
    });
    return m;
  }, [today]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Espace de travail</h1>
          <p className="muted small">{others.filter((p) => p.active && !isPending(p)).length + 1} membre{others.length ? 's' : ''} actif{others.length ? 's' : ''} · {pending.length} invitation{pending.length > 1 ? 's' : ''} en cours{requests.length > 0 ? ` · ${requests.length} accès à valider` : ''}</p>
        </div>
        <button className="btn btn-buy btn-sm" onClick={() => setInviting(true)}><Icon name="plus" /> Inviter quelqu'un</button>
      </div>

      <div className="segmented seo-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.k} role="tab" aria-selected={tab === t.k} className={tab === t.k ? 'on' : ''} onClick={() => setTab(t.k)}>
            {t.l}{t.k === 'invitations' && pending.length > 0 && <span className="count">{pending.length}</span>}{t.k === 'membres' && requests.length > 0 && <span className="count">{requests.length}</span>}
          </button>
        ))}
      </div>

      {tab === 'membres' && requests.length > 0 && (
        <section className="requests" aria-label="Demandes d'accès à valider">
          <h2 style={{ fontSize: 17 }}><Icon name="shield" size={18} /> {requests.length === 1 ? 'Une personne attend' : `${requests.length} personnes attendent`} ta validation</h2>
          <p className="small muted">Ces comptes ont été créés avec un lien d'invitation. Ils n'ont accès à rien tant que tu n'as pas validé. Vérifie que c'est bien la bonne personne avant d'accepter.</p>
          <div className="cards">
            {requests.map((p) => (
              <article key={p.id} className="member request">
                <div className="mtop">
                  <span className="avatar">{(p.full_name || '?').slice(0, 1).toUpperCase()}</span>
                  <div className="mid">
                    <b>{p.full_name || '—'}</b>
                    <span className="small muted">{ROLE_LABEL[p.role]}{p.phone ? ` · ${fmtPhone(p.phone)}` : ''} · inscrit le {new Date(p.created_at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                  <span className="pill st-a_rappeler">À valider</span>
                </div>
                {p.invited_as && p.invited_as.trim().toLowerCase() !== p.full_name.trim().toLowerCase() && (
                  <div className="alert alert-warn small">Invitation créée pour « <b>{p.invited_as}</b> », mais le compte s'appelle « <b>{p.full_name}</b> ». Vérifie avant de valider.</div>
                )}
                <div className="row">
                  <button className="btn btn-ok btn-sm" onClick={() => setReviewing(p)}><Icon name="check" size={16} /> Vérifier et valider</button>
                  {p.phone && <a className="btn btn-soft btn-sm" href={`tel:${p.phone}`}><Icon name="phone" size={16} /> Appeler</a>}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {tab === 'membres' && (
        <div className="cards">
          {owner && (
            <article className="member owner">
              <div className="mtop">
                <span className="avatar">{owner.full_name.slice(0, 1).toUpperCase()}</span>
                <div className="mid">
                  <b>{owner.full_name}{owner.id === me?.id && <span className="muted small"> (toi)</span>}</b>
                  <span className="small muted">Administrateur principal</span>
                </div>
                <span className="pill st-confirmee"><Icon name="shield" size={14} /> Protégé</span>
              </div>
              <p className="small muted">Tous les droits. Ce compte ne peut être ni supprimé, ni désactivé, ni limité.</p>
            </article>
          )}
          {others.map((p) => {
            const a = activity.get(p.id);
            return (
              <article key={p.id} className={`member ${p.active ? '' : 'off'}`}>
                <div className="mtop">
                  <span className="avatar">{(p.full_name || '?').slice(0, 1).toUpperCase()}</span>
                  <div className="mid">
                    <b>{p.full_name || '—'}{p.id === me?.id && <span className="muted small"> (toi)</span>}</b>
                    <span className="small muted">{ROLE_LABEL[p.role]}{p.phone ? ` · ${fmtPhone(p.phone)}` : ''}</span>
                  </div>
                  {p.active ? <span className="pill st-livree">Actif</span> : isPending(p) ? <span className="pill st-annulee">Refusé</span> : <span className="pill st-annulee">Retiré</span>}
                </div>
                <div className="chips">
                  {PERMS.filter((x) => p.permissions.includes(x.key)).map((x) => <span key={x.key}>{x.label}</span>)}
                  {p.permissions.length === 0 && <span className="bad">Aucun droit</span>}
                </div>
                {p.permissions.includes('livraison') && (
                  <p className="small"><span className="muted">Zones : </span>{zoneNames(p.zone_ids) || <span style={{ color: 'var(--ko)' }}>aucune (livraisons attribuées à la main)</span>}</p>
                )}
                {a && (
                  <p className="small today">Aujourd'hui : {a.confirmed > 0 && <b>{a.confirmed} confirmée{a.confirmed > 1 ? 's' : ''}</b>}
                    {a.delivered > 0 && <b>{a.delivered} livrée{a.delivered > 1 ? 's' : ''} · {fcfa(a.cash)} encaissés · {fcfa(a.fees)} de frais livreur ({fcfa(a.unpaid)} à verser)</b>}</p>
                )}
                <div className="row">
                  <button className="btn btn-ghost btn-sm" onClick={() => setEditing(p)}>Modifier les droits</button>
                  {p.phone && <a className="btn btn-soft btn-sm" href={waLink(p.phone)} target="_blank" rel="noreferrer"><Icon name="wa" size={16} /> WhatsApp</a>}
                  {p.id !== me?.id && <button className="btn btn-ko btn-sm" onClick={() => setRemoving(p)}>Supprimer ce membre</button>}
                </div>
              </article>
            );
          })}
          {removed.length > 0 && (
            <article className="member" style={{ gridColumn: '1 / -1' }}>
              <button type="button" className="btn btn-ghost btn-sm" style={{ justifySelf: 'start' }} onClick={() => setShowRemoved(!showRemoved)}>
                {showRemoved ? 'Masquer' : 'Voir'} les membres supprimés ({removed.length})
              </button>
              {teamErr && <div className="alert alert-ko">{teamErr}</div>}
              {showRemoved && removed.map((p) => (
                <div key={p.id} className="row small" style={{ justifyContent: 'space-between' }}>
                  <span><b>{p.full_name || '—'}</b> · {ROLE_LABEL[p.role]} · supprimé le {new Date(p.removed_at!).toLocaleDateString('fr-FR')}</span>
                  <button className="btn btn-soft btn-sm" onClick={() => restore(p)}>Réintégrer</button>
                </div>
              ))}
            </article>
          )}
          {others.length === 0 && (
            <article className="member" style={{ justifyItems: 'start' }}>
              <b style={{ fontFamily: 'var(--display)', color: 'var(--violet)' }}>Pas encore de membre</b>
              <p className="small muted">Invite un téléconseiller ou un livreur pour commencer.</p>
              <button className="btn btn-primary btn-sm" onClick={() => setInviting(true)}>Inviter quelqu'un</button>
            </article>
          )}
        </div>
      )}

      {tab === 'invitations' && (
        <InvitationsList invites={invites} nameOf={nameOf} zones={zones} isOwner={Boolean(me?.is_owner)} onChange={loadInvites} onNew={() => setInviting(true)} />
      )}

      {tab === 'boutique' && <ShopSettings />}
      {tab === 'notifications' && <CustomerNotifs />}

      {tab === 'guide' && (
        <div className="card stack guide">
          <h2 style={{ fontSize: 20 }}>Inviter un collaborateur en 5 étapes</h2>
          <ol>
            <li><b>Clique sur « Inviter quelqu'un ».</b> Écris son nom et choisis son rôle : Téléconseiller, Livreur ou Administrateur.</li>
            <li><b>Ajuste ses droits.</b> Coche ce qu'il peut voir et faire. Pour un livreur, choisis ses quartiers : il recevra automatiquement les commandes confirmées de ces zones.</li>
            <li><b>Envoie le lien par WhatsApp.</b> Il est valable <b>15 minutes</b> et ne sert qu'une seule fois : envoie-le quand la personne est prête. Tu le retrouves dans l'onglet « Invitations ».</li>
            <li><b>La personne ouvre le lien sur son téléphone,</b> écrit son nom, son e-mail et un mot de passe, puis ajoute l'application à son écran d'accueil et autorise les notifications.</li>
            <li><b>Tu valides son accès.</b> Tu reçois une notification « Nouvelle demande d'accès ». Dans « Membres », vérifie son nom et son numéro, ajuste ses droits, puis clique « Valider l'accès ». Avant ça, il ne voit rien.</li>
          </ol>
          <div className="alert alert-warn">Pour retirer quelqu'un : bouton rouge « Supprimer ce membre » sur sa fiche. Il perd tous ses accès et il est déconnecté tout de suite de ses appareils ; son nom reste sur l'historique des commandes. Pour une pause, « Modifier les droits » puis décoche « Accès actif ». Ton compte d'administrateur principal, lui, ne peut jamais être retiré.</div>
          <h3 style={{ fontSize: 16 }}>Les droits disponibles</h3>
          <div className="cards">
            {PERMS.map((x) => <div key={x.key} className="member"><b style={{ color: 'var(--violet)' }}>{x.label}</b><span className="small muted">{x.help}</span></div>)}
          </div>
        </div>
      )}

      {removing && <RemoveMember p={removing} onClose={() => setRemoving(null)} onDone={() => { setRemoving(null); loadTeam(); }} />}
      {inviting && <Invite zones={zones} isOwner={Boolean(me?.is_owner)} onClose={() => { setInviting(false); loadInvites(); }} />}
      {reviewing && <ReviewMember p={reviewing} zones={zones} isOwner={Boolean(me?.is_owner)} onClose={() => setReviewing(null)} onDone={() => { setReviewing(null); loadTeam(); }} />}
      {editing && <EditMember p={editing} zones={zones} isOwner={Boolean(me?.is_owner)} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); loadTeam(); }} />}
    </>
  );
}

function InvitationsList({ invites, nameOf, zones, isOwner, onChange, onNew }: { invites: Invitation[]; nameOf: (id: string | null) => string; zones: Zone[]; isOwner: boolean; onChange: () => void; onNew: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [editing, setEditing] = useState<Invitation | null>(null);
  const now = new Date();
  async function revoke(token: string) {
    const { error } = await supabase.from('invitations').delete().eq('token', token);
    setConfirming(null);
    if (error) setErr(errorMessage(error)); else onChange();
  }
  const ask = (i: Invitation, label: string) => confirming === i.token ? (
    <div className="alert alert-ko stack" style={{ width: '100%' }}>
      <span>{label}</span>
      <div className="row"><button className="btn btn-ko btn-sm" onClick={() => revoke(i.token)}>Oui, supprimer</button><button className="btn btn-ghost btn-sm" onClick={() => setConfirming(null)}>Non</button></div>
    </div>
  ) : null;
  if (invites.length === 0) {
    return <div className="card empty"><b>Aucune invitation</b><button className="btn btn-primary btn-sm" onClick={onNew}>Inviter quelqu'un</button></div>;
  }
  return (
    <div className="cards">
      {err && <div className="alert alert-ko">{err}</div>}
      {invites.map((i) => {
        const used = Boolean(i.used_at);
        const expired = !used && new Date(i.expires_at) < now;
        return (
          <article key={i.token} className={`member ${used || expired ? 'off' : ''}`}>
            <div className="mtop">
              <div className="mid">
                <b>{i.full_name || 'Sans nom'}</b>
                <span className="small muted">{ROLE_LABEL[i.role]} · créée le {new Date(i.created_at).toLocaleDateString('fr-FR')}</span>
              </div>
              {used ? <span className="pill st-livree">Acceptée</span> : expired ? <span className="pill st-annulee">Expirée</span> : <span className="pill st-nouvelle">En attente</span>}
            </div>
            <div className="chips">{PERMS.filter((x) => i.permissions.includes(x.key)).map((x) => <span key={x.key}>{x.label}</span>)}</div>
            {used && <p className="small muted">Utilisée par {nameOf(i.used_by)} le {new Date(i.used_at!).toLocaleDateString('fr-FR')}</p>}
            {(used || expired) && (confirming === i.token ? ask(i, "Supprimer cette invitation de la liste ? Le membre déjà inscrit n'est pas touché.")
              : <button className="btn btn-ghost btn-sm" style={{ justifySelf: 'start' }} onClick={() => setConfirming(i.token)}>Supprimer de la liste</button>)}
            {!used && !expired && (
              <>
                <p className="small muted">Expire à {new Date(i.expires_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} (dans {Math.max(1, Math.ceil((new Date(i.expires_at).getTime() - now.getTime()) / 60000))} min)</p>
                <div className="row">
                  <button className="btn btn-soft btn-sm" onClick={async () => { try { await navigator.clipboard.writeText(inviteUrl(i.token)); setCopied(i.token); } catch { /* */ } }}><Icon name="copy" size={16} /> {copied === i.token ? 'Copié' : 'Copier le lien'}</button>
                  <a className="btn btn-ok btn-sm" href={`https://wa.me/?text=${encodeURIComponent(`Bienvenue dans l'équipe Yéex Ñàkk ! Crée ton accès ici : ${inviteUrl(i.token)}`)}`} target="_blank" rel="noreferrer"><Icon name="wa" size={16} /> WhatsApp</a>
                  <button className="btn btn-ghost btn-sm" onClick={() => setEditing(i)}>Modifier</button>
                  <button className="btn btn-ko btn-sm" onClick={() => setConfirming(i.token)}>Supprimer l'invitation</button>
                </div>
                {ask(i, 'Supprimer cette invitation ? Le lien ne marchera plus.')}
              </>
            )}
          </article>
        );
      })}
      {editing && <EditInvitation inv={editing} zones={zones} isOwner={isOwner} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChange(); }} />}
    </div>
  );
}

function EditInvitation({ inv, zones, isOwner, onClose, onSaved }: { inv: Invitation; zones: Zone[]; isOwner: boolean; onClose: () => void; onSaved: () => void }) {
  const [role, setRole] = useState<Role>(inv.role);
  const [perms, setPerms] = useState<Perm[]>(inv.permissions as Perm[]);
  const [name, setName] = useState(inv.full_name);
  const [zoneIds, setZoneIds] = useState<string[]>(inv.zone_ids ?? []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    setBusy(true); setErr(null);
    const { error } = await supabase.from('invitations').update({ role, full_name: name.trim(), permissions: perms, zone_ids: perms.includes('livraison') ? zoneIds : [] }).eq('token', inv.token);
    setBusy(false);
    if (error) { setErr(errorMessage(error)); return; }
    onSaved();
  }
  return (
    <Modal label="Modifier l'invitation" onClose={onClose} wide>
      <h2>Modifier l'invitation</h2>
      <p className="small muted">Le lien reste le même et expire toujours à la même heure.</p>
      <label className="field"><span>Nom de la personne</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <RightsEditor role={role} setRole={setRole} perms={perms} setPerms={setPerms} isOwner={isOwner} />
      {perms.includes('livraison') && <div className="field"><span>Zones de livraison</span><ZonePicker zones={zones} value={zoneIds} onChange={setZoneIds} /></div>}
      {err && <div className="alert alert-ko">{err}</div>}
      <button className="btn btn-primary btn-block" onClick={save} disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
      <button className="btn btn-ghost btn-block" onClick={onClose}>Annuler</button>
    </Modal>
  );
}

function ShopSettings() {
  const s = useSettings();
  const [name, setName] = useState(s.shop_name);
  const [wa, setWa] = useState(s.whatsapp ?? '');
  const [hours, setHours] = useState(s.call_hours);
  const [promise, setPromise] = useState(s.delivery_promise);
  const [callPhone, setCallPhone] = useState(s.call_phone ?? '');
  const [address, setAddress] = useState(s.address);
  const [fb, setFb] = useState(s.facebook_url ?? '');
  const [tk, setTk] = useState(s.tiktok_url ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  useEffect(() => { setName(s.shop_name); setWa(s.whatsapp ?? ''); setHours(s.call_hours); setPromise(s.delivery_promise); setCallPhone(s.call_phone ?? ''); setAddress(s.address); setFb(s.facebook_url ?? ''); setTk(s.tiktok_url ?? ''); }, [s]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    const w = wa.trim() ? normalizePhone(wa) : null;
    if (wa.trim() && !w) { setMsg({ ok: false, t: 'Numéro WhatsApp sénégalais attendu : 77 123 45 67.' }); return; }
    const c = callPhone.trim() ? normalizePhone(callPhone) : null;
    if (callPhone.trim() && !c) { setMsg({ ok: false, t: 'Numéro à appeler : numéro sénégalais attendu, ex. 77 123 45 67.' }); return; }
    const url = (v: string) => { const x = v.trim(); return !x ? null : /^https?:\/\//i.test(x) ? x : `https://${x}`; };
    const { error } = await supabase.from('settings').update({ shop_name: name.trim(), whatsapp: w, call_hours: hours.trim(), delivery_promise: promise.trim(),
      call_phone: c, address: address.trim(), facebook_url: url(fb), tiktok_url: url(tk) }).eq('id', 1);
    if (error) { setMsg({ ok: false, t: errorMessage(error) }); return; }
    await loadSettings(true);
    setMsg({ ok: true, t: 'Enregistré. La boutique affiche déjà ces informations.' });
  }

  return (
    <form className="card stack" onSubmit={save} style={{ maxWidth: 640 }}>
      <h2 style={{ fontSize: 20 }}>Informations de la boutique</h2>
      <label className="field"><span>Nom de la boutique</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="field"><span>Numéro WhatsApp de la boutique</span>
        <input className="input" value={wa} onChange={(e) => setWa(e.target.value)} inputMode="tel" placeholder="77 123 45 67" />
        <small>Affiché sur la boutique et après chaque commande pour que le client t'écrive.</small>
      </label>
      <label className="field"><span>Numéro à appeler (service client)</span>
        <input className="input" value={callPhone} onChange={(e) => setCallPhone(e.target.value)} inputMode="tel" placeholder="Laisse vide pour utiliser le numéro WhatsApp" />
        <small>Affiché en bas de la boutique : « Besoin d'aide ? Appelle-nous ».</small>
      </label>
      <label className="field"><span>Adresse ou zone couverte</span><input className="input" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Dakar, Sénégal" /></label>
      <label className="field"><span>Page Facebook (facultatif)</span><input className="input" value={fb} onChange={(e) => setFb(e.target.value)} placeholder="facebook.com/yeexnakk" /></label>
      <label className="field"><span>Compte TikTok (facultatif)</span><input className="input" value={tk} onChange={(e) => setTk(e.target.value)} placeholder="tiktok.com/@yeexnakk" /></label>
      <label className="field"><span>Horaires d'appel</span><input className="input" value={hours} onChange={(e) => setHours(e.target.value)} /></label>
      <label className="field"><span>Promesse de livraison</span><input className="input" value={promise} onChange={(e) => setPromise(e.target.value)} /></label>
      {msg && <div className={`alert ${msg.ok ? 'alert-ok' : 'alert-ko'}`}>{msg.t}</div>}
      <button className="btn btn-primary">Enregistrer</button>
    </form>
  );
}

function ZonePicker({ zones, value, onChange }: { zones: Zone[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="filters">
      {zones.map((z) => {
        const on = value.includes(z.id);
        return <button key={z.id} type="button" className={`chip ${on ? 'on' : ''}`} onClick={() => onChange(on ? value.filter((x) => x !== z.id) : [...value, z.id])}>{z.name}</button>;
      })}
    </div>
  );
}

/** Rôle (modèle de droits) + droits cochés un par un */
function RightsEditor({ role, setRole, perms, setPerms, isOwner }: {
  role: Role; setRole: (r: Role) => void; perms: Perm[]; setPerms: (p: Perm[]) => void; isOwner: boolean;
}) {
  return (
    <>
      <div className="field"><span>Rôle</span>
        <div className="filters">
          {(['agent', 'livreur', 'admin'] as Role[]).map((r) => (
            <button key={r} type="button" className={`chip ${role === r ? 'on' : ''}`} onClick={() => { setRole(r); setPerms(ROLE_PRESET[r]); }}>{ROLE_LABEL[r]}</button>
          ))}
        </div>
        <small>Le rôle coche les droits habituels. Ajuste-les ensuite si besoin.</small>
      </div>
      <div className="field"><span>Ce qu'il peut voir et faire</span>
        <div className="rights">
          {PERMS.map((x) => {
            const locked = x.key === 'equipe' && !isOwner;
            const on = perms.includes(x.key);
            const toggle = (checked: boolean) => {
              if (x.key === 'tableau_de_bord') {
                // ouvrir le tableau de bord ne donne aucun bloc : on choisit ensuite case par case
                setPerms(checked ? [...perms, x.key] : perms.filter((k) => k !== x.key && !ALL_DASH.includes(k as never)));
              } else setPerms(checked ? [...perms, x.key] : perms.filter((k) => k !== x.key));
            };
            return (
              <div key={x.key} className={x.key === 'tableau_de_bord' && on ? 'right-group' : undefined}>
                <label className={`right ${on ? 'on' : ''} ${locked ? 'locked' : ''}`}>
                  <input type="checkbox" checked={on} disabled={locked} onChange={(e) => toggle(e.target.checked)} />
                  <span><b>{x.label}</b><br /><span className="small muted">{x.key === 'tableau_de_bord' ? 'Ouvre la page du tableau de bord. Choisis ensuite, bloc par bloc, ce qu’il peut y voir.' : x.help}</span></span>
                </label>
                {x.key === 'tableau_de_bord' && on && (
                  <div className="subrights" role="group" aria-label="Blocs visibles du tableau de bord">
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <span className="small"><b>Ce qu'il voit dans le tableau de bord</b></span>
                      <span className="row" style={{ gap: 6 }}>
                        <button type="button" className="btn btn-soft btn-sm" onClick={() => setPerms([...new Set([...perms, ...ALL_DASH])])}>Tout</button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPerms(perms.filter((k) => !ALL_DASH.includes(k as never)))}>Rien</button>
                      </span>
                    </div>
                    {DASH_GROUPS.map((g) => {
                      const blocks = DASH_BLOCKS.filter((b) => b.group === g.key);
                      const keys = blocks.map((b) => b.key);
                      const all = keys.every((k) => perms.includes(k));
                      return (
                        <fieldset key={g.key} className={`dash-group dash-${g.key}`}>
                          <legend>
                            <span><b>{g.label}</b><br /><span className="small muted">{g.help}</span></span>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPerms(all ? perms.filter((k) => !keys.includes(k as never)) : [...new Set([...perms, ...keys])])}>{all ? 'Tout décocher' : 'Tout cocher'}</button>
                          </legend>
                          {blocks.map((b) => {
                            const bOn = perms.includes(b.key);
                            return (
                              <label key={b.key} className={`right sub ${bOn ? 'on' : ''}`}>
                                <input type="checkbox" checked={bOn} onChange={(e) => setPerms(e.target.checked ? [...perms, b.key] : perms.filter((k) => k !== b.key))} />
                                <span><b>{b.label}</b>{b.money && <span className="money-tag">Argent</span>}<br /><span className="small muted">{b.help}</span></span>
                              </label>
                            );
                          })}
                        </fieldset>
                      );
                    })}
                    {!DASH_BLOCKS.some((b) => perms.includes(b.key)) && <span className="small" style={{ color: 'var(--ko)' }}>Aucun bloc coché : la page sera vide.</span>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

function Invite({ zones, isOwner, onClose }: { zones: Zone[]; isOwner: boolean; onClose: () => void }) {
  const [role, setRole] = useState<Role>('agent');
  const [perms, setPerms] = useState<Perm[]>(ROLE_PRESET.agent);
  const [name, setName] = useState('');
  const [zoneIds, setZoneIds] = useState<string[]>([]);
  const [link, setLink] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function create() {
    setErr(null);
    if (perms.length === 0) { setErr('Coche au moins un droit.'); return; }
    const { data, error } = await supabase.from('invitations')
      .insert({ role, full_name: name.trim(), permissions: perms, zone_ids: perms.includes('livraison') ? zoneIds : [] }).select('token').single();
    if (error) { setErr(errorMessage(error)); return; }
    setLink(inviteUrl(data.token));
  }

  return (
    <Modal label="Inviter un membre" onClose={onClose} wide>
      <h2>Inviter quelqu'un</h2>
      {!link ? (
        <>
          <label className="field"><span>Nom</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Moussa Ndiaye" /></label>
          <RightsEditor role={role} setRole={setRole} perms={perms} setPerms={setPerms} isOwner={isOwner} />
          {perms.includes('livraison') && <div className="field"><span>Zones de livraison</span><ZonePicker zones={zones} value={zoneIds} onChange={setZoneIds} /></div>}
          {err && <div className="alert alert-ko">{err}</div>}
          <button className="btn btn-primary btn-block" onClick={create}>Créer le lien d'invitation</button>
        </>
      ) : (
        <>
          <p>Envoie ce lien à <b>{name || 'la personne'}</b>. Il est valable <b>15 minutes</b> et ne sert qu'une fois. Une fois son compte créé, tu devras encore <b>valider son accès</b> dans « Membres ».</p>
          <div className="link-copy">
            <input className="input" readOnly value={link} onFocus={(e) => e.target.select()} />
            <button className="btn btn-primary btn-sm" onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); } catch { /* sélection manuelle */ } }}>{copied ? 'Copié' : 'Copier'}</button>
          </div>
          <a className="btn btn-ok btn-block" href={`https://wa.me/?text=${encodeURIComponent(`Bienvenue dans l'équipe Yéex Ñàkk ! Crée ton accès ici : ${link}`)}`} target="_blank" rel="noreferrer"><Icon name="wa" /> Envoyer par WhatsApp</a>
        </>
      )}
      <button className="btn btn-ghost btn-block" onClick={onClose}>Fermer</button>
    </Modal>
  );
}

function EditMember({ p, zones, isOwner, onClose, onSaved }: { p: Profile; zones: Zone[]; isOwner: boolean; onClose: () => void; onSaved: () => void }) {
  const [role, setRole] = useState<Role>(p.role);
  const [perms, setPerms] = useState<Perm[]>(p.permissions as Perm[]);
  const [zoneIds, setZoneIds] = useState<string[]>(p.zone_ids);
  const [active, setActive] = useState(p.active);
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    setErr(null);
    const { error } = await supabase.from('profiles').update({ role, permissions: perms, zone_ids: zoneIds, active }).eq('id', p.id);
    if (error) setErr(errorMessage(error)); else onSaved();
  }
  return (
    <Modal label="Modifier le membre" onClose={onClose} wide>
      <h2>{p.full_name}</h2>
      <RightsEditor role={role} setRole={setRole} perms={perms} setPerms={setPerms} isOwner={isOwner} />
      {perms.includes('livraison') && <div className="field"><span>Zones</span><ZonePicker zones={zones} value={zoneIds} onChange={setZoneIds} /></div>}
      <label className="row small" style={{ gap: 8, flexWrap: 'nowrap', alignItems: 'flex-start' }}><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} style={{ marginTop: 3 }} /> Accès actif (décocher pour retirer ce membre de la plateforme)</label>
      {err && <div className="alert alert-ko">{err}</div>}
      <button className="btn btn-primary btn-block" onClick={save}>Enregistrer</button>
      <button className="btn btn-ghost btn-block" onClick={onClose}>Annuler</button>
    </Modal>
  );
}

function ReviewMember({ p, zones, isOwner, onClose, onDone }: { p: Profile; zones: Zone[]; isOwner: boolean; onClose: () => void; onDone: () => void }) {
  const [role, setRole] = useState<Role>(p.role);
  const [perms, setPerms] = useState<Perm[]>(p.permissions as Perm[]);
  const [zoneIds, setZoneIds] = useState<string[]>(p.zone_ids);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function decide(approve: boolean) {
    setErr(null);
    if (approve && perms.length === 0) { setErr('Coche au moins un droit avant de valider.'); return; }
    setBusy(true);
    if (approve) {
      const { error: e1 } = await supabase.from('profiles').update({ role, zone_ids: perms.includes('livraison') ? zoneIds : [] }).eq('id', p.id);
      if (e1) { setBusy(false); setErr(errorMessage(e1)); return; }
    }
    const { error } = await supabase.rpc('review_member', { p_member: p.id, p_approve: approve, p_permissions: approve ? perms : null });
    setBusy(false);
    if (error) setErr(errorMessage(error)); else onDone();
  }
  return (
    <Modal label="Valider un accès" onClose={() => !busy && onClose()} wide>
      <h2>Valider l'accès de {p.full_name}</h2>
      <div className="sum">
        <div><span>Nom saisi</span><b>{p.full_name}</b></div>
        <div><span>Invitation créée pour</span><b>{p.invited_as || '—'}</b></div>
        <div><span>Téléphone</span><b>{p.phone ? fmtPhone(p.phone) : '—'}</b></div>
        <div><span>Compte créé</span><b>{new Date(p.created_at).toLocaleString('fr-FR')}</b></div>
      </div>
      <p className="small muted">Si tu as un doute, appelle la personne avant de valider. Tu peux ajuster ses droits ci-dessous.</p>
      <RightsEditor role={role} setRole={setRole} perms={perms} setPerms={setPerms} isOwner={isOwner} />
      {perms.includes('livraison') && <div className="field"><span>Zones de livraison</span><ZonePicker zones={zones} value={zoneIds} onChange={setZoneIds} /></div>}
      {err && <div className="alert alert-ko">{err}</div>}
      <button className="btn btn-ok btn-block" disabled={busy} onClick={() => decide(true)}><Icon name="check" /> Valider l'accès</button>
      <button className="btn btn-ko btn-block" disabled={busy} onClick={() => decide(false)}>Refuser cette personne</button>
      <button className="btn btn-ghost btn-block" disabled={busy} onClick={onClose}>Décider plus tard</button>
    </Modal>
  );
}

function RemoveMember({ p, onClose, onDone }: { p: Profile; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  async function remove() {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc('remove_member', { p_member: p.id });
    setBusy(false);
    if (error) { setErr(errorMessage(error)); return; }
    onDone();
  }
  return (
    <Modal label="Supprimer ce membre" onClose={() => { if (!busy) onClose(); }}>
      <h2>Supprimer {p.full_name || 'ce membre'} ?</h2>
      <ul className="small" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4 }}>
        <li>Il perd <b>tous ses accès</b> et il est <b>déconnecté tout de suite</b> de ses téléphones.</li>
        <li>Il ne pourra plus se reconnecter avec son compte.</li>
        <li>Ses livraisons pas encore faites reviennent à attribuer à un autre livreur.</li>
        <li>Son nom reste sur l'historique des commandes déjà traitées.</li>
      </ul>
      <label className="field"><span>Pour confirmer, écris SUPPRIMER</span><input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoCapitalize="characters" /></label>
      {err && <div className="alert alert-ko">{err}</div>}
      <button className="btn btn-ko btn-block" onClick={remove} disabled={busy || typed.trim().toUpperCase() !== 'SUPPRIMER'}>{busy ? 'Suppression…' : 'Supprimer définitivement ses accès'}</button>
      <button className="btn btn-ghost btn-block" onClick={onClose} disabled={busy}>Annuler</button>
    </Modal>
  );
}
