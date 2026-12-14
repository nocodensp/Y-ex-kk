/** Couleurs et logo de la boutique, réglés dans Réglages › Boutique et appliqués à tout le site (3 thèmes). */

export interface Brand {
  /** couleur principale : barre du haut, boutons, titres */
  primary: string;
  /** couleur d'action : boutons « Commander », prix barrés, dégradés (début) */
  accent: string;
  /** seconde couleur d'action : fin des dégradés, badges de remise */
  accent2: string;
  /** couleur « flash » : badges vente flash, étoiles, mises en avant */
  flash: string;
}

export const DEFAULT_BRAND: Brand = { primary: '#4A0B73', accent: '#FF7A00', accent2: '#FF5A1F', flash: '#FFC107' };

export const BRAND_PRESETS: { key: string; label: string; brand: Brand }[] = [
  { key: 'origine', label: 'Yéex Ñàkk (origine)', brand: DEFAULT_BRAND },
  { key: 'ocean', label: 'Bleu océan', brand: { primary: '#0B3A73', accent: '#00A6D6', accent2: '#0077C8', flash: '#FFD23F' } },
  { key: 'foret', label: 'Vert forêt', brand: { primary: '#0E5A3A', accent: '#F2A900', accent2: '#E07B00', flash: '#FFE066' } },
  { key: 'bordeaux', label: 'Bordeaux', brand: { primary: '#6B0F2A', accent: '#E8A33D', accent2: '#D9792B', flash: '#FFD166' } },
  { key: 'noir', label: 'Noir et or', brand: { primary: '#1F1B24', accent: '#D4A23A', accent2: '#B8822A', flash: '#F3D27A' } },
  { key: 'corail', label: 'Corail', brand: { primary: '#2B2D6E', accent: '#FF6B5B', accent2: '#F0476B', flash: '#FFC857' } },
];

export const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);

export function normalizeBrand(b: Partial<Brand> | null | undefined): Brand {
  const o = b ?? {};
  return {
    primary: isHex(o.primary) ? o.primary.toUpperCase() : DEFAULT_BRAND.primary,
    accent: isHex(o.accent) ? o.accent.toUpperCase() : DEFAULT_BRAND.accent,
    accent2: isHex(o.accent2) ? o.accent2.toUpperCase() : DEFAULT_BRAND.accent2,
    flash: isHex(o.flash) ? o.flash.toUpperCase() : DEFAULT_BRAND.flash,
  };
}

export const sameBrand = (a: Brand, b: Brand) => a.primary === b.primary && a.accent === b.accent && a.accent2 === b.accent2 && a.flash === b.flash;

// ---------------------------------------------------------------- calcul des couleurs
type RGB = [number, number, number];
const rgb = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const hex = ([r, g, b]: RGB) => '#' + [r, g, b].map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('').toUpperCase();
/** mélange : part de `a` (0 à 1) dans `b` */
export const mix = (a: string, b: string, part: number) => { const x = rgb(a), y = rgb(b); return hex([0, 1, 2].map((i) => x[i] * part + y[i] * (1 - part)) as RGB); };
const lum = (h: string) => { const c = rgb(h).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
/** contraste entre deux couleurs (1 à 21 ; 4,5 = texte bien lisible, 3 = gros texte lisible) */
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
/** assombrit jusqu'à ce que le texte blanc soit lisible dessus */
export function darkenForWhite(h: string, target = 4.5) { let c = h; for (let i = 0; i < 40 && contrast(c, '#FFFFFF') < target; i++) c = mix(c, '#000000', 0.94); return c; }
/** éclaircit jusqu'à ce que le texte foncé soit lisible dessus */
export function lightenForDark(h: string, dark: string, target = 4.5) { let c = h; for (let i = 0; i < 40 && contrast(c, dark) < target; i++) c = mix(c, '#FFFFFF', 0.92); return c; }

/** Toutes les variables de couleur des 3 thèmes, déduites des 4 couleurs choisies. */
export function brandCss(b: Brand): string {
  if (sameBrand(b, DEFAULT_BRAND)) return '';
  const P = b.primary;
  const nuit = mix(P, '#000000', 0.55);
  const vars = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `--${k}:${v};`).join('');
  const commun = { orange: b.accent, braise: b.accent2, flash: b.flash, marque: P };
  const clair = vars({
    ...commun, violet: P, 'violet-txt': P, header: P, nuit,
    lavande: mix(P, '#FFFFFF', 0.06), ligne: mix(P, '#FFFFFF', 0.17), 'surface-2': mix(P, '#FFFFFF', 0.025),
    lilas: mix(P, '#6E6A78', 0.22), encre: mix(P, '#16121C', 0.12),
  });
  const gris = vars({ ...commun, violet: P, 'violet-txt': mix(P, '#1F232A', 0.7) });
  const sombre = vars({ ...commun, violet: mix(P, '#FFFFFF', 0.78), 'violet-txt': mix(P, '#FFFFFF', 0.3) });
  return `html:root{${clair}}html:root[data-theme="gris"]{${gris}}html:root[data-theme="sombre"]{${sombre}}`;
}

