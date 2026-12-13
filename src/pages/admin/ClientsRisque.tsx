import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase, errorMessage, type Order } from '../../lib/supabase';
import { useLiveRefresh } from '../../lib/useLiveRefresh';
import { normalizePhone, phone as fmtPhone, telLink } from '../../lib/format';
import { Icon, Modal } from '../../components/ui';
import { DangerConfirm, EmptyState, ModalFoot, ModalHead, Note, PageHeader, Panel, Stat, Stats } from '../../components/kit';

interface Flag { phone: string; level: 'surveiller' | 'bloque'; note: string; created_at: string }
export const FLAG_LABEL = { surveiller: 'À surveiller', bloque: 'Ne plus livrer' };

/** Niveau de risque d'un client selon son historique */
export function riskOf(h: { total: number; livrees: number; refus: number; annulees: number }) {
  const bad = h.refus + h.annulees;
  if (h.refus >= 2 || (bad >= 3 && bad >= h.livrees)) return 'high';
  if (bad >= 1) return 'mid';
  return 'ok';
}
const RISK_LABEL = { high: 'Risque élevé', mid: 'Prudence', ok: 'Fiable' };

export default function ClientsRisque() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [flags, setFlags] = useState<Flag[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<{ phone: string; name: string; flag?: Flag } | null>(null);
  const load = useCallback(async () => {
    const [o, f] = await Promise.all([
      supabase.from('orders').select('customer_phone, customer_name, status, created_at, total').order('created_at', { ascending: false }).limit(5000),
      supabase.from('customer_flags').select('*').order('created_at', { ascending: false }),
    ]);
    setOrders((o.data ?? []) as Order[]); setFlags((f.data ?? []) as Flag[]); setLoaded(true);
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
  const searching = digits.length >= 3;
  const shown = searching ? clients.filter((c) => c.phone.includes(digits)) : risky;
  const orphanFlags = flags.filter((f) => !shown.some((c) => c.phone === f.phone) && (!searching || f.phone.includes(digits)));
  const high = clients.filter((c) => riskOf(c) === 'high').length;
  const mid = clients.filter((c) => riskOf(c) === 'mid').length;

  return (
    <>
      <PageHeader icon="shield" title="Clients à surveiller" subtitle="Les numéros qui refusent ou annulent souvent. Le téléconseiller voit l’alerte au moment d’appeler."
        actions={<button className="btn btn-primary" onClick={() => setEdit({ phone: '', name: '' })}><Icon name="plus" size={16} /> Signaler un numéro</button>} />
      <Stats min={160}>
        <Stat label="Risque élevé" value={high} tone={high ? 'ko' : undefined} hint="2 refus ou plus" />
        <Stat label="Prudence" value={mid} tone={mid ? 'warn' : undefined} hint="au moins un refus ou une annulation" />
        <Stat label="Signalés par l’équipe" value={flags.length} hint={`dont ${flags.filter((f) => f.level === 'bloque').length} à ne plus livrer`} />
        <Stat label="Clients connus" value={clients.length} hint="toutes commandes confondues" />
      </Stats>
      <Panel icon="users" title={searching ? 'Résultats de la recherche' : 'Clients à risque'} subtitle={searching ? `Numéros contenant « ${digits} »` : 'Classés par nombre de refus et d’annulations.'}
        action={<span className="search-in"><Icon name="search" size={18} /><input className="input" inputMode="tel" placeholder="Rechercher un numéro" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un numéro" /></span>}>
        {!loaded ? <EmptyState icon="users" title="Chargement…" /> : shown.length === 0 && orphanFlags.length === 0
          ? <EmptyState icon="shield" title={searching ? 'Aucun client avec ce numéro' : 'Aucun client à risque'}>{searching ? 'Vérifie le numéro, ou signale-le avec le bouton en haut.' : 'Les clients qui refusent un colis ou annulent apparaîtront ici automatiquement.'}</EmptyState>
          : (
            <div className="tablewrap"><table className="t rt">
              <thead><tr><th>Client</th><th>Commandes</th><th>Livrées</th><th>Refus</th><th>Annulées</th><th>Statut</th><th></th></tr></thead>
              <tbody>
                {shown.map((c) => {
                  const f = flagOf(c.phone); const r = riskOf(c);
                  return (
                    <tr key={c.phone}>
                      <td className="head"><div className="who-cell"><b>{c.name}</b><a href={telLink(c.phone)}>{fmtPhone(c.phone)}</a>{f?.note && <span className="muted">{f.note}</span>}</div></td>
                      <td data-label="Commandes" className="tab">{c.total}</td>
                      <td data-label="Livrées" className="tab">{c.livrees}</td>
                      <td data-label="Refus" className="tab">{c.refus ? <b className="num-neg">{c.refus}</b> : 0}</td>
                      <td data-label="Annulées" className="tab">{c.annulees}</td>
                      <td data-label="Statut">{f ? <span className={`risk-badge ${f.level === 'bloque' ? 'r-high' : 'r-mid'}`}>{FLAG_LABEL[f.level]}</span>
                        : <span className={`risk-badge r-${r}`}>{RISK_LABEL[r]}</span>}</td>
                      <td className="acts"><button className="btn btn-ghost btn-sm" onClick={() => setEdit({ phone: c.phone, name: c.name, flag: f })}>{f ? 'Modifier' : 'Signaler'}</button></td>
                    </tr>
                  );
                })}
                {orphanFlags.map((f) => (
                  <tr key={f.phone}>
                    <td className="head"><div className="who-cell"><b>{fmtPhone(f.phone)}</b><span className="muted">Aucune commande enregistrée{f.note ? ` · ${f.note}` : ''}</span></div></td>
                    <td data-label="Commandes" className="tab">0</td><td data-label="Livrées" className="tab">0</td><td data-label="Refus" className="tab">0</td><td data-label="Annulées" className="tab">0</td>
                    <td data-label="Statut"><span className={`risk-badge ${f.level === 'bloque' ? 'r-high' : 'r-mid'}`}>{FLAG_LABEL[f.level]}</span></td>
                    <td className="acts"><button className="btn btn-ghost btn-sm" onClick={() => setEdit({ phone: f.phone, name: '', flag: f })}>Modifier</button></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
      </Panel>
      {edit && <FlagEdit init={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void load(); }} />}
    </>
  );
}

function FlagEdit({ init, onClose, onSaved }: { init: { phone: string; name: string; flag?: Flag }; onClose: () => void; onSaved: () => void }) {
  const [tel, setTel] = useState(init.phone);
  const [level, setLevel] = useState<Flag['level']>(init.flag?.level ?? 'surveiller');
  const [note, setNote] = useState(init.flag?.note ?? '');
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    const p = normalizePhone(tel);
    if (!p) { setErr('Numéro invalide : écris un numéro sénégalais à 9 chiffres.'); return; }
    const { error } = await supabase.from('customer_flags').upsert({ phone: p, level, note: note.trim() });
    if (error) setErr(errorMessage(error)); else onSaved();
  }
  async function remove() { const { error } = await supabase.from('customer_flags').delete().eq('phone', init.flag!.phone); if (error) setErr(errorMessage(error)); else onSaved(); }
  return (
    <Modal label="Signaler un client" onClose={onClose}>
      <ModalHead icon="shield" title={init.flag ? 'Modifier le signalement' : 'Signaler un client'} subtitle={init.name || 'Le téléconseiller verra l’alerte en appelant ce numéro.'} />
      <label className="field"><span>Numéro</span><input className="input" inputMode="tel" value={tel} disabled={Boolean(init.flag)} onChange={(e) => setTel(e.target.value)} placeholder="77 123 45 67" /></label>
      <div className="field"><span>Niveau</span>
        <div className="choice-cards">
          {(['surveiller', 'bloque'] as const).map((l) => (
            <label key={l} className={`choice ${level === l ? 'on' : ''}`}>
              <input type="radio" name="level" checked={level === l} onChange={() => setLevel(l)} />
              <b>{FLAG_LABEL[l]}</b>
              <small>{l === 'surveiller' ? 'Confirmer avec soin : acompte, rappel la veille.' : 'Le téléconseiller est alerté de ne pas livrer.'}</small>
            </label>
          ))}
        </div>
      </div>
      <label className="field"><span>Note pour l’équipe</span><input className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="ex. a refusé 3 colis en octobre" /></label>
      {err && <Note tone="ko">{err}</Note>}
      <ModalFoot>
        {init.flag && <DangerConfirm label="Retirer le signalement" question="Retirer définitivement ce signalement ?" confirmLabel="Oui, retirer" onConfirm={remove} />}
        <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" onClick={save}>Enregistrer</button>
      </ModalFoot>
    </Modal>
  );
}
