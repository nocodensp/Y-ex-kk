import { useEffect, useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { supabase, errorMessage } from '../../lib/supabase';
import { homeForRole, useAuth } from '../../lib/auth';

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

  useEffect(() => {
    supabase.rpc('has_admin').then(({ data }) => {
      setHasAdmin(Boolean(data));
      if (data === false) setMode('setup');
    });
  }, []);

  if (!loading && session && profile?.active) return <Navigate to={homeForRole(profile.role)} replace />;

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
        <div className="logo"><img src="/logo-blanc.svg" alt="Yéex Ñàkk" /></div>
        {noProfile ? (
          <>
            <h1 style={{ fontSize: 20 }}>Compte sans accès</h1>
            <p className="muted">Ce compte n'a pas encore de rôle. Demande un lien d'invitation à l'administrateur.</p>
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
              <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8}
                autoComplete={mode === 'setup' ? 'new-password' : 'current-password'} />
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
