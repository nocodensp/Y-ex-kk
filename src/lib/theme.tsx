import { useState } from 'react';

export type Theme = 'clair' | 'gris' | 'sombre';
const THEMES: { key: Theme; label: string; color: string }[] = [
  { key: 'clair', label: 'Thème clair', color: '#4A0B73' },
  { key: 'gris', label: 'Thème gris, plus doux pour les yeux', color: '#3A3F48' },
  { key: 'sombre', label: 'Thème sombre', color: '#1C1A21' },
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

/** Trois pastilles pour choisir le thème ; le choix est gardé sur l'appareil */
export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>(currentTheme);
  return (
    <div className="theme-switch" role="group" aria-label="Choisir le thème">
      {THEMES.map((t) => (
        <button key={t.key} type="button" className={`t-${t.key}`} title={t.label} aria-label={t.label} aria-pressed={theme === t.key}
          onClick={() => { applyTheme(t.key); setTheme(t.key); }} />
      ))}
    </div>
  );
}
