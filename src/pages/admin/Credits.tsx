import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase, errorMessage } from '../../lib/supabase';
import { useLiveRefresh } from '../../lib/useLiveRefresh';
import { useSettings } from '../../lib/settings';
import { fcfa, normalizePhone, phone as fmtPhone, telLink, waLink } from '../../lib/format';
import { Icon, Modal } from '../../components/ui';
import { DangerConfirm, EmptyState, ModalFoot, ModalHead, Note, NumField, PageHeader, Panel, Stat, Stats, Tabs } from '../../components/kit';

/** Crédits clients : produits donnés à crédit, date promise de paiement, remboursements et rappels. */

interface Credit {
  id: string; client_name: string; phone: string; items: string; quantity: number; amount: number; paid_amount: number;
  taken_on: string; due_on: string; status: 'en_cours' | 'paye'; auto_remind: boolean; note: string;
  reminders_count: number; last_reminded_at: string | null; paid_at: string | null; created_at: string;
}
interface Payment { id: string; credit_id: string; amount: number; method: string; paid_on: string; created_at: string }
interface CreditSettings { remind_days_before: number; repeat_every_days: number; auto_default: boolean; message: string }
type View = 'retard' | 'en_cours' | 'paye';
const METHOD: Record<string, string> = { especes: 'Espèces', wave: 'Wave', orange_money: 'Orange Money', autre: 'Autre' };

