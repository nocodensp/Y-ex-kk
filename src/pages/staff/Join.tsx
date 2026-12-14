import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase, errorMessage, type Profile } from '../../lib/supabase';
import { homeFor, useAuth } from '../../lib/auth';
import { PasswordInput } from '../../components/ui';
import { BrandLogo } from '../../components/BrandLogo';
import { shopName } from '../../lib/settings';

/** dernier lien d'invitation ouvert sur cet appareil : permet de finir l'inscription si elle a été interrompue */
export const INVITE_KEY = 'yn-invite';

const ROLE: Record<string, string> = { admin: 'administrateur', agent: 'téléconseiller', livreur: 'livreur' };

/** Page ouverte depuis un lien d'invitation : la personne crée son accès en une fois. */
export default function Join() {
  const { token = '' } = useParams();
  const nav = useNavigate();
  const { session, profile, loading, refreshProfile } = useAuth();
  const [info, setInfo] = useState<{ role: string; full_name: string; valid: boolean } | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [hasAccount, setHasAccount] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.rpc('invitation_info', { p_token: token }).then(({ data }) => {
      setInfo((data as typeof info) ?? null);
      if (data?.full_name) setName(data.full_name);
    });
  }, [token]);

  // compte connecté sans rôle (inscription interrompue) : il rejoint l'équipe sans recréer de compte
  const signedInWithoutRole = !loading && Boolean(session) && !profile;

  /** rattache le compte connecté à l'invitation ; réessaie si le réseau coupe (le compte existe déjà à ce stade) */
  async function accept() {
    let last: unknown = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await supabase.rpc('accept_invitation', { p_token: token, p_full_name: name, p_phone: phone });
      if (!r.error) {
        try { localStorage.removeItem(INVITE_KEY); } catch { /* stockage indisponible */ }
        await refreshProfile();
        nav(homeFor(r.data as Profile), { replace: true });
        return;
      }
      last = r.error;
      // une erreur métier (invitation expirée, propriétaire…) ne se règle pas en réessayant
      if (!/fetch|network|timeout|load failed/i.test(r.error.message)) break;
      await new Promise((ok) => setTimeout(ok, 1500 * (attempt + 1)));
    }
    throw last;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      if (!signedInWithoutRole) {
        let auth = hasAccount
          ? await supabase.auth.signInWithPassword({ email, password })
          : await supabase.auth.signUp({ email, password });
        // l'e-mail a déjà un compte (inscription précédente interrompue) : on tente la connexion avec le même mot de passe
        if (!hasAccount && auth.error && /already registered|already exists/i.test(auth.error.message)) {
          const retry = await supabase.auth.signInWithPassword({ email, password });
          if (retry.error) { setHasAccount(true); throw new Error('DEJA_INSCRIT'); }
          auth = retry;
        }
        if (auth.error) throw auth.error;
        if (!auth.data.session) throw new Error('CONFIRMATION_EMAIL');
      }
      await accept();
    } catch (err) {
      const m = (err as Error).message;
      setError(m === 'CONFIRMATION_EMAIL'
        ? "Ton compte est créé, mais l'administrateur doit désactiver la confirmation par e-mail dans Supabase."
        : m === 'DEJA_INSCRIT'
          ? "Cet e-mail a déjà un compte. Mets le mot de passe que tu avais choisi, puis appuie sur « Rejoindre l'équipe »."
          : errorMessage(err));
    } finally { setBusy(false); }
  }

  return (
    <div className="auth">
      <form className="box" onSubmit={submit}>
        <div className="logo"><BrandLogo /></div>
        {info === undefined ? <p className="muted">Vérification de l'invitation…</p>
          : !info || !info.valid ? (
            <>
              <h1 style={{ fontSize: 20 }}>Invitation expirée</h1>
              <p className="muted">Ce lien a déjà été utilisé ou a expiré. Demande un nouveau lien à l'administrateur.</p>
            </>
          ) : (
            <>
              <h1 style={{ fontSize: 22, fontStyle: 'italic', fontWeight: 800 }}>Bienvenue dans l'équipe</h1>
              <p className="small muted">Tu rejoins {shopName()} en tant que <b>{ROLE[info.role]}</b>.</p>
              <p className="small muted">Une fois ton compte créé, l'administrateur devra <b>valider ton accès</b> avant que tu puisses commencer.</p>
              <label className="field"><span>Prénom et nom</span>
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" />
              </label>
              <label className="field"><span>Téléphone</span>
                <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="77 123 45 67" />
              </label>
              {signedInWithoutRole ? (
                <p className="small muted">Tu es connecté avec <b>{session?.user.email}</b>. Complète ton nom et ton téléphone pour rejoindre l'équipe avec ce compte.</p>
              ) : (<>
              <label className="field"><span>E-mail</span>
                <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
              </label>
              <label className="field"><span>{hasAccount ? 'Mot de passe' : 'Choisis un mot de passe'}</span>
                <PasswordInput value={password} onChange={setPassword} autoComplete={hasAccount ? 'current-password' : 'new-password'} />
              </label>
              <label className="row small" style={{ gap: 8 }}>
                <input type="checkbox" checked={hasAccount} onChange={(e) => setHasAccount(e.target.checked)} /> J'ai déjà un compte
              </label>
              </>)}
              {error && <div className="alert alert-ko" role="alert">{error}</div>}
              <button className="btn btn-primary" disabled={busy}>{busy ? 'Un instant…' : "Rejoindre l'équipe"}</button>
            </>
          )}
      </form>
    </div>
  );
}
