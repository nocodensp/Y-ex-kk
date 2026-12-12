import { useEffect, useState } from 'react';
import { supabase, errorMessage, type Profile, type Role, type Zone } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { phone as fmtPhone, waLink } from '../../lib/format';
import { Icon, Modal } from '../../components/ui';

const ROLE_LABEL: Record<Role, string> = { admin: 'Administrateur', agent: 'Téléconseiller', livreur: 'Livreur' };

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

  return (
    <>
      <div className="page-head">
        <h1>Équipe</h1>
        <button className="btn btn-buy btn-sm" onClick={() => setInviting(true)}><Icon name="plus" /> Inviter quelqu'un</button>
      </div>
      <div className="tablewrap">
        <table className="t">
          <thead><tr><th>Nom</th><th>Rôle</th><th>Téléphone</th><th>Zones</th><th>Accès</th><th></th></tr></thead>
          <tbody>
            {team.map((p) => (
              <tr key={p.id}>
                <td><b style={{ fontWeight: 600 }}>{p.full_name || '—'}</b>{p.id === me?.id && <span className="muted small"> (toi)</span>}</td>
                <td>{ROLE_LABEL[p.role]}</td>
                <td className="tab">{p.phone ? fmtPhone(p.phone) : '—'}</td>
                <td className="small">{p.role === 'livreur' ? (zoneNames(p.zone_ids) || <span style={{ color: 'var(--ko)' }}>Aucune zone</span>) : '—'}</td>
                <td>{p.active ? <span className="pill st-livree">Actif</span> : <span className="pill st-annulee">Désactivé</span>}</td>
                <td>{p.id !== me?.id && <button className="btn btn-ghost btn-sm" onClick={() => setEditing(p)}>Modifier</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">Un livreur reçoit automatiquement les commandes confirmées de ses zones. Sans zone, c'est toi qui attribues ses livraisons depuis « Commandes ».</p>
      {inviting && <Invite zones={zones} onClose={() => setInviting(false)} />}
      {editing && <EditMember p={editing} zones={zones} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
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

function Invite({ zones, onClose }: { zones: Zone[]; onClose: () => void }) {
  const [role, setRole] = useState<Role>('agent');
  const [name, setName] = useState('');
  const [zoneIds, setZoneIds] = useState<string[]>([]);
  const [link, setLink] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function create() {
    setErr(null);
    const { data, error } = await supabase.from('invitations')
      .insert({ role, full_name: name.trim(), zone_ids: role === 'livreur' ? zoneIds : [] }).select('token').single();
    if (error) { setErr(errorMessage(error)); return; }
    setLink(`${location.origin}/rejoindre/${data.token}`);
  }

  return (
    <Modal label="Inviter un membre" onClose={onClose}>
      <h2>Inviter quelqu'un</h2>
      {!link ? (
        <>
          <div className="field"><span>Rôle</span>
            <div className="filters">
              {(['agent', 'livreur', 'admin'] as Role[]).map((r) => <button key={r} type="button" className={`chip ${role === r ? 'on' : ''}`} onClick={() => setRole(r)}>{ROLE_LABEL[r]}</button>)}
            </div>
            <small>{role === 'agent' ? 'Voit et rappelle les nouvelles commandes.' : role === 'livreur' ? 'Voit uniquement ses livraisons et le montant à encaisser.' : 'Accès complet, y compris les chiffres et l\'équipe.'}</small>
          </div>
          <label className="field"><span>Nom</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Moussa Ndiaye" /></label>
          {role === 'livreur' && <div className="field"><span>Zones de livraison</span><ZonePicker zones={zones} value={zoneIds} onChange={setZoneIds} /></div>}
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

function EditMember({ p, zones, onClose, onSaved }: { p: Profile; zones: Zone[]; onClose: () => void; onSaved: () => void }) {
  const [role, setRole] = useState<Role>(p.role);
  const [zoneIds, setZoneIds] = useState<string[]>(p.zone_ids);
  const [active, setActive] = useState(p.active);
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    const { error } = await supabase.from('profiles').update({ role, zone_ids: zoneIds, active }).eq('id', p.id);
    if (error) setErr(errorMessage(error)); else onSaved();
  }
  return (
    <Modal label="Modifier le membre" onClose={onClose}>
      <h2>{p.full_name}</h2>
      {p.phone && <a className="btn btn-soft" href={waLink(p.phone)} target="_blank" rel="noreferrer"><Icon name="wa" /> {fmtPhone(p.phone)}</a>}
      <div className="field"><span>Rôle</span>
        <div className="filters">{(['agent', 'livreur', 'admin'] as Role[]).map((r) => <button key={r} type="button" className={`chip ${role === r ? 'on' : ''}`} onClick={() => setRole(r)}>{ROLE_LABEL[r]}</button>)}</div>
      </div>
      {role === 'livreur' && <div className="field"><span>Zones</span><ZonePicker zones={zones} value={zoneIds} onChange={setZoneIds} /></div>}
      <label className="row small" style={{ gap: 8 }}><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Accès actif</label>
      {err && <div className="alert alert-ko">{err}</div>}
      <button className="btn btn-primary btn-block" onClick={save}>Enregistrer</button>
      <button className="btn btn-ghost btn-block" onClick={onClose}>Annuler</button>
    </Modal>
  );
}
