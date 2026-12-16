import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { OrderStatus } from '../lib/supabase';
import { STATUS_LABEL } from '../lib/format';

export type IconName = 'search' | 'info' | 'up' | 'users' | 'calendar' | 'tag' | 'download' | 'refresh' | 'external' | 'alert' | 'target' | 'sun' | 'key' | 'edit' | 'trash' | 'bolt' | 'phone' | 'wa' | 'truck' | 'wallet' | 'shield' | 'check' | 'x' | 'pin' | 'msg' | 'mail' | 'back' | 'bell' | 'copy' | 'logout' | 'plus' | 'clock' | 'store' | 'home' | 'cart' | 'box' | 'chart' | 'gear' | 'spark' | 'chevron' | 'down';

const PATHS: Record<IconName, ReactNode> = {
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>,
  up: <><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  tag: <><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="8.5" r="1.5" /></>,
  download: <><path d="M12 4v11M7 10l5 5 5-5" /><path d="M4 20h16" /></>,
  refresh: <><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 4v7h-7" /></>,
  external: <><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></>,
  alert: <><path d="M12 3 2 20h20z" /><path d="M12 10v4M12 17h.01" /></>,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  key: <><circle cx="8" cy="15" r="4" /><path d="M11 12l9-9M17 6l3 3M15 8l2 2" /></>,
  edit: <><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></>,
  trash: <><path d="M4 7h16M10 11v6M14 11v6" /><path d="M6 7l1 13h10l1-13M9 7V4h6v3" /></>,
  bolt: <path d="M13 2 4 14h7l-1 8 9-12h-7z" fill="currentColor" stroke="none" />,
  phone: <path d="M5 3h3l2 5-2.5 1.5a11 11 0 0 0 7 7L16 14l5 2v3a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2" />,
  wa: <><path d="M3.5 20.5 5 16a8.5 8.5 0 1 1 3 3z" /><path d="M9 9.5c.3 2 2.5 4.2 4.5 4.5l1-1.2 1.8.8c-.2 1-1 1.7-2 1.6-3.2-.4-6-3.2-6.4-6.4-.1-1 .6-1.8 1.6-2l.8 1.8z" /></>,
  truck: <><path d="M2 6h11v10H2zM13 9h4l4 4v3h-8z" /><circle cx="6" cy="18" r="2" /><circle cx="17" cy="18" r="2" /></>,
  wallet: <><path d="M3 7a2 2 0 0 1 2-2h13v4" /><path d="M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2z" /><circle cx="16" cy="14.5" r="1.2" /></>,
  shield: <><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" /><path d="m8.5 12 2.5 2.5 4.5-5" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  pin: <><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></>,
  msg: <path d="M4 5h16v11H8l-4 4z" />,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  back: <path d="M15 5l-7 7 7 7" />,
  bell: <><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z" /><path d="M10 21h4" /></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></>,
  logout: <><path d="M15 4h4v16h-4" /><path d="M10 8l-4 4 4 4M6 12h10" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  home: <><path d="M4 11 12 4l8 7" /><path d="M6 10v10h12V10" /><path d="M10 20v-5h4v5" /></>,
  cart: <><path d="M3 4h2l2.4 11h10.2L20 8H6.2" /><circle cx="9" cy="19" r="1.5" /><circle cx="17" cy="19" r="1.5" /></>,
  box: <><path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z" /><path d="M3 7.5 12 12l9-4.5M12 12v9" /></>,
  chart: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" /></>,
  spark: <><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" /></>,
  chevron: <path d="M9 5l7 7-7 7" />,
  down: <path d="M6 9l6 6 6-6" />,
  store: <><path d="M4 9 5.5 4h13L20 9" /><path d="M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9" /><path d="M5.5 11.5V20h13v-8.5" /><path d="M10 20v-5h4v5" /></>,
};

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PATHS[name]}</svg>
  );
}

export const StatusPill = ({ status }: { status: OrderStatus }) => (
  <span className={`pill st-${status}`}>{STATUS_LABEL[status]}</span>
);

export function FlashBadge({ label = 'Vente flash' }: { label?: string }) {
  return <span className="badge-flash"><Icon name="bolt" size={14} /><span>{label}</span></span>;
}

