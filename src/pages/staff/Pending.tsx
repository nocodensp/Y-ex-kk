import { useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { homeFor, useAuth } from '../../lib/auth';
import { isPending } from '../../lib/perms';
import { Icon } from '../../components/ui';
import { BrandLogo } from '../../components/BrandLogo';
import { shopName } from '../../lib/settings';

/** Compte créé avec un lien d'invitation : il attend qu'un administrateur valide l'accès. */
export default function Pending() {
  const { session, profile, loading, refreshProfile, signOut } = useAuth();

  // vérifie régulièrement : dès que l'accès est validé, la personne entre automatiquement
  useEffect(() => {
    const id = window.setInterval(() => { void refreshProfile(); }, 20000);
    return () => window.clearInterval(id);
  }, [refreshProfile]);

  if (loading) return <div className="empty">Chargement…</div>;
  if (!session) return <Navigate to="/connexion" replace />;
  if (profile && !isPending(profile) && profile.active) return <Navigate to={homeFor(profile)} replace />;

  const refused = profile && !profile.active;
  return (
    <div className="auth">
      <div className="box" style={{ display: 'grid', gap: 14, textAlign: 'center', justifyItems: 'center' }}>
        <div className="logo"><BrandLogo /></div>
        <span className="check" style={{ background: 'var(--lavande)', color: 'var(--violet)', width: 64, height: 64, borderRadius: 99, display: 'grid', placeItems: 'center' }}>
          <Icon name={refused ? 'x' : 'clock'} size={30} />
        </span>
        {refused ? (
          <>
            <h1 style={{ fontSize: 21 }}>Accès non accordé</h1>
            <p className="muted">Ta demande n'a pas été acceptée. Si c'est une erreur, contacte l'administrateur de {shopName()}.</p>
          </>
        ) : (
          <>
            <h1 style={{ fontSize: 21, fontStyle: 'italic', fontWeight: 800 }}>Compte créé, en attente de validation</h1>
            <p className="muted">Merci{profile?.full_name ? ` ${profile.full_name.split(' ')[0]}` : ''} ! Pour la sécurité de la boutique, l'administrateur doit encore <b>valider ton accès</b>. Cette page s'ouvrira toute seule dès que c'est fait.</p>
            <button className="btn btn-primary btn-block" onClick={() => void refreshProfile()}>Vérifier maintenant</button>
          </>
        )}
        <button className="btn btn-ghost btn-block" onClick={() => void signOut()}>Se déconnecter</button>
      </div>
    </div>
  );
}
