import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { askNotificationPermission } from '../../lib/notify';
import { can, homeFor, PERMS, ROLE_LABEL, type Perm } from '../../lib/perms';
import { Icon } from '../../components/ui';

/** Protège une page de l'équipe selon les droits, et n'affiche dans le menu que ce que la personne peut ouvrir. */
export function StaffLayout({ need, children }: { need: Perm; children: ReactNode }) {
  const { session, profile, loading, signOut } = useAuth();
  const loc = useLocation();
  const [perm, setPerm] = useState<string>(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);

  useEffect(() => { if (perm === 'default') askNotificationPermission().then(setPerm); }, [perm]);

  if (loading) return <div className="empty">Chargement…</div>;
  if (!session) return <Navigate to="/connexion" state={{ from: loc.pathname }} replace />;
  if (!profile || !profile.active) return <Navigate to="/connexion" replace />;
  if (!can(profile, need)) return <Navigate to={homeFor(profile)} replace />;

  const links = PERMS.filter((p) => can(profile, p.key));
  return (
    <div className="app">
      <header className="topbar">
        <div className="wrap">
          <img src="/logo-blanc.svg" alt="Yéex Ñàkk" />
          <div className="who"><b>{profile.full_name || 'Équipe'}</b>{profile.is_owner ? 'Administrateur principal' : ROLE_LABEL[profile.role]}</div>
          <button className="icon-btn" style={{ background: 'rgba(255,255,255,.12)', color: '#fff' }} onClick={signOut} aria-label="Se déconnecter">
            <Icon name="logout" />
          </button>
        </div>
      </header>
      {links.length > 1 && (
        <nav className="nav"><div className="wrap">
          {links.map((l) => <NavLink key={l.path} to={l.path} end>{l.nav}</NavLink>)}
        </div></nav>
      )}
      {perm === 'denied' && (
        <div className="banner">Les notifications sont bloquées : tu entendras le son tant que l'application est ouverte. Autorise-les dans les réglages du navigateur pour être alerté.</div>
      )}
      <main className="wrap page" style={{ flex: 1 }}>{children}</main>
    </div>
  );
}