const todayStr = () => new Date(Date.now()).toLocaleDateString('en-CA', { timeZone: 'Africa/Dakar' });
const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const daysBetween = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00Z`).getTime() - new Date(`${a}T12:00:00Z`).getTime()) / 86400000);
const fmtDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const rest = (c: Credit) => c.amount - c.paid_amount;

/** Message de rappel avec les informations du crédit */
export function fillMessage(tpl: string, c: Credit, shop: string) {
  return tpl
    .replaceAll('{nom}', c.client_name.trim().split(/\s+/)[0] ?? c.client_name)
    .replaceAll('{boutique}', shop)
    .replaceAll('{reste}', fcfa(rest(c)))
    .replaceAll('{montant}', fcfa(c.amount))
    .replaceAll('{produits}', c.quantity > 1 ? `${c.items} (× ${c.quantity})` : c.items)
    .replaceAll('{date_prise}', fmtDate(c.taken_on))
    .replaceAll('{date_paiement}', fmtDate(c.due_on));
}

function dueLabel(c: Credit, today: string) {
  const d = daysBetween(today, c.due_on);
  if (c.status === 'paye') return { text: `Payé${c.paid_at ? ` le ${new Date(c.paid_at).toLocaleDateString('fr-FR')}` : ''}`, cls: 'r-ok' };
  if (d < 0) return { text: `En retard de ${-d} jour${-d > 1 ? 's' : ''}`, cls: 'r-high' };
  if (d === 0) return { text: "À payer aujourd'hui", cls: 'r-mid' };
  if (d === 1) return { text: 'À payer demain', cls: 'r-mid' };
  return { text: `Dans ${d} jours`, cls: 'r-ok' };
}

export default function Credits() {
  const shop = useSettings().shop_name;
  const [list, setList] = useState<Credit[]>([]);
  const [cfg, setCfg] = useState<CreditSettings | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<View>('en_cours');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Partial<Credit> | null>(null);
  const [pay, setPay] = useState<Credit | null>(null);
  const [remind, setRemind] = useState<Credit | null>(null);
  const [showCfg, setShowCfg] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [c, s] = await Promise.all([
      supabase.from('credits').select('*').order('due_on', { ascending: true }).limit(2000),
      supabase.from('credit_settings').select('*').eq('id', 1).maybeSingle(),
    ]);
    if (c.error) setErr(errorMessage(c.error));
    setList((c.data ?? []) as Credit[]); setCfg(s.data as CreditSettings | null); setLoaded(true);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useLiveRefresh(load, { tables: ['credits'], every: 120_000 });

  const today = todayStr();
  const open = list.filter((c) => c.status === 'en_cours');
  const late = open.filter((c) => c.due_on < today);
  const dueToday = open.filter((c) => c.due_on === today);
  const soon = open.filter((c) => c.due_on > today && c.due_on <= addDays(today, cfg?.remind_days_before ?? 1));
  const paid = list.filter((c) => c.status === 'paye').sort((a, b) => (b.paid_at ?? '').localeCompare(a.paid_at ?? ''));
  const toRemind = [...late, ...dueToday, ...soon].filter((c) => !c.last_reminded_at || c.last_reminded_at.slice(0, 10) < today);

  const digits = q.replace(/\D/g, '');
  const text = q.trim().toLowerCase();
  const match = (c: Credit) => !text || c.client_name.toLowerCase().includes(text) || c.items.toLowerCase().includes(text) || (digits.length >= 3 && c.phone.includes(digits));
  const base = view === 'retard' ? late : view === 'paye' ? paid : open;
  const shown = useMemo(() => base.filter(match), [base, q]); // eslint-disable-line react-hooks/exhaustive-deps

  async function toggleAuto(c: Credit) {
    const { error } = await supabase.from('credits').update({ auto_remind: !c.auto_remind }).eq('id', c.id);
    if (error) setErr(errorMessage(error)); else void load();
  }

  return (
    <>
      <PageHeader icon="wallet" title="Crédits clients"
        subtitle="Les produits donnés à crédit : qui doit payer, combien et quand. Envoie les rappels en un geste ; un crédit payé sort de la liste."
        actions={<>
          <button className="btn btn-ghost" onClick={() => setShowCfg(true)}><Icon name="gear" size={16} /> Réglages des rappels</button>
          <button className="btn btn-primary" onClick={() => setEdit({ auto_remind: cfg?.auto_default ?? false })}><Icon name="plus" size={16} /> Nouveau crédit</button>
        </>} />
      {err && <Note tone="ko">{err}</Note>}
      <Stats min={160}>
        <Stat label="Reste à encaisser" value={fcfa(open.reduce((s, c) => s + rest(c), 0))} hint={`${open.length} crédit${open.length > 1 ? 's' : ''} en cours`} />
        <Stat label="En retard" value={late.length} tone={late.length ? 'ko' : undefined} hint={fcfa(late.reduce((s, c) => s + rest(c), 0))} />
        <Stat label="À payer aujourd'hui" value={dueToday.length} tone={dueToday.length ? 'warn' : undefined} hint={fcfa(dueToday.reduce((s, c) => s + rest(c), 0))} />
        <Stat label="Remboursés" value={paid.length} tone={paid.length ? 'ok' : undefined} hint={fcfa(paid.reduce((s, c) => s + c.amount, 0))} />
      </Stats>

      {toRemind.length > 0 && (
        <Panel icon="bell" title={`${toRemind.length} rappel${toRemind.length > 1 ? 's' : ''} à envoyer aujourd'hui`} tone="accent"
          subtitle="Ces clients doivent payer bientôt, aujourd'hui ou sont en retard. Touche « Rappeler » : WhatsApp s'ouvre avec le message déjà écrit.">
          <div className="credit-remind-list">
            {toRemind.map((c) => (
              <div key={c.id} className="credit-remind">
                <div><b>{c.client_name}</b> · {fcfa(rest(c))} <span className={`risk-badge ${dueLabel(c, today).cls}`}>{dueLabel(c, today).text}</span></div>
                <button className="btn btn-primary btn-sm" onClick={() => setRemind(c)}><Icon name="wa" size={15} /> Rappeler</button>
              </div>
            ))}
          </div>
        </Panel>
      )}

      <Panel icon="wallet" title="Liste des crédits"
        action={<span className="search-in"><Icon name="search" size={18} /><input className="input" placeholder="Nom, produit ou numéro" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un crédit" /></span>}>
        <Tabs label="Filtrer les crédits" value={view} onChange={setView} items={[
          { key: 'en_cours', label: 'En cours', count: open.length },
          { key: 'retard', label: 'En retard', count: late.length },
          { key: 'paye', label: 'Payés', count: paid.length },
        ]} />
        {!loaded ? <EmptyState icon="wallet" title="Chargement…" /> : shown.length === 0
          ? <EmptyState icon="wallet" title={q ? 'Aucun crédit trouvé' : view === 'paye' ? 'Aucun crédit remboursé pour le moment' : view === 'retard' ? 'Aucun retard, bravo' : 'Aucun crédit en cours'}
              action={view === 'en_cours' && !q ? <button className="btn btn-primary" onClick={() => setEdit({ auto_remind: cfg?.auto_default ?? false })}><Icon name="plus" size={16} /> Noter un crédit</button> : undefined}>
              {view === 'en_cours' && !q ? 'Note ici chaque produit donné à crédit : tu seras prévenu le jour où le client doit payer.' : null}
            </EmptyState>
          : (
            <div className="tablewrap"><table className="t rt">
              <thead><tr><th>Client</th><th>Produits</th><th>Pris le</th><th>À payer le</th><th>Reste</th><th>Rappel auto</th><th></th></tr></thead>
              <tbody>
                {shown.map((c) => {
                  const due = dueLabel(c, today);
                  return (
                    <tr key={c.id}>
                      <td className="head"><div className="who-cell"><b>{c.client_name}</b><a href={telLink(c.phone)}>{fmtPhone(c.phone)}</a>{c.note && <span className="muted">{c.note}</span>}</div></td>
                      <td data-label="Produits">{c.items}{c.quantity > 1 && <span className="muted"> × {c.quantity}</span>}</td>
                      <td data-label="Pris le" className="tab">{fmtDate(c.taken_on)}</td>
                      <td data-label="À payer le"><div className="who-cell"><span className="tab">{fmtDate(c.due_on)}</span><span className={`risk-badge ${due.cls}`}>{due.text}</span></div></td>
                      <td data-label="Reste" className="tab">
                        <b className={c.status === 'en_cours' && c.due_on < today ? 'num-neg' : ''}>{fcfa(c.status === 'paye' ? 0 : rest(c))}</b>
                        {c.paid_amount > 0 && c.status === 'en_cours' && <div className="muted small">déjà payé {fcfa(c.paid_amount)} sur {fcfa(c.amount)}</div>}
                        {c.reminders_count > 0 && <div className="muted small">{c.reminders_count} rappel{c.reminders_count > 1 ? 's' : ''} envoyé{c.reminders_count > 1 ? 's' : ''}</div>}
                      </td>
                      <td data-label="Rappel auto">
                        {c.status === 'en_cours'
                          ? <button type="button" role="switch" aria-checked={c.auto_remind} aria-label={`Rappel automatique pour ${c.client_name}`} className={`switch ${c.auto_remind ? 'on' : ''}`} onClick={() => toggleAuto(c)}><i /></button>
                          : <span className="muted">—</span>}
                      </td>
                      <td className="acts">
                        {c.status === 'en_cours' && <>
                          <button className="btn btn-primary btn-sm" onClick={() => setPay(c)}><Icon name="check" size={15} /> Paiement reçu</button>
                          <button className="btn btn-ghost btn-sm" onClick={() => setRemind(c)}><Icon name="wa" size={15} /> Rappeler</button>
                        </>}
                        <button className="btn btn-ghost btn-sm" onClick={() => setEdit(c)}><Icon name="edit" size={15} /> {c.status === 'paye' ? 'Détails' : 'Modifier'}</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
          )}
      </Panel>

      {edit && <CreditEdit init={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void load(); }} />}
      {pay && <PaymentModal credit={pay} onClose={() => setPay(null)} onSaved={() => { setPay(null); void load(); }} />}
      {remind && cfg && <RemindModal credit={remind} message={fillMessage(cfg.message, remind, shop)} onClose={() => setRemind(null)} onSent={() => { setRemind(null); void load(); }} />}
      {showCfg && cfg && <SettingsModal init={cfg} shop={shop} onClose={() => setShowCfg(false)} onSaved={() => { setShowCfg(false); void load(); }} />}
    </>
  );
}

// ---------------------------------------------------------------- noter / modifier un crédit
function CreditEdit({ init, onClose, onSaved }: { init: Partial<Credit>; onClose: () => void; onSaved: () => void }) {
  const isNew = !init.id;
  const [name, setName] = useState(init.client_name ?? '');
  const [tel, setTel] = useState(init.phone ? fmtPhone(init.phone) : '');
  const [items, setItems] = useState(init.items ?? '');
  const [qty, setQty] = useState(String(init.quantity ?? 1));
  const [amount, setAmount] = useState(init.amount ? String(init.amount) : '');
  const [taken, setTaken] = useState(init.taken_on ?? todayStr());
  const [due, setDue] = useState(init.due_on ?? addDays(todayStr(), 30));
  const [auto, setAuto] = useState(Boolean(init.auto_remind));
  const [note, setNote] = useState(init.note ?? '');
  const [payments, setPayments] = useState<Payment[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!init.id) return;
    void supabase.from('credit_payments').select('*').eq('credit_id', init.id).order('paid_on').then(({ data }) => setPayments((data ?? []) as Payment[]));
  }, [init.id]);

  async function save() {
    const p = normalizePhone(tel);
    if (!name.trim()) { setErr('Écris le nom du client.'); return; }
    if (!p) { setErr('Numéro invalide : écris un numéro sénégalais à 9 chiffres.'); return; }
    if (!items.trim()) { setErr('Écris le ou les produits pris à crédit.'); return; }
    if (!Number(amount)) { setErr('Écris le montant total à payer.'); return; }
    if (due < taken) { setErr('La date de paiement doit être après la date où le produit a été pris.'); return; }
    setBusy(true);
    const row = { client_name: name.trim(), phone: p, items: items.trim(), quantity: Math.max(1, Number(qty) || 1), amount: Number(amount), taken_on: taken, due_on: due, auto_remind: auto, note: note.trim() };
    const { error } = isNew ? await supabase.from('credits').insert(row) : await supabase.from('credits').update(row).eq('id', init.id!);
    setBusy(false);
    if (error) setErr(errorMessage(error)); else onSaved();
  }
  async function remove() {
    const { error } = await supabase.from('credits').delete().eq('id', init.id!);
    if (error) setErr(errorMessage(error)); else onSaved();
  }
  async function removePayment(id: string) {
    const { error } = await supabase.from('credit_payments').delete().eq('id', id);
    if (error) setErr(errorMessage(error)); else onSaved();
  }

  return (
    <Modal label={isNew ? 'Nouveau crédit' : 'Modifier le crédit'} onClose={onClose}>
      <ModalHead icon="wallet" title={isNew ? 'Noter un crédit' : 'Modifier le crédit'} subtitle="Le client a pris des produits et paiera plus tard." />
      <div className="grid2">
        <label className="field"><span>Nom du client</span><input className="input" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="ex. Awa Ndiaye" /></label>
        <label className="field"><span>Téléphone</span><input className="input" inputMode="tel" value={tel} onChange={(e) => setTel(e.target.value)} placeholder="77 123 45 67" /></label>
      </div>
      <label className="field"><span>Produits pris</span><input className="input" maxLength={500} value={items} onChange={(e) => setItems(e.target.value)} placeholder="ex. 2 robes wax + 1 sac" /></label>
      <div className="grid2">
        <NumField label="Quantité" value={qty} onChange={setQty} />
        <NumField label="Montant total à payer" value={amount} onChange={setAmount} unit="F CFA" />
      </div>
      <div className="grid2">
        <label className="field"><span>Pris le</span><input className="input" type="date" value={taken} onChange={(e) => setTaken(e.target.value)} /></label>
        <label className="field"><span>Doit payer le</span><input className="input" type="date" value={due} min={taken} onChange={(e) => setDue(e.target.value)} />
          <small>
            {[['Fin du mois', (() => { const d = new Date(`${taken}T12:00:00Z`); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10); })()], ['+ 7 jours', addDays(taken, 7)], ['+ 15 jours', addDays(taken, 15)], ['+ 30 jours', addDays(taken, 30)]].map(([l, d]) => (
              <button key={l} type="button" className="btn-link" style={{ marginRight: 10 }} onClick={() => setDue(d)}>{l}</button>
            ))}
          </small>
        </label>
      </div>
      <label className="field"><span>Note (facultatif)</span><input className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="ex. voisine de Fatou, paie après son salaire" /></label>
      <div className="field row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <span><b>Rappel automatique</b><br /><small className="muted">Le client reçoit le rappel par WhatsApp sans que tu aies à le faire.</small></span>
        <button type="button" role="switch" aria-checked={auto} aria-label="Rappel automatique" className={`switch ${auto ? 'on' : ''}`} onClick={() => setAuto(!auto)}><i /></button>
      </div>
      {auto && <Note tone="info">Tant que l'envoi automatique WhatsApp n'est pas branché, tu reçois chaque matin la liste des rappels à envoyer, et un geste suffit.</Note>}
      {payments.length > 0 && (
        <div className="field"><span>Paiements reçus</span>
          {payments.map((p) => (
            <div key={p.id} className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{fmtDate(p.paid_on)} · <b>{fcfa(p.amount)}</b> · {METHOD[p.method] ?? p.method}</span>
              <DangerConfirm label="Retirer" question={`Retirer ce paiement de ${fcfa(p.amount)} ? Le reste à payer augmentera d'autant.`} confirmLabel="Oui, retirer" onConfirm={() => removePayment(p.id)} />
            </div>
          ))}
        </div>
      )}
      {err && <Note tone="ko">{err}</Note>}
      <ModalFoot>
        {!isNew && <DangerConfirm label="Supprimer le crédit" question="Supprimer définitivement ce crédit et ses paiements ?" onConfirm={remove} />}
        <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" onClick={save} disabled={busy}>Enregistrer</button>
      </ModalFoot>
    </Modal>
  );
}

