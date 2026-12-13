import { useCallback, useEffect, useState } from 'react';
import { supabase, errorMessage } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { can } from '../../lib/perms';
import { useLiveRefresh } from '../../lib/useLiveRefresh';
import { fcfa } from '../../lib/format';
import { Empty, Icon, Modal } from '../../components/ui';

interface Plan { key: string; label: string; price: number; analyses: number; active: boolean; sort_order: number }
interface Sub { plan: string | null; credits: number; period_end: string | null }
interface Billing { wave_link: string; orange_money: string; instructions: string }
interface Payment { id: string; plan: string; amount: number; method: string; reference: string; status: 'en_attente' | 'validee' | 'refusee'; created_at: string }
const METHOD: Record<string, string> = { wave: 'Wave', orange_money: 'Orange Money', autre: 'Autre' };

/** Abonnement à l'analyse IA : formules, paiement (Wave / Orange Money), validation et connexion du service. */
export default function Abonnement() {
  const { profile } = useAuth();
  const admin = can(profile, 'abonnement');
  const [plans, setPlans] = useState<Plan[]>([]);
  const [sub, setSub] = useState<Sub | null>(null);
  const [billing, setBilling] = useState<Billing | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [linked, setLinked] = useState<boolean | null>(null);
  const [paying, setPaying] = useState<Plan | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ text: string; run: () => Promise<void> } | null>(null);

  const load = useCallback(async () => {
    const [p, s, b, pay, st] = await Promise.all([
      supabase.from('ia_plans').select('*').order('sort_order'),
      supabase.from('ia_subscription').select('*').eq('id', 1).maybeSingle(),
      supabase.from('ia_billing').select('*').eq('id', 1).maybeSingle(),
      supabase.from('ia_payments').select('*').order('created_at', { ascending: false }).limit(50),
      supabase.rpc('ia_status'),
    ]);
    setPlans((p.data ?? []) as Plan[]); setSub(s.data as Sub | null); setBilling(b.data as Billing | null);
    setPayments((pay.data ?? []) as Payment[]); setLinked(Boolean((st.data as { linked?: boolean } | null)?.linked));
  }, []);
  useEffect(() => { void load(); }, [load]);
  useLiveRefresh(load, { tables: ['ia_subscription', 'ia_payments'] });

  const active = Boolean(sub?.plan && sub.period_end && new Date(sub.period_end) > new Date());
  const current = plans.find((p) => p.key === sub?.plan);
  const pending = payments.filter((p) => p.status === 'en_attente');
  const rpc = async (fn: string, args: Record<string, unknown>, done: string) => {
    setErr(null); setOk(null);
    const { error } = await supabase.rpc(fn, args);
    if (error) setErr(errorMessage(error)); else { setOk(done); void load(); }
  };

  return (
    <>
      <div className="page-head"><div><h1>Abonnement IA</h1><p className="muted small">L’analyse IA de l’onglet Tendances lit le web pour te dire quoi vendre. C’est une option payante, au mois.</p></div></div>
      <div className="card">
        <span className="eyebrow">Ton abonnement</span>
        {active ? (
          <><h2>Formule {current?.label ?? sub?.plan} · active</h2>
            <p><b>{sub!.credits}</b> analyse(s) restante(s), jusqu’au <b>{new Date(sub!.period_end!).toLocaleDateString('fr-FR')}</b>. Renouvelle avant la fin pour cumuler tes crédits.</p></>
        ) : <><h2>Aucune formule active</h2><p className="muted">Choisis une formule ci-dessous pour débloquer l’analyse IA.</p></>}
        {pending.length > 0 && <div className="alert alert-warn">Paiement en cours de vérification : {pending.map((p) => `${fcfa(p.amount)} (${METHOD[p.method]}, réf. ${p.reference})`).join(' · ')}.</div>}
      </div>

      <h2 className="section-title">Les formules</h2>
      <div className="plan-grid">
        {plans.filter((p) => p.active).map((p) => (
          <div key={p.key} className={`card plan-card ${sub?.plan === p.key && active ? 'on' : ''}`}>
            <b style={{ fontFamily: 'var(--display)', fontSize: 18 }}>{p.label}</b>
            <span className="plan-price">{fcfa(p.price)}<small className="muted" style={{ fontSize: 13 }}> / mois</small></span>
            <span><b>{p.analyses}</b> analyses IA par mois</span>
            <span className="small muted">Soit {fcfa(Math.round(p.price / p.analyses))} l’analyse.</span>
            <button className="btn btn-primary" onClick={() => setPaying(p)}>{sub?.plan === p.key && active ? 'Renouveler' : 'Choisir'}</button>
            {admin && <button className="btn btn-ghost btn-sm" onClick={() => setConfirm({ text: `Activer la formule ${p.label} sans paiement (30 jours, ${p.analyses} analyses) ?`, run: () => rpc('ia_activer', { p_plan: p.key }, `Formule ${p.label} activée.`) })}>Activer sans paiement (propriétaire)</button>}
          </div>
        ))}
      </div>
      {ok && <div className="alert alert-ok">{ok}</div>}
      {err && <div className="alert alert-ko">{err}</div>}

      {admin && <>
        <h2 className="section-title">Paiements reçus</h2>
        {payments.length === 0 ? <Empty title="Aucun paiement">Les paiements signalés par les abonnés apparaîtront ici pour validation.</Empty> : (
          <div className="tablewrap"><table className="t rt">
            <thead><tr><th>Date</th><th>Formule</th><th>Montant</th><th>Moyen · référence</th><th>État</th><th></th></tr></thead>
            <tbody>{payments.map((p) => (
              <tr key={p.id}>
                <td className="head">{new Date(p.created_at).toLocaleString('fr-FR')}</td>
                <td data-label="Formule">{plans.find((x) => x.key === p.plan)?.label ?? p.plan}</td>
                <td data-label="Montant" className="tab">{fcfa(p.amount)}</td>
                <td data-label="Référence">{METHOD[p.method]} · <b>{p.reference}</b></td>
                <td data-label="État"><span className={`pill ${p.status === 'validee' ? 'st-livree' : p.status === 'refusee' ? 'st-echec' : 'st-a_rappeler'}`}>{p.status === 'validee' ? 'Validé' : p.status === 'refusee' ? 'Refusé' : 'À vérifier'}</span></td>
                <td>{p.status === 'en_attente' && <div className="row" style={{ gap: 4 }}>
                  <button className="btn btn-primary btn-sm" onClick={() => setConfirm({ text: `As-tu bien reçu ${fcfa(p.amount)} (${METHOD[p.method]}, réf. ${p.reference}) ? La formule sera activée 30 jours.`, run: () => rpc('ia_decider', { p_payment: p.id, p_ok: true }, 'Paiement validé, abonnement activé.') })}>Valider</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setConfirm({ text: `Refuser ce paiement de ${fcfa(p.amount)} ? L’abonné sera prévenu.`, run: () => rpc('ia_decider', { p_payment: p.id, p_ok: false }, 'Paiement refusé.') })}>Refuser</button>
                </div>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        {active && <button className="btn btn-ghost btn-sm" onClick={() => setConfirm({ text: 'Arrêter l’abonnement maintenant ? Les crédits restants seront perdus.', run: () => rpc('ia_activer', { p_plan: null }, 'Abonnement arrêté.') })}>Arrêter l’abonnement</button>}
        <Reglages plans={plans} billing={billing} linked={linked} onSaved={load} onConfirm={setConfirm} />
      </>}

      {paying && billing && <PayModal plan={paying} billing={billing} onClose={() => setPaying(null)} onDone={() => { setPaying(null); setOk('Paiement signalé : il sera vérifié rapidement, tu recevras une notification.'); void load(); }} />}
      {confirm && (
        <Modal label="Confirmer" onClose={() => setConfirm(null)}>
          <h2>Confirmer</h2><p>{confirm.text}</p>
          <div className="row"><button className="btn btn-primary" onClick={async () => { const c = confirm; setConfirm(null); await c.run(); }}>Oui</button><button className="btn btn-ghost" onClick={() => setConfirm(null)}>Non</button></div>
        </Modal>
      )}
    </>
  );
}

function PayModal({ plan, billing, onClose, onDone }: { plan: Plan; billing: Billing; onClose: () => void; onDone: () => void }) {
  const [method, setMethod] = useState(billing.wave_link ? 'wave' : billing.orange_money ? 'orange_money' : 'autre');
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const none = !billing.wave_link && !billing.orange_money;
  async function send() {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc('ia_payer', { p_plan: plan.key, p_method: method, p_reference: ref });
    setBusy(false);
    if (error) setErr(errorMessage(error)); else onDone();
  }
  return (
    <Modal label={`S’abonner : ${plan.label}`} onClose={onClose}>
      <h2>Formule {plan.label} · {fcfa(plan.price)}</h2>
      {none ? <div className="alert alert-warn">Les moyens de paiement ne sont pas encore configurés. Le propriétaire doit les renseigner dans Abonnement › Réglages.</div> : <>
        <p className="small"><b>1.</b> Paie {fcfa(plan.price)} :</p>
        <div className="stack">
          {billing.wave_link && <a className="btn btn-primary" href={billing.wave_link} target="_blank" rel="noreferrer" onClick={() => setMethod('wave')}>Payer avec Wave</a>}
          {billing.orange_money && <div className="card" style={{ padding: 10 }}><b>Orange Money</b> : envoie {fcfa(plan.price)} au <b>{billing.orange_money}</b></div>}
          {billing.instructions && <p className="small muted">{billing.instructions}</p>}
        </div>
        <p className="small"><b>2.</b> Indique la référence de la transaction (reçue par SMS) :</p>
        <label className="field"><span>Moyen utilisé</span>
          <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
            {billing.wave_link && <option value="wave">Wave</option>}
            {billing.orange_money && <option value="orange_money">Orange Money</option>}
            <option value="autre">Autre</option>
          </select></label>
        <label className="field"><span>Référence de la transaction</span><input className="input" value={ref} maxLength={80} onChange={(e) => setRef(e.target.value)} placeholder="ex. T_7XK2P9…" /></label>
        {err && <div className="alert alert-ko">{err}</div>}
        <button className="btn btn-primary btn-block" onClick={send} disabled={busy || ref.trim().length < 4}>{busy ? 'Envoi…' : 'J’ai payé, activer mon abonnement'}</button>
        <p className="small muted">L’abonnement est activé dès que le paiement est vérifié.</p>
      </>}
      <button className="btn btn-ghost btn-block" onClick={onClose}>Retour</button>
    </Modal>
  );
}

function Reglages({ plans, billing, linked, onSaved, onConfirm }: {
  plans: Plan[]; billing: Billing | null; linked: boolean | null; onSaved: () => void;
  onConfirm: (c: { text: string; run: () => Promise<void> }) => void;
}) {
  const [b, setB] = useState<Billing>(billing ?? { wave_link: '', orange_money: '', instructions: '' });
  const [key, setKey] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [edit, setEdit] = useState<Plan | 'new' | null>(null);
  useEffect(() => { if (billing) setB(billing); }, [billing]);
  const done = (error: unknown, text: string) => { if (error) { setErr(errorMessage(error)); setMsg(null); } else { setErr(null); setMsg(text); onSaved(); } };
  async function saveBilling() {
    if (b.wave_link && !/^https:\/\//.test(b.wave_link.trim())) { setErr('Le lien Wave doit commencer par https://'); return; }
    const { error } = await supabase.from('ia_billing').update({ wave_link: b.wave_link.trim(), orange_money: b.orange_money.trim(), instructions: b.instructions.trim() }).eq('id', 1);
    done(error, 'Moyens de paiement enregistrés.');
  }
  async function saveKey() { const { error } = await supabase.rpc('ia_save_key', { p_value: key }); setKey(''); done(error, 'Service IA relié.'); }
  return (
    <>
      <h2 className="section-title">Réglages (propriétaire)</h2>
      <div className="grid2">
        <div className="card stack">
          <h3>Moyens de paiement</h3>
          <label className="field"><span>Lien de paiement Wave (Wave Business)</span><input className="input" value={b.wave_link} onChange={(e) => setB({ ...b, wave_link: e.target.value })} placeholder="https://pay.wave.com/…" /></label>
          <label className="field"><span>Numéro Orange Money</span><input className="input" value={b.orange_money} onChange={(e) => setB({ ...b, orange_money: e.target.value })} placeholder="77 000 00 00" /></label>
          <label className="field"><span>Consigne affichée à l’abonné (facultatif)</span><textarea className="input" rows={2} value={b.instructions} maxLength={300} onChange={(e) => setB({ ...b, instructions: e.target.value })} /></label>
          <button className="btn btn-primary" onClick={saveBilling}>Enregistrer</button>
        </div>
        <div className="card stack">
          <h3>Connexion du service IA {linked ? <span className="pill st-livree">Relié</span> : <span className="pill st-echec">Pas relié</span>}</h3>
          <p className="small muted">L’analyse utilise Claude (Anthropic), payé à l’usage : compte environ quelques centaines de francs CFA par analyse selon la longueur des recherches. Crée une clé sur console.anthropic.com › API Keys, puis colle-la ici. Elle est gardée à l’abri et n’est jamais réaffichée.</p>
          <input className="input" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…" />
          <div className="row">
            <button className="btn btn-primary" onClick={saveKey} disabled={key.trim().length < 20}>Enregistrer la clé</button>
            {linked && <button className="btn btn-ghost" onClick={() => onConfirm({ text: 'Retirer la clé du service IA ? Les analyses ne fonctionneront plus jusqu’à une nouvelle clé.', run: async () => { const { error } = await supabase.rpc('ia_save_key', { p_value: '' }); done(error, 'Clé retirée.'); } })}>Retirer la clé</button>}
          </div>
        </div>
      </div>
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}><h3>Formules proposées</h3><button className="btn btn-soft btn-sm" onClick={() => setEdit('new')}><Icon name="plus" size={16} /> Ajouter</button></div>
        <div className="tablewrap"><table className="t rt">
          <thead><tr><th>Formule</th><th>Prix / mois</th><th>Analyses</th><th>Visible</th><th></th></tr></thead>
          <tbody>{plans.map((p) => <tr key={p.key}><td className="head">{p.label}</td><td data-label="Prix" className="tab">{fcfa(p.price)}</td><td data-label="Analyses">{p.analyses}</td><td data-label="Visible">{p.active ? 'Oui' : 'Non'}</td><td><button className="btn btn-ghost btn-sm" onClick={() => setEdit(p)}>Modifier</button></td></tr>)}</tbody>
        </table></div>
      </div>
      {msg && <div className="alert alert-ok">{msg}</div>}
      {err && <div className="alert alert-ko">{err}</div>}
      {edit && <PlanEdit plan={edit === 'new' ? null : edit} count={plans.length} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); onSaved(); }} />}
    </>
  );
}

function PlanEdit({ plan, count, onClose, onSaved }: { plan: Plan | null; count: number; onClose: () => void; onSaved: () => void }) {
  const [label, setLabel] = useState(plan?.label ?? '');
  const [price, setPrice] = useState(String(plan?.price ?? ''));
  const [analyses, setAnalyses] = useState(String(plan?.analyses ?? ''));
  const [active, setActive] = useState(plan?.active ?? true);
  const [err, setErr] = useState<string | null>(null);
  const [del, setDel] = useState(false);
  async function save() {
    if (label.trim().length < 2 || !Number(price) || !Number(analyses)) { setErr('Renseigne le nom, le prix et le nombre d’analyses.'); return; }
    const row = { label: label.trim(), price: Number(price), analyses: Number(analyses), active };
    const { error } = plan
      ? await supabase.from('ia_plans').update(row).eq('key', plan.key)
      : await supabase.from('ia_plans').insert({ ...row, key: `${label.trim().toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString(36)}`, sort_order: count + 1 });
    if (error) setErr(errorMessage(error)); else onSaved();
  }
  async function remove() {
    const { error } = await supabase.from('ia_plans').delete().eq('key', plan!.key);
    if (error) { setDel(false); setErr(error.code === '23503' ? 'Cette formule a déjà des paiements : décoche « Visible » pour la masquer.' : errorMessage(error)); } else onSaved();
  }
  return (
    <Modal label="Formule" onClose={onClose}>
      <h2>{plan ? `Modifier « ${plan.label} »` : 'Nouvelle formule'}</h2>
      <label className="field"><span>Nom</span><input className="input" value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} /></label>
      <label className="field"><span>Prix par mois (F CFA)</span><input className="input tab" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))} /></label>
      <label className="field"><span>Analyses par mois</span><input className="input tab" inputMode="numeric" value={analyses} onChange={(e) => setAnalyses(e.target.value.replace(/\D/g, ''))} /></label>
      <label className="row"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Visible pour les abonnés</label>
      {err && <div className="alert alert-ko">{err}</div>}
      <button className="btn btn-primary btn-block" onClick={save}>Enregistrer</button>
      {plan && (!del
        ? <button className="btn btn-ko btn-block" onClick={() => setDel(true)}>Supprimer cette formule</button>
        : <div className="alert alert-ko stack"><span>Supprimer définitivement « {plan.label} » ?</span>
            <div className="row"><button className="btn btn-ko btn-sm" onClick={remove}>Oui, supprimer</button><button className="btn btn-ghost btn-sm" onClick={() => setDel(false)}>Non</button></div></div>)}
      <button className="btn btn-ghost btn-block" onClick={onClose}>Retour</button>
    </Modal>
  );
}
