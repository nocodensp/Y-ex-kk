import { useEffect, useRef, useState } from 'react';

export type Theme = 'clair' | 'gris' | 'sombre';
export const THEMES: { key: Theme; label: string; help: string; color: string }[] = [
  { key: 'clair', label: 'Clair', help: 'Blanc et violet', color: '#4A0B73' },
  { key: 'gris', label: 'Gris', help: 'Plus doux pour les yeux', color: '#3A3F48' },
  { key: 'sombre', label: 'Sombre', help: 'Fond noir, idéal le soir', color: '#1C1A21' },
];

export function currentTheme(): Theme {
  try { const t = localStorage.getItem('yn-theme'); if (t === 'gris' || t === 'sombre') return t; } catch { /* */ }
  return 'clair';
}

export function applyTheme(t: Theme) {
  const root = document.documentElement;
  if (t === 'clair') delete root.dataset.theme; else root.dataset.theme = t;
  try { localStorage.setItem('yn-theme', t); } catch { /* */ }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEMES.find((x) => x.key === t)!.color);
}

/** Bouton « Thème » de la barre du haut : ouvre un petit menu avec les 3 thèmes ; le choix reste sur l'appareil */
export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="theme-menu" ref={ref}>
      <button type="button" className="theme-btn" aria-label="Thème" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={`theme-dot t-${theme}`} aria-hidden="true" />
        <span className="theme-label">Thème</span>
        <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" /></svg>
      </button>
      {open && (
        <div className="theme-pop" role="menu" aria-label="Choisir un thème">
          <b className="theme-pop-title">Choisir un thème</b>
          {THEMES.map((t) => (
            <button key={t.key} type="button" role="menuitemradio" aria-checked={theme === t.key}
              className={`theme-opt ${theme === t.key ? 'on' : ''}`}
              onClick={() => { applyTheme(t.key); setTheme(t.key); setOpen(false); }}>
              <span className={`theme-preview t-${t.key}`} aria-hidden="true"><i /><i /><i /></span>
              <span className="theme-opt-text"><b>{t.label}</b><small>{t.help}</small></span>
              {theme === t.key && <span className="theme-check" aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