// ---------------------------------------------------------------- paiement reçu
function PaymentModal({ credit, onClose, onSaved }: { credit: Credit; onClose: () => void; onSaved: () => void }) {
  const [mode, setMode] = useState<'tout' | 'partie'>('tout');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('especes');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const left = rest(credit);
  async function save() {
    setBusy(true);
    let error;
    if (mode === 'tout') ({ error } = await supabase.rpc('credit_mark_paid', { p_id: credit.id, p_method: method }));
    else {
      const n = Number(amount);
      if (!n || n <= 0) { setBusy(false); setErr('Écris le montant reçu.'); return; }
      if (n > left) { setBusy(false); setErr(`Le montant dépasse le reste à payer (${fcfa(left)}).`); return; }
      ({ error } = await supabase.from('credit_payments').insert({ credit_id: credit.id, amount: n, method }));
    }
    setBusy(false);
    if (error) setErr(errorMessage(error)); else onSaved();
  }
  return (
    <Modal label="Paiement reçu" onClose={onClose}>
      <ModalHead icon="check" title="Paiement reçu" subtitle={`${credit.client_name} · reste ${fcfa(left)}`} />
      <div className="choice-cards">
        <label className={`choice ${mode === 'tout' ? 'on' : ''}`}><input type="radio" name="mode" checked={mode === 'tout'} onChange={() => setMode('tout')} />
          <b>Tout est payé</b><small>Le crédit est soldé ({fcfa(left)}) et passe dans « Payés ».</small></label>
        <label className={`choice ${mode === 'partie' ? 'on' : ''}`}><input type="radio" name="mode" checked={mode === 'partie'} onChange={() => setMode('partie')} />
          <b>Une partie</b><small>Le reste à payer diminue, le crédit reste en cours.</small></label>
      </div>
      {mode === 'partie' && <NumField label="Montant reçu" value={amount} onChange={setAmount} unit="F CFA" />}
      <label className="field"><span>Payé par</span>
        <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
          {Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select></label>
      {err && <Note tone="ko">{err}</Note>}
      <ModalFoot>
        <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" onClick={save} disabled={busy}>Confirmer</button>
      </ModalFoot>
    </Modal>
  );
}

// ---------------------------------------------------------------- rappel
function RemindModal({ credit, message, onClose, onSent }: { credit: Credit; message: string; onClose: () => void; onSent: () => void }) {
  const [text, setText] = useState(message);
  async function send() {
    window.open(waLink(credit.phone, text), '_blank', 'noreferrer');
    await supabase.rpc('credit_reminded', { p_id: credit.id });
    onSent();
  }
  return (
    <Modal label="Envoyer un rappel" onClose={onClose}>
      <ModalHead icon="wa" title="Rappel de paiement" subtitle={`${credit.client_name} · ${fmtPhone(credit.phone)}`} />
      <label className="field"><span>Message</span><textarea className="input" rows={6} maxLength={800} value={text} onChange={(e) => setText(e.target.value)} />
        <small>Tu peux modifier le message avant l'envoi. WhatsApp s'ouvre avec ce texte, il ne reste qu'à appuyer sur « Envoyer ».</small></label>
      <ModalFoot>
        <a className="btn btn-ghost" href={telLink(credit.phone)}><Icon name="phone" size={15} /> Appeler</a>
        <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" onClick={send}><Icon name="wa" size={15} /> Ouvrir WhatsApp</button>
      </ModalFoot>
    </Modal>
  );
}

// ---------------------------------------------------------------- réglages
function SettingsModal({ init, shop, onClose, onSaved }: { init: CreditSettings; shop: string; onClose: () => void; onSaved: () => void }) {
  const [before, setBefore] = useState(String(init.remind_days_before));
  const [repeat, setRepeat] = useState(String(init.repeat_every_days));
  const [auto, setAuto] = useState(init.auto_default);
  const [msg, setMsg] = useState(init.message);
  const [err, setErr] = useState<string | null>(null);
  const sample: Credit = { id: '', client_name: 'Awa Ndiaye', phone: '771234567', items: '2 robes wax', quantity: 1, amount: 25000, paid_amount: 5000,
    taken_on: todayStr(), due_on: addDays(todayStr(), 30), status: 'en_cours', auto_remind: false, note: '', reminders_count: 0, last_reminded_at: null, paid_at: null, created_at: '' };
  async function save() {
    const { error } = await supabase.from('credit_settings').update({
      remind_days_before: Math.min(30, Number(before) || 0), repeat_every_days: Math.max(1, Math.min(30, Number(repeat) || 2)),
      auto_default: auto, message: msg.trim(), updated_at: new Date().toISOString(),
    }).eq('id', 1);
    if (error) setErr(errorMessage(error)); else onSaved();
  }
  return (
    <Modal label="Réglages des rappels" onClose={onClose} wide>
      <ModalHead icon="gear" title="Réglages des rappels" subtitle="Quand prévenir, à quelle fréquence relancer, et le message envoyé au client." />
      <div className="grid2">
        <NumField label="Prévenir avant la date" value={before} onChange={setBefore} unit="jours" hint="0 = le jour même" />
        <NumField label="Relancer en cas de retard tous les" value={repeat} onChange={setRepeat} unit="jours" />
      </div>
      <div className="field row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <span><b>Rappel automatique activé par défaut</b><br /><small className="muted">Pour chaque nouveau crédit (modifiable crédit par crédit).</small></span>
        <button type="button" role="switch" aria-checked={auto} aria-label="Rappel automatique par défaut" className={`switch ${auto ? 'on' : ''}`} onClick={() => setAuto(!auto)}><i /></button>
      </div>
      <label className="field"><span>Message de rappel</span><textarea className="input" rows={5} maxLength={800} value={msg} onChange={(e) => setMsg(e.target.value)} />
        <small>Mots remplacés automatiquement : {'{nom}'} {'{boutique}'} {'{reste}'} {'{montant}'} {'{produits}'} {'{date_prise}'} {'{date_paiement}'}</small></label>
      <Note tone="info"><b>Aperçu :</b> {fillMessage(msg, sample, shop)}</Note>
      {err && <Note tone="ko">{err}</Note>}
      <ModalFoot>
        <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" onClick={save} disabled={msg.trim().length < 10}>Enregistrer</button>
      </ModalFoot>
    </Modal>
  );
}