// ---------------------------------------------------------------- application à la page
const CSS_KEY = 'yn-brand-css';
const ICON_KEY = 'yn-brand-icon';

/** Pose les couleurs (et l'icône d'onglet) sur la page. `persist` garde le réglage pour l'ouverture suivante (pas de flash de couleur). */
export function applyBrand(b: Brand, iconUrl: string | null, persist = true) {
  const css = brandCss(b);
  let el = document.getElementById('yn-brand') as HTMLStyleElement | null;
  if (!el) { el = document.createElement('style'); el.id = 'yn-brand'; document.head.appendChild(el); }
  if (el.textContent !== css) el.textContent = css;
  if (persist) {
    try { if (css) localStorage.setItem(CSS_KEY, css); else localStorage.removeItem(CSS_KEY); } catch { /* */ }
    try { if (iconUrl) localStorage.setItem(ICON_KEY, iconUrl); else localStorage.removeItem(ICON_KEY); } catch { /* */ }
  }
  const icon = iconUrl || '/favicon.svg';
  const link = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
  if (link && link.getAttribute('href') !== icon) { link.href = icon; link.type = iconUrl ? 'image/png' : 'image/svg+xml'; }
  const apple = document.querySelector('link[rel="apple-touch-icon"]') as HTMLLinkElement | null;
  const appleIcon = iconUrl || '/icons/icon-192.png';
  if (apple && apple.getAttribute('href') !== appleIcon) apple.href = appleIcon;
  syncThemeColor();
}

/** Couleur de la barre du téléphone : celle de la barre du haut du thème en cours */
export function syncThemeColor() {
  const c = getComputedStyle(document.documentElement).getPropertyValue('--header').trim();
  if (c) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', c);
}

// ---------------------------------------------------------------- couleurs du logo
/** Les couleurs dominantes d'une image (sans le blanc, le noir et la transparence), de la plus présente à la moins présente. */
export async function logoColors(src: string, max = 6): Promise<string[]> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  await img.decode();
  const W = 96, H = Math.max(1, Math.round((96 * (img.naturalHeight || 96)) / (img.naturalWidth || 96)));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const buckets = new Map<string, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b, a] = [d[i], d[i + 1], d[i + 2], d[i + 3]];
    if (a < 160) continue;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mn > 235 || mx < 22) continue; // blanc ou noir
    if (mx - mn < 18 && mx > 200) continue; // gris très clair
    const k = `${r >> 4}-${g >> 4}-${b >> 4}`;
    const e = buckets.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++; e.r += r; e.g += g; e.b += b; buckets.set(k, e);
  }
  const all = [...buckets.values()].sort((x, y) => y.n - x.n).map((e) => hex([e.r / e.n, e.g / e.n, e.b / e.n]));
  const out: string[] = [];
  for (const c of all) {
    if (out.every((o) => dist(o, c) > 60)) out.push(c);
    if (out.length >= max) break;
  }
  return out;
}
const dist = (a: string, b: string) => { const x = rgb(a), y = rgb(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };

/** Propose les 4 couleurs à partir de celles du logo : la plus foncée en principale, les plus vives en couleurs d'action. */
export function brandFromLogo(colors: string[]): Brand | null {
  if (!colors.length) return null;
  const byDark = [...colors].sort((a, b) => lum(a) - lum(b));
  const primary = darkenForWhite(byDark[0]);
  const vivid = colors.filter((c) => c !== byDark[0]).sort((a, b) => sat(b) - sat(a));
  const accent = vivid[0] ?? DEFAULT_BRAND.accent;
  const accent2 = vivid[1] ?? mix(accent, '#000000', 0.85);
  const flash = [...colors].sort((a, b) => lum(b) - lum(a))[0] ?? DEFAULT_BRAND.flash;
  return normalizeBrand({ primary, accent, accent2, flash: flash === accent ? mix(accent, '#FFFF00', 0.6) : flash });
}
const sat = (h: string) => { const [r, g, b] = rgb(h); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx === 0 ? 0 : (mx - mn) / mx; };

/** Pendant l'édition des couleurs, l'aperçu en direct ne doit pas être écrasé par un rechargement des réglages. */
export const brandState = { previewing: false };