/** Compte à rebours relié à une heure de fin réelle */
export function Countdown({ until, onEnd }: { until: string; onEnd?: () => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const left = Math.max(0, new Date(until).getTime() - now);
  useEffect(() => { if (left === 0) onEnd?.(); }, [left === 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const h = Math.floor(left / 3600000), m = Math.floor(left / 60000) % 60, s = Math.floor(left / 1000) % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  const days = Math.floor(h / 24);
  return (
    <div className="cd" role="timer" aria-label={`Fin dans ${h} heures ${m} minutes`}>
      {days > 0
        ? <><span className="c"><b>{p(days)}</b><span>J</span></span><span className="sep">:</span>
            <span className="c"><b>{p(h % 24)}</b><span>H</span></span><span className="sep">:</span>
            <span className="c"><b>{p(m)}</b><span>MIN</span></span></>
        : <><span className="c"><b>{p(h)}</b><span>H</span></span><span className="sep">:</span>
            <span className="c"><b>{p(m)}</b><span>MIN</span></span><span className="sep">:</span>
            <span className="c"><b>{p(s)}</b><span>S</span></span></>}
    </div>
  );
}

export function StockMeter({ available, total }: { available: number; total: number }) {
  if (available <= 0) return <p className="stock-txt" style={{ color: 'var(--ko)' }}>Épuisé</p>;
  const pct = total > 0 ? Math.max(6, Math.min(100, (available / total) * 100)) : 100;
  return (
    <div className="stock">
      <span className="stock-txt">{available <= 10 ? <>Plus que <b>{available}</b> en stock</> : <>En stock</>}</span>
      {available <= 10 && <div className="rail"><i style={{ width: `${pct}%` }} /></div>}
    </div>
  );
}

/**
 * Bloque la page derrière une fenêtre. Sur iPhone, « overflow: hidden » ne suffit pas :
 * la page glisse encore sous le doigt. On la fige (position fixe) puis on revient au même endroit.
 */
let pageLocks = 0;
let lockedY = 0;
export function lockPageScroll() {
  if (pageLocks++ === 0) {
    lockedY = window.scrollY;
    Object.assign(document.body.style, { position: 'fixed', top: `-${lockedY}px`, left: '0', right: '0', width: '100%', overflow: 'hidden' });
  }
  let done = false;
  return () => {
    if (done) return; done = true;
    if (--pageLocks === 0) {
      const b = document.body.style;
      b.position = ''; b.top = ''; b.left = ''; b.right = ''; b.width = ''; b.overflow = '';
      window.scrollTo(0, lockedY);
    }
  };
}

export function Modal({ children, onClose, label, wide = false }: { children: ReactNode; onClose: () => void; label: string; wide?: boolean }) {
  const overlayRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    const unlock = lockPageScroll();
    const viewport = window.visualViewport;
    const updateViewport = () => {
      const overlay = overlayRef.current;
      if (!overlay) return;
      // sur grand écran la page est agrandie (zoom) : on ramène la mesure de l'écran à l'échelle de la page
      const z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
      overlay.style.setProperty('--modal-visible-height', `${(viewport?.height ?? window.innerHeight) / z}px`);
      overlay.style.setProperty('--modal-visible-top', `${(viewport?.offsetTop ?? 0) / z}px`);
    };
    updateViewport();
    window.addEventListener('resize', updateViewport);
    window.addEventListener('orientationchange', updateViewport);
    viewport?.addEventListener('resize', updateViewport);
    viewport?.addEventListener('scroll', updateViewport);
    return () => {
      window.removeEventListener('keydown', k);
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('orientationchange', updateViewport);
      viewport?.removeEventListener('resize', updateViewport);
      viewport?.removeEventListener('scroll', updateViewport);
      unlock();
    };
  }, [onClose]);
  return (
    createPortal(
      <div className="overlay" ref={overlayRef} onClick={onClose}>
        <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}>
          {children}
        </div>
      </div>,
      document.body,
    )
  );
}

/** Champ mot de passe avec un bouton œil pour afficher ce qu'on a tapé */
export function PasswordInput({ value, onChange, autoComplete, minLength = 8 }: {
  value: string; onChange: (v: string) => void; autoComplete: string; minLength?: number;
}) {
  const [show, setShow] = useState(false);
  return (
    <div style={{ position: 'relative' }}>
      <input className="input" type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)}
        required minLength={minLength} autoComplete={autoComplete} style={{ paddingRight: 52 }} />
      <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} aria-pressed={show}
        style={{ position: 'absolute', right: 4, top: '50%', transform: 'translateY(-50%)', width: 44, height: 40, border: 0, background: 'transparent', color: 'var(--lilas)', cursor: 'pointer', display: 'grid', placeItems: 'center', borderRadius: 8 }}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
          {show && <path d="M3 3l18 18" />}
        </svg>
      </button>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><b>{title}</b>{children}</div>;
}

export function Spinner() {
  return <div className="empty"><span className="muted">Chargement…</span></div>;
}
