import { useEffect, useState } from 'react';
import { supabase, errorMessage, type Profile, type Role, type Zone } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { PERMS, ROLE_LABEL, ROLE_PRESET, type Perm } from '../../lib/perms';
import { phone as fmtPhone, waLink } from '../../lib/format';
import { Icon, Modal } from '../../components/ui';

export default function Team() {
  const { profile: me } = useAuth();
  const [team, setTeam] = useState<Profile[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<Profile | null>(null);
  const load = () => supabase.from('profiles').select('*').order('created_at').then(({ data }) => setTeam((data ?? []) as Profile[]));
  useEffect(() => {
    load();
    supabase.from('zones').select('*').order('sort_order').then(({ data }) => setZones((data ?? []) as Zone[]));
  }, []);
  const zoneNames = (ids: string[]) => ids.map((id) => zones.find((z) => z.id === id)?.name).filter(Boolean).join(', ');
  const owner = team.filter((p) => p.is_owner);
  const others = team.filter((p) => !p.is_owner);

  return (
    <>
      <div className="page-head">
        <div><h1>Équipe</h1><p className="muted small">Choisis pour chaque membre ce qu'il voit et ce qu'il peut faire.</p></div>
        <button className="btn btn-buy btn-sm" onClick={() => setInviting(true)}><Icon name="plus" /> Inviter quelqu'un</button>
      </div>

      {owner.map((p) => (
        <div key={p.id} className="card row" style={{ justifyContent: 'space-between', border: '2px solid var(--violet)' }}>
          <div className="row" style={{ gap: 12 }}>
            <span className="icon-btn" style={{ background: 'var(--violet)', color: '#fff', cursor: 'default' }}><Icon name="shield" /></span>
            <div>
              <b style={{ fontFamily: 'var(--display)', color: 'var(--violet)' }}>{p.full_name}</b>{p.id === me?.id && <span className="muted small"> (toi)</span>}
              <div className="small muted">Administrateur principal · tous les droits · ne peut être ni supprimé, ni désactivé, ni limité</div>
            </div>
          </div>
          <span className="pill st-confirmee">Protégé</span>
        </div>
      ))}

      {others.length === 0 ? (
        <div className="card empty"><b>Pas encore de membre</b>Invite un téléconseiller ou un livreur pour commencer.</div>
      ) : (
        <div className="tablewrap">
          <table className="t">
            <thead><tr><th>Nom</th><th>Rôle</th><th>Droits</th><th>Zones</th><th>Accès</th><th></th></tr></thead>
            <tbody>
              {others.map((p) => (
                <tr key={p.id}>
                  <td><b style={{ fontWeight: 600 }}>{p.full_name || '—'}</b>{p.id === me?.id && <span className="muted small"> (toi)</span>}<div className="muted small tab">{p.phone ? fmtPhone(p.phone) : ''}</div></td>
                  <td>{ROLE_LABEL[p.role]}</td>
                  <td className="small">{PERMS.filter((x) => p.permissions.includes(x.key)).map((x) => x.label).join(' · ') || <span style={{ color: 'var(--ko)' }}>Aucun</span>}</td>
                  <td className="small">{p.permissions.includes('livraison') ? (zoneNames(p.zone_ids) || <span style={{ color: 'var(--ko)' }}>Aucune zone</span>) : '—'}</td>
                  <td>{p.active ? <span className="pill st-livree">Actif</span> : <span className="pill st-annulee">Retiré</span>}</td>
                  <td><button className="btn btn-ghost btn-sm" onClick={() => setEditing(p)}>Modifier</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="small muted">Un livreur reçoit automatiquement les commandes confirmées de ses zones. Sans zone, ses livraisons s'attribuent depuis « Commandes ».</p>
      {inviting && <Invite zones={zones} isOwner={Boolean(me?.is_owner)} onClose={() => setInviting(false)} />}
      {editing && <EditMember p={editing} zones={zones} isOwner={Boolean(me?.is_owner)} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </>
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
        <div className="stack" style={{ gap: 8 }}>
          {PERMS.map((x) => {
            const locked = x.key === 'equipe' && !isOwner;
            const on = perms.includes(x.key);
            return (
              <label key={x.key} className="row" style={{ alignItems: 'flex-start', gap: 10, padding: '10px 12px', borderRadius: 10, background: on ? 'var(--lavande)' : '#fff', border: '1.5px solid var(--ligne)', opacity: locked ? .55 : 1, cursor: locked ? 'not-allowed' : 'pointer', flexWrap: 'nowrap' }}>
                <input type="checkbox" checked={on} disabled={locked} style={{ marginTop: 3, width: 18, height: 18 }}
                  onChange={(e) => setPerms(e.target.checked ? [...perms, x.key] : perms.filter((k) => k !== x.key))} />
                <span><b style={{ fontWeight: 600 }}>{x.label}</b><br /><span className="small muted">{x.help}</span></span>
              </label>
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
    setLink(`${location.origin}/rejoindre/${data.token}`);
  }

  return (
    <Modal label="Inviter un membre" onClose={onClose}>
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
          <p>Envoie ce lien à <b>{name || 'la personne'}</b>. Il est valable 7 jours et ne sert qu'une fois.</p>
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
    <Modal label="Modifier le membre" onClose={onClose}>
      <h2>{p.full_name}</h2>
      {p.phone && <a className="btn btn-soft" href={waLink(p.phone)} target="_blank" rel="noreferrer"><Icon name="wa" /> {fmtPhone(p.phone)}</a>}
      <RightsEditor role={role} setRole={setRole} perms={perms} setPerms={setPerms} isOwner={isOwner} />
      {perms.includes('livraison') && <div className="field"><span>Zones</span><ZonePicker zones={zones} value={zoneIds} onChange={setZoneIds} /></div>}
      <label className="row small" style={{ gap: 8 }}><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Accès actif (décocher pour retirer ce membre de la plateforme)</label>
      {err && <div className="alert alert-ko">{err}</div>}
      <button className="btn btn-primary btn-block" onClick={save}>Enregistrer</button>
      <button className="btn btn-ghost btn-block" onClick={onClose}>Annuler</button>
    </Modal>
  );
}
