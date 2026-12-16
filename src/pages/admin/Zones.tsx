import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { supabase, errorMessage, type Zone } from '../../lib/supabase';
import { fcfa } from '../../lib/format';
import { Modal } from '../../components/ui';
import { useLiveRefresh } from '../../lib/useLiveRefresh';

export default function Zones() {
  const [zones, setZones] = useState<Zone[]>([]);
  const [name, setName] = useState('');
  const [fee, setFee] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<Zone | null>(null);
  const load = () => supabase.from('zones').select('*').order('sort_order').order('name').then(({ data }) => setZones((data ?? []) as Zone[]));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useLiveRefresh(load, { tables: ['zones'] });

  async function add() {
    setErr(null);
    if (name.trim().length < 2) { setErr('Écris le nom du quartier.'); return; }
    const { error } = await supabase.from('zones').insert({ name: name.trim(), delivery_fee: Number(fee || 0), sort_order: zones.length + 1 });
    if (error) setErr(error.code === '23505' ? 'Ce quartier existe déjà.' : errorMessage(error)); else { setName(''); setFee(''); load(); }
  }
  async function update(z: Zone, patch: Partial<Zone>) {
    setErr(null);
    const { error } = await supabase.from('zones').update(patch).eq('id', z.id);
    if (error) setErr(errorMessage(error)); else load();
  }
  async function move(i: number, dir: -1 | 1) {
    const a = zones[i], b = zones[i + dir];
    if (!a || !b) return;
    await supabase.from('zones').update({ sort_order: i + dir + 1 }).eq('id', a.id);
    await supabase.from('zones').update({ sort_order: i + 1 }).eq('id', b.id);
    load();
  }

  return (
    <>
      <div className="page-head"><div><h1>Zones de livraison</h1><p className="muted small">Les clients choisissent leur quartier dans cette liste ; les frais s'ajoutent automatiquement. Touche « Modifier » pour changer un quartier.</p></div></div>
      <div className="tablewrap">
        <table className="t rt">
          <thead><tr><th>Quartier</th><th>Frais de livraison</th><th>Visible</th><th>Ordre</th><th></th></tr></thead>
          <tbody>
            {zones.map((z, i) => (
              <tr key={z.id} style={z.active ? undefined : { opacity: 0.6 }}>
                <td className="head">{z.name}</td>
                <td data-label="Frais" className="tab"><b>{fcfa(z.delivery_fee)}</b></td>
                <td data-label="Visible"><label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={z.active} onChange={(e) => update(z, { active: e.target.checked })} />{z.active ? 'Visible' : 'Masqué'}</label></td>
                <td data-label="Ordre"><div className="row" style={{ gap: 4 }}>
                  <button className="btn btn-soft btn-sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Monter ${z.name}`}>↑</button>
                  <button className="btn btn-soft btn-sm" onClick={() => move(i, 1)} disabled={i === zones.length - 1} aria-label={`Descendre ${z.name}`}>↓</button>
                </div></td>
                <td><button className="btn btn-ghost btn-sm" onClick={() => setEditing(z)}>Modifier</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card row">
        <input className="input" style={{ flex: '2 1 200px' }} placeholder="Nouveau quartier" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        <input className="input" style={{ flex: '1 1 120px' }} placeholder="Frais (F CFA)" inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value.replace(/\D/g, ''))} />
        <button className="btn btn-primary" onClick={add}>Ajouter</button>
      </div>
      {err && <div className="alert alert-ko">{err}</div>}
      {editing && <EditZone z={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </>
  );
}

function EditZone({ z, onClose, onSaved }: { z: Zone; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(z.name);
  const [fee, setFee] = useState(String(z.delivery_fee));
  const [active, setActive] = useState(z.active);
  const [spot, setSpot] = useState<{ lat: number; lng: number } | null>(z.center_lat != null && z.center_lng != null ? { lat: z.center_lat, lng: z.center_lng } : null);
  const [radius, setRadius] = useState(String(z.radius_m ?? 2000));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function save() {
    if (name.trim().length < 2) { setErr('Écris le nom du quartier.'); return; }
    setBusy(true); setErr(null);
    const { error } = await supabase.from('zones').update({ name: name.trim(), delivery_fee: Number(fee || 0), active, center_lat: spot?.lat ?? null, center_lng: spot?.lng ?? null, radius_m: Math.min(20000, Math.max(200, Number(radius || 2000))) }).eq('id', z.id);
    setBusy(false);
    if (error) { setErr(error.code === '23505' ? 'Un autre quartier porte déjà ce nom.' : errorMessage(error)); return; }
    onSaved();
  }
  async function remove() {
    setBusy(true); setErr(null);
    const { error } = await supabase.from('zones').delete().eq('id', z.id);
    setBusy(false);
    if (error) {
      setConfirmDelete(false);
      setErr(error.code === '23503'
        ? 'Ce quartier a déjà des commandes : il ne peut pas être supprimé. Décoche « Visible par les clients » pour le masquer.'
        : errorMessage(error));
      return;
    }
    onSaved();
  }

  return (
    <Modal label="Modifier le quartier" onClose={onClose}>
      <h2>Modifier « {z.name} »</h2>
      <label className="field"><span>Nom du quartier</span><input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
      <label className="field"><span>Frais de livraison (F CFA)</span><input className="input tab" inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value.replace(/\D/g, ''))} />
        <small>Les commandes déjà passées gardent leurs frais ; le nouveau montant vaut pour les prochaines.</small></label>
      <ZonePicker spot={spot} radius={Number(radius || 0)} onPick={setSpot} />
      <label className="field"><span>Taille du secteur (rayon en mètres)</span><input className="input tab" inputMode="numeric" value={radius} onChange={(e) => setRadius(e.target.value.replace(/\D/g, ''))} />
        <small>Le cercle montre aux livreurs et à la boutique où se trouve le quartier. Entre 200 et 20 000 m.</small></label>
      <label className="row"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Visible par les clients</label>
      {err && <div className="alert alert-ko">{err}</div>}
      <button className="btn btn-primary btn-block" onClick={save} disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
      {!confirmDelete
        ? <button className="btn btn-ko btn-block" onClick={() => setConfirmDelete(true)} disabled={busy}>Supprimer ce quartier</button>
        : <div className="alert alert-ko stack">
            <span>Supprimer définitivement « {z.name} » ? Les livreurs de ce quartier ne le verront plus.</span>
            <div className="row"><button className="btn btn-ko btn-sm" onClick={remove} disabled={busy}>Oui, supprimer</button><button className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(false)}>Non</button></div>
          </div>}
      <button className="btn btn-ghost btn-block" onClick={onClose}>Retour</button>
    </Modal>
  );
}

/** Petite carte : un clic place le centre du quartier, le cercle montre le secteur */
function ZonePicker({ spot, radius, onPick }: { spot: { lat: number; lng: number } | null; radius: number; onPick: (p: { lat: number; lng: number }) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const shape = useRef<L.Circle | null>(null);
  useEffect(() => {
    if (!el.current || map.current) return;
    map.current = L.map(el.current).setView(spot ? [spot.lat, spot.lng] : [14.7167, -17.4677], spot ? 13 : 11);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map.current);
    map.current.on('click', (e: L.LeafletMouseEvent) => onPick({ lat: Math.round(e.latlng.lat * 1e5) / 1e5, lng: Math.round(e.latlng.lng * 1e5) / 1e5 }));
    setTimeout(() => map.current?.invalidateSize(), 200);
    return () => { map.current?.remove(); map.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    shape.current?.remove(); shape.current = null;
    if (map.current && spot) shape.current = L.circle([spot.lat, spot.lng], { radius: Math.max(200, radius || 0), color: '#FF7A00', weight: 2, fillOpacity: 0.15 }).addTo(map.current);
  }, [spot, radius]);
  return (
    <div className="field"><span>Position du quartier sur la carte</span>
      <div ref={el} className="zone-map" role="application" aria-label="Choisir le centre du quartier" />
      <small>{spot ? 'Touche la carte pour déplacer le centre du quartier.' : 'Touche la carte au centre du quartier pour le placer.'}</small>
    </div>
  );
}
