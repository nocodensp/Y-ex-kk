import { useEffect, useState } from 'react';
import { supabase, errorMessage, type Zone } from '../../lib/supabase';
import { fcfa } from '../../lib/format';

export default function Zones() {
  const [zones, setZones] = useState<Zone[]>([]);
  const [name, setName] = useState('');
  const [fee, setFee] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const load = () => supabase.from('zones').select('*').order('sort_order').then(({ data }) => setZones((data ?? []) as Zone[]));
  useEffect(() => { load(); }, []);

  async function add() {
    setErr(null);
    if (!name.trim()) return;
    const { error } = await supabase.from('zones').insert({ name: name.trim(), delivery_fee: Number(fee || 0), sort_order: zones.length + 1 });
    if (error) setErr(errorMessage(error)); else { setName(''); setFee(''); load(); }
  }
  async function update(z: Zone, patch: Partial<Zone>) {
    const { error } = await supabase.from('zones').update(patch).eq('id', z.id);
    if (error) setErr(errorMessage(error)); else load();
  }

  return (
    <>
      <div className="page-head"><div><h1>Zones de livraison</h1><p className="muted small">Les clients choisissent leur quartier dans cette liste ; les frais s'ajoutent automatiquement.</p></div></div>
      <div className="tablewrap">
        <table className="t rt">
          <thead><tr><th>Quartier</th><th>Frais de livraison</th><th>Visible</th></tr></thead>
          <tbody>
            {zones.map((z) => (
              <tr key={z.id}>
                <td className="head">{z.name}</td>
                <td data-label="Frais"><input className="input tab" style={{ minHeight: 38, maxWidth: 140 }} inputMode="numeric" defaultValue={z.delivery_fee}
                  onBlur={(e) => { const v = Number(e.target.value.replace(/\D/g, '') || 0); if (v !== z.delivery_fee) update(z, { delivery_fee: v }); }} />
                  <span className="muted small"> {fcfa(z.delivery_fee)}</span></td>
                <td data-label="Visible"><input type="checkbox" checked={z.active} onChange={(e) => update(z, { active: e.target.checked })} aria-label={`Afficher ${z.name}`} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card row">
        <input className="input" style={{ flex: '2 1 200px' }} placeholder="Nouveau quartier" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input" style={{ flex: '1 1 120px' }} placeholder="Frais (F CFA)" inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value.replace(/\D/g, ''))} />
        <button className="btn btn-primary" onClick={add}>Ajouter</button>
      </div>
      {err && <div className="alert alert-ko">{err}</div>}
    </>
  );
}
