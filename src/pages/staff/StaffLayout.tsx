import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { can, homeFor, isPending, PERMS, ROLE_LABEL, type Perm } from '../../lib/perms';
import { enablePush, pushState, type PushState } from '../../lib/push';
import { errorMessage } from '../../lib/supabase';
import { Icon } from '../../components/ui';
import { applyTheme, currentTheme, ThemeSwitch, THEMES, type Theme } from '../../lib/theme';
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
          {/* grand écran : tout est affiché ; petit écran : seule la cloche reste, le reste passe dans le menu */}
          <div className="who top-wide"><b>{profile.full_name || 'Équipe'}</b>{profile.is_owner ? 'Administrateur principal' : ROLE_LABEL[profile.role]}</div>
          <Link className="icon-btn staff-shop-btn top-wide" to="/" style={{ background: 'rgba(255,255,255,.12)', color: '#fff' }} aria-label="Voir la boutique" title="Voir la boutique">
            <Icon name="store" />
          </Link>
          <StaffBell userId={profile.id} />
          <div className="top-wide"><ThemeSwitch /></div>
          <button className="icon-btn top-wide" style={{ background: 'rgba(255,255,255,.12)', color: '#fff' }} onClick={signOut} aria-label="Se déconnecter">
            <Icon name="logout" />
          </button>
          <StaffMenu name={profile.full_name || 'Équipe'} role={profile.is_owner ? 'Administrateur principal' : ROLE_LABEL[profile.role]} onSignOut={signOut} />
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

/** Menu unique des petits écrans : nom, boutique, thème et déconnexion */
function StaffMenu({ name, role, onSignOut }: { name: string; role: string; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const ref = useRef<HTMLDivElement>(null);
  const loc = useLocation();
  useEffect(() => { setOpen(false); }, [loc.pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '•';
  return (
    <div className="staff-menu top-narrow" ref={ref}>
      <button type="button" className="staff-menu-btn" aria-label="Menu" aria-haspopup="true" aria-expanded={open} onClick={() => { setTheme(currentTheme()); setOpen(!open); }}>
        <span className="staff-avatar" aria-hidden="true">{initials}</span>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
      </button>
      {open && (
        <div className="staff-menu-pop" role="menu" aria-label="Menu du compte">
          <div className="staff-menu-who"><b>{name}</b><small>{role}</small></div>
          <Link className="staff-menu-item" role="menuitem" to="/"><Icon name="store" size={18} /> Voir la boutique</Link>
          <div className="staff-menu-sep" />
          <b className="staff-menu-title">Thème</b>
          <div className="staff-menu-themes" role="group" aria-label="Thème">
            {THEMES.map((t) => (
              <button key={t.key} type="button" role="menuitemradio" aria-checked={theme === t.key} className={`staff-theme ${theme === t.key ? 'on' : ''}`}
                onClick={() => { applyTheme(t.key); setTheme(t.key); }}>
                <span className={`theme-preview t-${t.key}`} aria-hidden="true"><i /><i /><i /></span>{t.label}
              </button>
            ))}
          </div>
          <div className="staff-menu-sep" />
          <button type="button" className="staff-menu-item staff-menu-out" role="menuitem" onClick={onSignOut}><Icon name="logout" size={18} /> Se déconnecter</button>
        </div>
      )}
    </div>
  );
}
