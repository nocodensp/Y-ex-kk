import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { can, homeFor, isPending, PERMS, ROLE_LABEL, type Perm } from '../../lib/perms';
import { enablePush, pushState, type PushState } from '../../lib/push';
import { errorMessage } from '../../lib/supabase';
import { Icon } from '../../components/ui';
import { ThemeSwitch } from '../../lib/theme';
import { StaffBell } from '../../components/StaffBell';

/** Protège une page de l'équipe selon les droits, et n'affiche dans le menu que ce que la personne peut ouvrir. */
export function StaffLayout({ need, children }: { need: Perm; children: ReactNode }) {
  const { session, profile, loading, signOut } = useAuth();
  const loc = useLocation();
  const [push, setPush] = useState<PushState | null>(null);
  // sur téléphone, l'onglet de la page ouverte reste visible dans le menu
  useEffect(() => {
    const a = document.querySelector<HTMLElement>('.nav a.active');
    const nav = a?.closest<HTMLElement>('.nav');
    if (a && nav) nav.scrollTo({ left: a.offsetLeft - (nav.clientWidth - a.clientWidth) / 2 });
  }, [loc.pathname, profile]);
  const [pushErr, setPushErr] = useState<string | null>(null);
  const [pushEnabledFeedback, setPushEnabledFeedback] = useState(false);
  const [hideBanner, setHideBanner] = useState(() => { try { return localStorage.getItem('yn-hide-notif') === '1'; } catch { return false; } });

  useEffect(() => {
    if (!profile) return;
    pushState().then(async (s) => {
      setPush(s);
      // déjà autorisé : on s'assure que ce téléphone est bien enregistré pour ce compte
      if (s === 'on') enablePush(profile.id).catch(() => { /* réessayé à la prochaine ouverture */ });
    }).catch(() => setPush('unsupported'));
  }, [profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <div className="empty">Chargement…</div>;
  if (!session) return <Navigate to="/connexion" state={{ from: loc.pathname }} replace />;
  if (profile && isPending(profile)) return <Navigate to="/en-attente" replace />;
  if (!profile || !profile.active) return <Navigate to="/connexion" replace />;
  if (!can(profile, need)) return <Navigate to={homeFor(profile)} replace />;

  async function activate() {
    setPushErr(null);
    try {
      const state = await enablePush(profile!.id);
      setPush(state);
      if (state === 'on') {
        setPushEnabledFeedback(true);
        window.setTimeout(() => setPushEnabledFeedback(false), 3500);
      }
    } catch (e) { setPushErr(errorMessage(e)); }
  }
  const hide = () => { setHideBanner(true); try { localStorage.setItem('yn-hide-notif', '1'); } catch { /* */ } };

  const links = PERMS.filter((p) => can(profile, p.key));
  if (can(profile, 'commandes')) links.push({ key: 'commandes', label: 'Règlements livreurs', help: 'Suit les frais de livraison dus aux livreurs et les versements effectués.', path: '/admin/paiements', nav: 'Paiements' });
  return (
    <div className="app">
      <header className="topbar">
        <div className="wrap">
          <img src="/logo-blanc.svg" alt="Yéex Ñàkk" />
          <div className="who"><b>{profile.full_name || 'Équipe'}</b>{profile.is_owner ? 'Administrateur principal' : ROLE_LABEL[profile.role]}</div>
          <Link className="icon-btn staff-shop-btn" to="/" style={{ background: 'rgba(255,255,255,.12)', color: '#fff' }} aria-label="Voir la boutique" title="Voir la boutique">
            <Icon name="store" />
          </Link>
          <StaffBell userId={profile.id} />
          <ThemeSwitch />
          <button className="icon-btn" style={{ background: 'rgba(255,255,255,.12)', color: '#fff' }} onClick={signOut} aria-label="Se déconnecter">
            <Icon name="logout" />
          </button>
        </div>
        {/* le menu fait partie de la barre du haut : il reste visible quand on fait défiler la page */}
        {links.length > 1 && (
          <nav className="nav"><div className="wrap">
            {links.map((l) => <NavLink key={l.path} to={l.path} end>{l.nav}</NavLink>)}
          </div></nav>
        )}
      </header>
      {push === 'off' && (
        <div className="banner banner-cta" role="status">
          <span><b>Active les alertes sur cet appareil</b> pour être prévenu des commandes, même application fermée.</span>
          <button className="btn btn-primary btn-sm" onClick={activate}><Icon name="bell" size={16} /> Activer</button>
        </div>
      )}
      {pushEnabledFeedback && push === 'on' && (
        <div className="banner banner-enabled" role="status"><Icon name="check" size={18} /> Alertes activées sur cet appareil.</div>
      )}
      {push === 'ios-install' && !hideBanner && (
        <div className="banner" role="status">
          <span>Sur iPhone : touche <b>Partager</b> puis <b>Sur l'écran d'accueil</b>, et ouvre l'application depuis l'icône pour recevoir les alertes.</span>
          <button onClick={hide} aria-label="Masquer ce message">×</button>
        </div>
      )}
      {push === 'denied' && !hideBanner && (
        <div className="banner" role="status">
          <span>Notifications bloquées : seul le son t'alerte quand l'application est ouverte. Autorise-les dans les réglages de cet appareil ou du navigateur.</span>
          <button onClick={hide} aria-label="Masquer ce message">×</button>
        </div>
      )}
      {push === 'unsupported' && (
        <div className="banner" role="status">Ce navigateur ne prend pas en charge les alertes push. Essaie Chrome, Edge ou Safari récent sur cet appareil.</div>
      )}
      {pushErr && <div className="banner">{pushErr}</div>}
      <main className="wrap page" style={{ flex: 1 }}>{children}</main>
    </div>
  );
}
