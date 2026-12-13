import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase, errorMessage, type Order } from '../../lib/supabase';
import { useLiveRefresh } from '../../lib/useLiveRefresh';
import { normalizePhone, phone as fmtPhone, telLink } from '../../lib/format';
import { Empty, Icon, Modal } from '../../components/ui';

interface Flag { phone: string; level: 'surveiller' | 'bloque'; note: string; created_at: string }
export const FLAG_LABEL = { surveiller: 'À surveiller', bloque: 'Ne plus livrer' };

/** Niveau de risque d'un client selon son historique */
export function riskOf(h: { total: number; livrees: number; refus: number; annulees: number }) {
  const bad = h.refus + h.annulees;
  if (h.refus >= 2 || (bad >= 3 && bad >= h.livrees)) return 'high';
  if (bad >= 1) return 'mid';
  return 'ok';
}

export default function ClientsRisque() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [flags, setFlags] = useState<Flag[]>([]);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<{ phone: string; name: string; flag?: Flag } | null>(null);
  const load = useCallback(async () => {
    const [o, f] = await Promise.all([
      supabase.from('orders').select('customer_phone, customer_name, status, created_at, total').order('created_at', { ascending: false }).limit(5000),
      supabase.from('customer_flags').select('*').order('created_at', { ascending: false }),
    ]);
    setOrders((o.data ?? []) as Order[]); setFlags((f.data ?? []) as Flag[]);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useLiveRefresh(load, { tables: ['orders', 'customer_flags'], every: 120_000 });

  const clients = useMemo(() => {
    const m = new Map<string, { phone: string; name: string; total: number; livrees: number; refus: number; annulees: number; last: string }>();
    for (const o of orders) {
      const c = m.get(o.customer_phone) ?? { phone: o.customer_phone, name: o.customer_name, total: 0, livrees: 0, refus: 0, annulees: 0, last: o.created_at };
      c.total++; if (o.status === 'livree') c.livrees++; if (o.status === 'echec') c.refus++; if (o.status === 'annulee') c.annulees++;
      m.set(o.customer_phone, c);
    }
    return [...m.values()];
  }, [orders]);
  const flagOf = (p: string) => flags.find((f) => f.phone === p);
  const risky = clients.filter((c) => riskOf(c) !== 'ok' || flagOf(c.phone))
    .sort((a, b) => (b.refus + b.annulees) - (a.refus + a.annulees));
  const digits = q.replace(/\D/g, '');
  const shown = digits.length >= 3 ? clients.filter((c) => c.phone.includes(digits)) : risky;

  return (
    <>
      <div className="page-head"><div><h1>Clients à surveiller</h1><p className="muted small">Les numéros qui refusent ou annulent souvent. Le téléconseiller voit l’alerte au moment d’appeler.</p></div>
        <button className="btn btn-primary" onClick={() => setEdit({ phone: '', name: '' })}><Icon name="plus" size={16} /> Signaler un numéro</button></div>
      <input className="input" style={{ maxWidth: 320, marginBottom: 12 }} inputMode="tel" placeholder="Rechercher un numéro" value={q} onChange={(e) => setQ(e.target.value)} />
      {shown.length === 0 && flags.length === 0 ? <Empty title="Aucun client à risque">Les clients qui refusent un colis ou annulent apparaîtront ici automatiquement.</Empty> : (
        <div className="tablewrap"><table className="t rt">
          <thead><tr><th>Client</th><th>Commandes</th><th>Livrées</th><th>Refus à la livraison</th><th>Annulées</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {shown.map((c) => {
              const f = flagOf(c.phone); const r = riskOf(c);
              return (
                <tr key={c.phone}>
                  <td className="head">{c.name}<br /><a className="small" href={telLink(c.phone)}>{fmtPhone(c.phone)}</a></td>
                  <td data-label="Commandes" className="tab">{c.total}</td>
                  <td data-label="Livrées" className="tab">{c.livrees}</td>
                  <td data-label="Refus" className="tab">{c.refus}</td>
                  <td data-label="Annulées" className="tab">{c.annulees}</td>
                  <td data-label="Statut">{f ? <span className={`risk-badge ${f.level === 'bloque' ? 'r-high' : 'r-mid'}`}>{FLAG_LABEL[f.level]}</span>
                    : <span className={`risk-badge r-${r}`}>{r === 'high' ? 'Risque élevé' : r === 'mid' ? 'Prudence' : 'Fiable'}</span>}</td>
                  <td><button className="btn btn-ghost btn-sm" onClick={() => setEdit({ phone: c.phone, name: c.name, flag: f })}>{f ? 'Modifier' : 'Signaler'}</button></td>
                </tr>
              );
            })}
            {flags.filter((f) => !shown.some((c) => c.phone === f.phone) && (digits.length < 3 || f.phone.includes(digits))).map((f) => (
              <tr key={f.phone}><td className="head">{fmtPhone(f.phone)}</td><td colSpan={4} className="small muted">Aucune commande enregistrée{f.note ? ` · ${f.note}` : ''}</td>
                <td data-label="Statut"><span className={`risk-badge ${f.level === 'bloque' ? 'r-high' : 'r-mid'}`}>{FLAG_LABEL[f.level]}</span></td>
                <td><button className="btn btn-ghost btn-sm" onClick={() => setEdit({ phone: f.phone, name: '', flag: f })}>Modifier</button></td></tr>
            ))}
          </tbody>
        </table></div>
      )}
      {edit && <FlagEdit init={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void load(); }} />}
    </>
  );
}

