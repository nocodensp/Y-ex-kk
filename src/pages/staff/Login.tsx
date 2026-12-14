import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { INVITE_KEY } from './Join';
import { supabase, errorMessage } from '../../lib/supabase';
import { homeFor, useAuth } from '../../lib/auth';
import { PasswordInput } from '../../components/ui';
import { BrandLogo } from '../../components/BrandLogo';

/** Connexion de l'équipe. Si aucun administrateur n'existe encore, propose de créer le premier compte. */
export default function Login() {
  const { session, profile, loading, refreshProfile, signOut } = useAuth();
  const [hasAdmin, setHasAdmin] = useState<boolean | null>(null);
  const [mode, setMode] = useState<'login' | 'setup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inviteLink, setInviteLink] = useState('');
  const nav = useNavigate();
  const savedInvite = (() => { try { return localStorage.getItem(INVITE_KEY); } catch { return null; } })();

  /** reprend une inscription interrompue : le lien d'invitation rattache ce compte à l'équipe */
  function resumeInvite(raw: string) {
    const t = raw.trim().match(/rejoindre\/([^/?#\s]+)/)?.[1] ?? raw.trim();
    if (t) nav(`/rejoindre/${encodeURIComponent(t)}`);
  }

  useEffect(() => {
    supabase.rpc('has_admin').then(({ data }) => {
      setHasAdmin(Boolean(data));
      if (data === false) setMode('setup');
    });
  }, []);

  if (!loading && session && profile?.active) return <Navigate to={homeFor(profile)} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        if (!data.session) throw new Error("Compte créé : désactive la confirmation par e-mail dans Supabase (Auth > Providers > Email), puis connecte-toi.");
        const r = await supabase.rpc('claim_first_admin', { p_full_name: name });
        if (r.error) throw r.error;
      }
      await refreshProfile();
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg.startsWith('Compte créé') ? msg : errorMessage(err));
    } finally { setBusy(false); }
  }

  const noProfile = !loading && session && !profile;

  return (
    <div className="auth">
      <form className="box" onSubmit={submit}>
        <div className="logo"><BrandLogo /></div>
        {noProfile ? (
          <>
            <h1 style={{ fontSize: 20 }}>Compte sans accès</h1>
            <p className="muted">Ce compte n'est rattaché à aucune équipe. Si tu t'es inscrit avec un lien d'invitation, termine ton inscription : tu auras les accès choisis par l'administrateur.</p>
            {savedInvite ? (
              <button type="button" className="btn btn-primary" onClick={() => resumeInvite(savedInvite)}>Terminer mon inscription</button>
            ) : (
              <>
                <label className="field"><span>Lien d'invitation reçu</span>
                  <input className="input" value={inviteLink} onChange={(e) => setInviteLink(e.target.value)} placeholder="https://yeexnakk.com/rejoindre/…" />
                </label>
                <button type="button" className="btn btn-primary" disabled={!inviteLink.trim()} onClick={() => resumeInvite(inviteLink)}>Terminer mon inscription</button>
              </>
            )}
            <button type="button" className="btn btn-ghost" onClick={signOut}>Se déconnecter</button>
          </>
        ) : (
          <>
            <h1 style={{ fontSize: 22, fontStyle: 'italic', fontWeight: 800 }}>
              {mode === 'setup' ? 'Créer le compte administrateur' : 'Espace équipe'}
            </h1>
            {mode === 'setup' && <p className="small muted">Première utilisation : ce compte aura tous les droits. Tu inviteras ensuite ton équipe.</p>}
            {mode === 'setup' && (
              <label className="field"><span>Ton nom</span>
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" />
              </label>
            )}
            <label className="field"><span>E-mail</span>
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
            </label>
            <label className="field"><span>Mot de passe</span>
              <PasswordInput value={password} onChange={setPassword} autoComplete={mode === 'setup' ? 'new-password' : 'current-password'} />
              {mode === 'setup' && <small>8 caractères minimum.</small>}
            </label>
            {error && <div className="alert alert-ko" role="alert">{error}</div>}
            <button className="btn btn-primary" disabled={busy || hasAdmin === null}>{busy ? 'Un instant…' : mode === 'setup' ? 'Créer mon compte' : 'Se connecter'}</button>
          </>
        )}
      </form>
    </div>
  );
}
