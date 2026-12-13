import { useCallback, useEffect, useState } from 'react';
import { supabase, errorMessage } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { can } from '../../lib/perms';
import { useLiveRefresh } from '../../lib/useLiveRefresh';
import { fcfa } from '../../lib/format';
import { Icon, Modal } from '../../components/ui';
import { DangerConfirm, EmptyState, ModalFoot, ModalHead, Note, NumField, PageHeader, Panel, SectionTitle } from '../../components/kit';

interface Plan { key: string; label: string; price: number; analyses: number; active: boolean; sort_order: number }
interface Sub { plan: string | null; credits: number; period_end: string | null }
interface Billing { wave_link: string; orange_money: string; instructions: string }
interface Payment { id: string; plan: string; amount: number; method: string; reference: string; status: 'en_attente' | 'validee' | 'refusee'; created_at: string }
const METHOD: Record<string, string> = { wave: 'Wave', orange_money: 'Orange Money', autre: 'Autre' };
type Confirm = { title: string; text: string; ok: string; run: () => Promise<void> };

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
  const [confirm, setConfirm] = useState<Confirm | null>(null);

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
  const visible = plans.filter((p) => p.active);
  // la formule la moins chère par analyse, si plusieurs formules
  const best = visible.length > 1 ? [...visible].sort((a, b) => a.price / a.analyses - b.price / b.analyses)[0]?.key : null;
  const rpc = async (fn: string, args: Record<string, unknown>, done: string) => {
    setErr(null); setOk(null);
    const { error } = await supabase.rpc(fn, args);
    if (error) setErr(errorMessage(error)); else { setOk(done); void load(); }
  };

  return (
    <>
      <PageHeader icon="spark" title="Abonnement IA" subtitle="L’analyse IA de l’onglet Tendances lit le web pour te dire quoi vendre. Option payante, au mois." />

      <div className={`card pnl sub-hero ${active ? '' : 'off'}`}>
        <span className="ph-icon" aria-hidden="true"><Icon name={active ? 'check' : 'spark'} size={24} /></span>
        <div className="sub-main">
          <span className="eyebrow">Ton abonnement</span>
          {active
            ? <><h2>Formule {current?.label ?? sub?.plan} · active</h2><p>Jusqu’au {new Date(sub!.period_end!).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}. Renouvelle avant la fin pour cumuler tes crédits.</p></>
            : <><h2>Aucune formule active</h2><p>Choisis une formule ci-dessous pour débloquer l’analyse IA.</p></>}
        </div>
        {active && (
          <div className="sub-credits">
            <span className="small muted">Analyses restantes</span>
            <b>{sub!.credits}{current ? <small className="muted" style={{ fontSize: 14 }}> / {current.analyses}</small> : null}</b>
            {current && <div className="meter"><i style={{ width: `${Math.min(100, (sub!.credits / current.analyses) * 100)}%` }} /></div>}
          </div>
        )}
      </div>
      {pending.length > 0 && <Note tone="warn" icon="clock">Paiement en cours de vérification : {pending.map((p) => `${fcfa(p.amount)} (${METHOD[p.method]}, réf. ${p.reference})`).join(' · ')}.</Note>}
      {ok && <Note tone="ok">{ok}</Note>}
      {err && <Note tone="ko">{err}</Note>}

      <SectionTitle title="Les formules" subtitle="Paiement par Wave ou Orange Money. Activée dès que le paiement est vérifié." />
      <div className="plans">
        {visible.map((p) => {
          const mine = sub?.plan === p.key && active;
          return (
            <div key={p.key} className={`plan ${mine ? 'on' : best === p.key ? 'best' : ''}`}>
              {mine ? <span className="plan-ribbon">Ta formule</span> : best === p.key ? <span className="plan-ribbon">Meilleur prix par analyse</span> : null}
              <span className="plan-name">{p.label}</span>
              <span className="plan-price">{fcfa(p.price)}<small> / mois</small></span>
              <ul className="plan-feats">
                <li><Icon name="check" size={17} /><span><b>{p.analyses}</b> analyses IA par mois</span></li>
                <li><Icon name="check" size={17} /><span>Soit {fcfa(Math.round(p.price / p.analyses))} l’analyse</span></li>
                <li><Icon name="check" size={17} /><span>Tous les pays, toutes les questions</span></li>
                <li><Icon name="check" size={17} /><span>Crédit rendu si une analyse échoue</span></li>
              </ul>
              <div className="plan-cta">
                <button className={`btn ${mine ? 'btn-soft' : 'btn-primary'}`} onClick={() => setPaying(p)}>{mine ? 'Renouveler' : 'Choisir cette formule'}</button>
                {admin && <button className="btn-link" onClick={() => setConfirm({ title: 'Activer sans paiement', text: `Activer la formule ${p.label} pour 30 jours (${p.analyses} analyses), sans paiement ?`, ok: 'Oui, activer', run: () => rpc('ia_activer', { p_plan: p.key }, `Formule ${p.label} activée.`) })}>Activer sans paiement (propriétaire)</button>}
              </div>
            </div>
          );
        })}
      </div>

      {admin && <>
        <SectionTitle title="Paiements reçus" subtitle="Vérifie la référence dans ton historique Wave ou Orange Money avant de valider."
          action={active ? <button className="btn btn-ghost btn-sm" onClick={() => setConfirm({ title: 'Arrêter l’abonnement', text: 'Arrêter l’abonnement maintenant ? Les crédits restants seront perdus.', ok: 'Oui, arrêter', run: () => rpc('ia_activer', { p_plan: null }, 'Abonnement arrêté.') })}>Arrêter l’abonnement</button> : undefined} />
        {payments.length === 0 ? <div className="card"><EmptyState icon="wallet" title="Aucun paiement">Les paiements signalés par les abonnés apparaîtront ici pour validation.</EmptyState></div> : (
          <div className="tablewrap"><table className="t rt">
            <thead><tr><th>Date</th><th>Formule</th><th>Montant</th><th>Moyen · référence</th><th>État</th><th></th></tr></thead>
            <tbody>{payments.map((p) => (
              <tr key={p.id}>
                <td className="head">{new Date(p.created_at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                <td data-label="Formule">{plans.find((x) => x.key === p.plan)?.label ?? p.plan}</td>
                <td data-label="Montant" className="tab"><b>{fcfa(p.amount)}</b></td>
                <td data-label="Référence">{METHOD[p.method]} · <b>{p.reference}</b></td>
                <td data-label="État"><span className={`risk-badge ${p.status === 'validee' ? 'r-ok' : p.status === 'refusee' ? 'r-high' : 'r-mid'}`}>{p.status === 'validee' ? 'Validé' : p.status === 'refusee' ? 'Refusé' : 'À vérifier'}</span></td>
                <td className="acts">{p.status === 'en_attente' && <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                  <button className="btn btn-ghost btn-sm" onClick={() => setConfirm({ title: 'Refuser le paiement', text: `Refuser ce paiement de ${fcfa(p.amount)} ? L’abonné sera prévenu.`, ok: 'Oui, refuser', run: () => rpc('ia_decider', { p_payment: p.id, p_ok: false }, 'Paiement refusé.') })}>Refuser</button>
                  <button className="btn btn-primary btn-sm" onClick={() => setConfirm({ title: 'Valider le paiement', text: `As-tu bien reçu ${fcfa(p.amount)} (${METHOD[p.method]}, réf. ${p.reference}) ? La formule sera activée 30 jours.`, ok: 'Oui, valider', run: () => rpc('ia_decider', { p_payment: p.id, p_ok: true }, 'Paiement validé, abonnement activé.') })}>Valider</button>
                </div>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <Reglages plans={plans} billing={billing} linked={linked} onSaved={load} onConfirm={setConfirm} />
      </>}

      {paying && billing && <PayModal plan={paying} billing={billing} onClose={() => setPaying(null)} onDone={() => { setPaying(null); setOk('Paiement signalé : il sera vérifié rapidement, tu recevras une notification.'); void load(); }} />}
      {confirm && (
        <Modal label={confirm.title} onClose={() => setConfirm(null)}>
          <ModalHead title={confirm.title} />
          <p>{confirm.text}</p>
          <ModalFoot>
            <button className="btn btn-ghost" onClick={() => setConfirm(null)}>Annuler</button>
            <button className="btn btn-primary" onClick={async () => { const c = confirm; setConfirm(null); await c.run(); }}>{confirm.ok}</button>
          </ModalFoot>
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
      <ModalHead icon="wallet" title={`Formule ${plan.label}`} subtitle={`${fcfa(plan.price)} pour 30 jours · ${plan.analyses} analyses`} />
      {none ? <Note tone="warn">Les moyens de paiement ne sont pas encore configurés. Le propriétaire doit les renseigner dans Abonnement IA › Moyens de paiement.</Note> : (
        <div className="pay-steps">
          <div className="pay-step"><i>1</i><div>
            <b>Paie {fcfa(plan.price)}</b>
            {billing.wave_link && <a className="btn btn-primary" href={billing.wave_link} target="_blank" rel="noreferrer" onClick={() => setMethod('wave')}>Payer avec Wave <Icon name="external" size={15} /></a>}
            {billing.orange_money && <div className="pay-om"><span>Orange Money : envoie au</span><b>{billing.orange_money}</b></div>}
            {billing.instructions && <p className="small muted">{billing.instructions}</p>}
          </div></div>
          <div className="pay-step"><i>2</i><div>
            <b>Indique la référence reçue par SMS</b>
            <div className="fgrid c2">
              <label className="field"><span>Moyen utilisé</span>
                <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
                  {billing.wave_link && <option value="wave">Wave</option>}
                  {billing.orange_money && <option value="orange_money">Orange Money</option>}
                  <option value="autre">Autre</option>
                </select></label>
              <label className="field"><span>Référence</span><input className="input" value={ref} maxLength={80} onChange={(e) => setRef(e.target.value)} placeholder="ex. T_7XK2P9…" /></label>
            </div>
          </div></div>
        </div>
      )}
      {err && <Note tone="ko">{err}</Note>}
      <ModalFoot>
        <button className="btn btn-ghost" onClick={onClose}>Retour</button>
        {!none && <button className="btn btn-primary" onClick={send} disabled={busy || ref.trim().length < 4}>{busy ? 'Envoi…' : 'J’ai payé, activer'}</button>}
      </ModalFoot>
    </Modal>
  );
}

function Reglages({ plans, billing, linked, onSaved, onConfirm }: {
  plans: Plan[]; billing: Billing | null; linked: boolean | null; onSaved: () => void; onConfirm: (c: Confirm) => void;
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
      <SectionTitle title="Réglages" subtitle="Visibles seulement par le propriétaire." />
      {msg && <Note tone="ok">{msg}</Note>}
      {err && <Note tone="ko">{err}</Note>}
      <div className="two-col">
        <Panel icon="wallet" title="Moyens de paiement" subtitle="Ce que voit l’abonné au moment de payer.">
          <label className="field"><span>Lien de paiement Wave Business</span><input className="input" value={b.wave_link} onChange={(e) => setB({ ...b, wave_link: e.target.value })} placeholder="https://pay.wave.com/…" /></label>
          <label className="field"><span>Numéro Orange Money</span><input className="input" inputMode="tel" value={b.orange_money} onChange={(e) => setB({ ...b, orange_money: e.target.value })} placeholder="77 000 00 00" /></label>
          <label className="field"><span>Consigne pour l’abonné (facultatif)</span><textarea className="input textarea" rows={2} value={b.instructions} maxLength={300} onChange={(e) => setB({ ...b, instructions: e.target.value })} /></label>
          <div><button className="btn btn-primary" onClick={saveBilling}>Enregistrer</button></div>
        </Panel>
        <Panel icon="key" title="Connexion du service IA" subtitle="L’analyse utilise Claude (Anthropic), payé à l’usage."
          action={<span className={`status-dot ${linked ? 'on' : 'off'}`}>{linked ? 'Relié' : 'Pas relié'}</span>}>
          <p className="small muted">Crée une clé sur console.anthropic.com › API Keys, puis colle-la ici. Elle est gardée à l’abri et n’est jamais réaffichée.</p>
          <label className="field"><span>{linked ? 'Remplacer la clé' : 'Clé du service'}</span>
            <input className="input" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…" /></label>
          <div className="row">
            <button className="btn btn-primary" onClick={saveKey} disabled={key.trim().length < 20}>Enregistrer la clé</button>
            {linked && <button className="btn-danger-link" onClick={() => onConfirm({ title: 'Retirer la clé', text: 'Retirer la clé du service IA ? Les analyses ne fonctionneront plus jusqu’à une nouvelle clé.', ok: 'Oui, retirer', run: async () => { const { error } = await supabase.rpc('ia_save_key', { p_value: '' }); done(error, 'Clé retirée.'); } })}>Retirer la clé</button>}
          </div>
        </Panel>
      </div>
      <Panel icon="tag" title="Formules proposées" subtitle="Modifie les prix et le nombre d’analyses, ou masque une formule."
        action={<button className="btn btn-soft btn-sm" onClick={() => setEdit('new')}><Icon name="plus" size={16} /> Nouvelle formule</button>}>
        <div className="tablewrap"><table className="t rt">
          <thead><tr><th>Formule</th><th>Prix / mois</th><th>Analyses</th><th>Visible</th><th></th></tr></thead>
          <tbody>{plans.map((p) => <tr key={p.key}><td className="head"><b>{p.label}</b></td><td data-label="Prix" className="tab">{fcfa(p.price)}</td><td data-label="Analyses" className="tab">{p.analyses}</td>
            <td data-label="Visible"><span className={`risk-badge ${p.active ? 'r-ok' : 'r-mid'}`}>{p.active ? 'Oui' : 'Masquée'}</span></td>
            <td className="acts"><button className="btn btn-ghost btn-sm" onClick={() => setEdit(p)}><Icon name="edit" size={15} /> Modifier</button></td></tr>)}</tbody>
        </table></div>
      </Panel>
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
    if (error) setErr(error.code === '23503' ? 'Cette formule a déjà des paiements : décoche « Visible » pour la masquer.' : errorMessage(error)); else onSaved();
  }
  return (
    <Modal label="Formule" onClose={onClose}>
      <ModalHead icon="tag" title={plan ? `Modifier « ${plan.label} »` : 'Nouvelle formule'} />
      <label className="field"><span>Nom</span><input className="input" value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} /></label>
      <div className="fgrid c2">
        <NumField label="Prix par mois" unit="F CFA" value={price} onChange={setPrice} />
        <NumField label="Analyses par mois" value={analyses} onChange={setAnalyses} />
      </div>
      <label className="row small"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Visible pour les abonnés</label>
      {err && <Note tone="ko">{err}</Note>}
      <ModalFoot>
        {plan && <DangerConfirm label="Supprimer" question={`Supprimer définitivement la formule « ${plan.label} » ?`} onConfirm={remove} />}
        <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" onClick={save}>Enregistrer</button>
      </ModalFoot>
    </Modal>
  );
}