function FlagEdit({ init, onClose, onSaved }: { init: { phone: string; name: string; flag?: Flag }; onClose: () => void; onSaved: () => void }) {
  const [tel, setTel] = useState(init.phone);
  const [level, setLevel] = useState<Flag['level']>(init.flag?.level ?? 'surveiller');
  const [note, setNote] = useState(init.flag?.note ?? '');
  const [err, setErr] = useState<string | null>(null);
  const [del, setDel] = useState(false);
  async function save() {
    const p = normalizePhone(tel);
    if (!p) { setErr('Numéro invalide : écris un numéro sénégalais à 9 chiffres.'); return; }
    const { error } = await supabase.from('customer_flags').upsert({ phone: p, level, note: note.trim() });
    if (error) setErr(errorMessage(error)); else onSaved();
  }
  async function remove() { const { error } = await supabase.from('customer_flags').delete().eq('phone', init.flag!.phone); if (error) setErr(errorMessage(error)); else onSaved(); }
  return (
    <Modal label="Signaler un client" onClose={onClose}>
      <h2>{init.flag ? 'Modifier le signalement' : 'Signaler un client'}{init.name ? ` · ${init.name}` : ''}</h2>
      <label className="field"><span>Numéro</span><input className="input" inputMode="tel" value={tel} disabled={Boolean(init.flag)} onChange={(e) => setTel(e.target.value)} placeholder="77 123 45 67" /></label>
      <label className="field"><span>Niveau</span>
        <select className="input" value={level} onChange={(e) => setLevel(e.target.value as Flag['level'])}>
          <option value="surveiller">À surveiller : confirmer avec soin (acompte, rappel la veille)</option>
          <option value="bloque">Ne plus livrer : le téléconseiller est alerté</option>
        </select></label>
      <label className="field"><span>Note pour l’équipe</span><input className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="ex. a refusé 3 colis en octobre" /></label>
      {err && <div className="alert alert-ko">{err}</div>}
      <button className="btn btn-primary btn-block" onClick={save}>Enregistrer</button>
      {init.flag && (!del ? <button className="btn btn-ko btn-block" onClick={() => setDel(true)}>Retirer le signalement</button>
        : <div className="alert alert-ko stack"><span>Retirer définitivement ce signalement ?</span>
            <div className="row"><button className="btn btn-ko btn-sm" onClick={remove}>Oui, retirer</button><button className="btn btn-ghost btn-sm" onClick={() => setDel(false)}>Non</button></div></div>)}
      <button className="btn btn-ghost btn-block" onClick={onClose}>Retour</button>
    </Modal>
  );
}
