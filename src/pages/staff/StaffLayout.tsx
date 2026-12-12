import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import type { Role } from '../../lib/supabase';
import { askNotificationPermission } from '../../lib/notify';
import { Icon } from '../../components/ui';

const ROLE_LABEL: Record<Role, string> = { admin: 'Administrateur', agent: 'Téléconseiller', livreur: 'Livreur' };

const NAV: Record<Role, { to: string; label: string }[]> = {
  admin: [
    { to: '/admin', label: 'Tableau de bord' },
    { to: '/admin/commandes', label: 'Commandes' },
    { to: '/appels', label: 'Appels' },
    { to: '/admin/produits', label: 'Produits et stock' },
    { to: '/admin/equipe', label: 'Équipe' },
    { to: '/admin/zones', label: 'Zones' },
  ],
  agent: [{ to: '/appels', label: 'Appels' }],
  livreur: [{ to: '/livraison', label: 'Mes livraisons' }],
};

/** Protège une page de l'équipe et affiche la barre de navigation adaptée au rôle. */
export function StaffLayout({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { session, profile, loading, signOut } = useAuth();
  const loc = useLocation();
  const [perm, setPerm] = useState<string>(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);

  useEffect(() => { if (perm === 'default') askNotificationPermission().then(setPerm); }, [perm]);

  if (loading) return <div className="empty">Chargement…</div>;
  if (!session) return <Navigate to="/connexion" state={{ from: loc.pathname }} replace />;
  if (!profile || !profile.active) return <Navigate to="/connexion" replace />;
  if (!roles.includes(profile.role)) {
    const home = profile.role === 'admin' ? '/admin' : profile.role === 'agent' ? '/appels' : '/livraison';
    return <Navigate to={home} replace />;
  }

  const links = NAV[profile.role];
  return (
    <div className="app">
      <header className="topbar">
        <div className="wrap">
          <img src="/logo-blanc.svg" alt="Yéex Ñàkk" />
          <div className="who"><b>{profile.full_name || 'Équipe'}</b>{ROLE_LABEL[profile.role]}</div>
          <button className="icon-btn" style={{ background: 'rgba(255,255,255,.12)', color: '#fff' }} onClick={signOut} aria-label="Se déconnecter">
            <Icon name="logout" />
          </button>
        </div>
      </header>
      {links.length > 1 && (
        <nav className="nav"><div className="wrap">
          {links.map((l) => <NavLink key={l.to} to={l.to} end>{l.label}</NavLink>)}
        </div></nav>
      )}
      {perm === 'denied' && (
        <div className="banner">Les notifications sont bloquées : tu entendras le son tant que l'application est ouverte. Autorise-les dans les réglages du navigateur pour être alerté.</div>
      )}
      <main className="wrap page" style={{ flex: 1 }}>{children}</main>
    </div>
  );
}
