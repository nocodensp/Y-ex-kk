import { slugify } from './format';
import { toEmbed } from './video';
import type { Product } from './supabase';

export interface ImportedProduct {
  name: string;
  category: string;
  slug: string;
  price: number;
  old_price: number | null;
  stock: number;
  low_stock_alert: number;
  description: string;
  usage_notes: string;
  video_url: string | null;
  flash_ends_at: string | null;
  flash_end_action: 'fermer' | 'prix_normal';
  active: boolean;
  photos: string[];
}

const HEADERS = [
  'Nom du produit', 'Catégorie', 'Lien (slug)', 'Prix de vente (FCFA)', 'Prix barré (facultatif)',
  'Stock total', 'Alerte stock bas', 'Description', "Mode d'emploi", 'Vidéo URL',
  'Fin vente flash (ISO 8601)', 'Action fin vente (fermer/prix_normal)', 'Visible en ligne (Oui/Non)',
  'Photo 1 URL', 'Photo 2 URL', 'Photo 3 URL', 'Photo 4 URL',
];

const WIDTHS = [28, 22, 28, 21, 23, 14, 18, 48, 42, 38, 28, 34, 24, 42, 42, 42, 42];

const GUIDE = [
  ['Modèle du catalogue Yéex Ñàkk', 'Remplis la feuille « Produits », une ligne par produit. Garde les en-têtes de colonnes.'],
  ['Champs obligatoires', 'Nom du produit et prix de vente. Les photos peuvent être ajoutées après l’import.'],
  ['Photos', 'Tu peux coller jusqu’à 4 URL publiques (http/https). Les images intégrées au classeur ne sont pas téléversées. Sans URL, importe le produit puis ajoute ses photos dans Modifier avant de le publier.'],
  ['Prix et stock', 'Saisis des nombres en FCFA et des quantités entières. Prix barré peut rester vide. Stock vide = 0 ; alerte vide = 3.'],
  ['Lien (slug)', 'Facultatif. S’il est vide, un lien est créé depuis le nom du produit. Les liens en doublon sont refusés.'],
  ['Fin vente flash', 'Facultatif. Utilise une date ISO, par exemple 2026-12-31T18:00:00+00:00.'],
  ['Action fin vente', 'fermer ou prix_normal. Si la cellule est vide, « fermer » est appliqué.'],
  ['Visible en ligne', 'Cette colonne est informative à l’export. À l’import, tous les produits arrivent masqués, quelle que soit la valeur de cette cellule.'],
  ['Import', 'Dans Produits et stock, choisis Importer Excel puis sélectionne ce fichier rempli. Tous les produits importés restent en brouillon. Ajoute une photo et coche Visible en ligne dans Modifier pour publier.'],
];

function makeWorkbook(XLSX: typeof import('xlsx'), products: Product[] = []) {
  const wb = XLSX.utils.book_new();
  const rows = products.map((p) => [
    p.name, p.category, p.slug, p.price, p.old_price ?? '', p.stock, p.low_stock_alert,
    p.description, p.usage_notes, p.video_url ?? '', p.flash_ends_at ?? '', p.flash_end_action,
    p.active ? 'Oui' : 'Non', ...Array.from({ length: 4 }, (_, i) => p.photos[i] ?? ''),
  ]);
  const ws = XLSX.utils.aoa_to_sheet([HEADERS, ...rows]);
  ws['!cols'] = WIDTHS.map((wch) => ({ wch }));
  ws['!autofilter'] = { ref: `A1:Q${Math.max(2, rows.length + 1)}` };
  XLSX.utils.book_append_sheet(wb, ws, 'Produits');

  const guide = XLSX.utils.aoa_to_sheet(GUIDE);
  guide['!cols'] = [{ wch: 27 }, { wch: 110 }];
  XLSX.utils.book_append_sheet(wb, guide, 'Mode d’emploi');
  return wb;
}

export async function downloadProductTemplate() {
  const XLSX = await import('xlsx');
  XLSX.writeFile(makeWorkbook(XLSX), 'modele-produits-yeex-nakk.xlsx', { compression: true });
}

export async function exportProducts(products: Product[]) {
  const XLSX = await import('xlsx');
  XLSX.writeFile(makeWorkbook(XLSX, products), 'catalogue-produits-yeex-nakk.xlsx', { compression: true });
}

function normalizeHeader(value: unknown) {
  return String(value ?? '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function text(value: unknown) {
  if (value == null) return '';
  return value instanceof Date ? value.toISOString() : String(value).trim();
}

function pick(row: unknown[], headerIndexes: Map<string, number>, ...names: string[]) {
  for (const name of names) {
    const i = headerIndexes.get(name);
    if (i !== undefined) return row[i];
  }
  return '';
}

function numberValue(value: unknown, label: string, line: number, optional = false): number | null {
  if (value == null || String(value).trim() === '') return optional ? null : 0;
  const cleaned = typeof value === 'number' ? value : String(value).replace(/[\s\u00a0\u202f.,]/g, '').replace(/[^\d-]/g, '');
  if (cleaned === '') throw new Error(`Ligne ${line} : « ${label} » doit être un nombre positif ou nul.`);
  const n = typeof cleaned === 'number' ? cleaned : Number(cleaned);
  if (!Number.isFinite(n) || n < 0) throw new Error(`Ligne ${line} : « ${label} » doit être un nombre positif ou nul.`);
  return n;
}

function parseDate(value: unknown, line: number, XLSX: typeof import('xlsx')): string | null {
  if (value == null || String(value).trim() === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (typeof value === 'number') {
    const parts = XLSX.SSF.parse_date_code(value);
    if (!parts) throw new Error(`Ligne ${line} : la date de fin de vente flash est invalide.`);
    return new Date(Date.UTC(parts.y, parts.m - 1, parts.d, parts.H, parts.M, parts.S)).toISOString();
  }
  const d = new Date(String(value).trim());
  if (Number.isNaN(d.getTime())) throw new Error(`Ligne ${line} : la date de fin de vente flash est invalide.`);
  return d.toISOString();
}

function validPhotoUrl(value: string, line: number) {
  try {
    const u = new URL(value);
    if (u.protocol === 'https:' || u.protocol === 'http:') return value;
  } catch { /* URL incorrecte */ }
  throw new Error(`Ligne ${line} : une photo doit être une URL publique en http ou https.`);
}

export async function readProductsWorkbook(file: File, existingSlugs: string[]): Promise<ImportedProduct[]> {
  if (file.size > 20 * 1024 * 1024) throw new Error('Le fichier dépasse la limite de 20 Mo.');
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const ws = wb.Sheets['Produits'] ?? wb.Sheets[wb.SheetNames[0]];
  if (!ws) throw new Error('Ce classeur ne contient pas de feuille à importer.');
  const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', raw: true });
  const headerRow = grid.findIndex((r) => r.some((cell) => ['nom_du_produit', 'nom', 'name'].includes(normalizeHeader(cell))));
  if (headerRow < 0) throw new Error('Colonne « Nom du produit » introuvable. Utilise le modèle Yéex Ñàkk.');

  const indexes = new Map<string, number>();
  grid[headerRow].forEach((cell, i) => { const key = normalizeHeader(cell); if (key) indexes.set(key, i); });
  const get = (r: unknown[], ...keys: string[]) => pick(r, indexes, ...keys);
  const nameKey = ['nom_du_produit', 'nom', 'name'];
  const priceKey = ['prix_de_vente_fcfa', 'prix_de_vente', 'prix', 'price'];
  if (!nameKey.some((k) => indexes.has(k)) || !priceKey.some((k) => indexes.has(k))) {
    throw new Error('Le fichier doit contenir les colonnes « Nom du produit » et « Prix de vente (FCFA) ».');
  }

  const rows = grid.slice(headerRow + 1);
  const imported: ImportedProduct[] = [];
  const errors: string[] = [];
  const used = new Set(existingSlugs.map((s) => s.toLowerCase()));

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const line = headerRow + i + 2;
    if (r.every((cell) => text(cell) === '')) continue;
    try {
      const name = text(get(r, ...nameKey));
      if (name.length < 2) throw new Error(`Ligne ${line} : indique un nom de produit (au moins 2 caractères).`);
      const rawPrice = get(r, ...priceKey);
      if (text(rawPrice) === '') throw new Error(`Ligne ${line} : indique un prix de vente.`);
      const price = numberValue(rawPrice, 'Prix de vente', line);
      const oldPrice = numberValue(get(r, indexes.has('prix_barre_facultatif') ? 'prix_barre_facultatif' : 'prix_barre', 'ancien_prix', 'old_price'), 'Prix barré', line, true);
      const stock = numberValue(get(r, 'stock_total', 'stock', 'quantity'), 'Stock total', line) ?? 0;
      const alert = numberValue(get(r, 'alerte_stock_bas', 'alerte_stock_bas_a', 'low_stock_alert'), 'Alerte stock bas', line, true) ?? 3;
      if (!Number.isInteger(stock) || !Number.isInteger(alert)) throw new Error(`Ligne ${line} : le stock et l’alerte doivent être des nombres entiers.`);

      const requestedSlug = text(get(r, 'lien_slug', 'lien', 'slug'));
      const base = slugify(requestedSlug || name);
      if (!base) throw new Error(`Ligne ${line} : le nom ne permet pas de créer un lien produit.`);
      let slug = base;
      if (!requestedSlug) {
        let suffix = 2;
        while (used.has(slug.toLowerCase())) slug = `${base}-${suffix++}`;
      } else if (used.has(slug.toLowerCase())) {
        throw new Error(`Ligne ${line} : le lien « ${slug} » existe déjà dans le catalogue ou dans ce fichier.`);
      }
      used.add(slug.toLowerCase());

      const photos = [1, 2, 3, 4].map((n) => text(get(r, `photo_${n}_url`, `photo_${n}`))).filter(Boolean);
      const combined = text(get(r, 'photos'));
      if (combined && photos.length === 0) photos.push(...combined.split('|').map((p) => p.trim()).filter(Boolean));
      if (photos.length > 4) throw new Error(`Ligne ${line} : quatre photos maximum.`);

      const rawAction = normalizeHeader(get(r, 'action_fin_vente_fermer_prix_normal', 'action_fin_vente', 'flash_end_action'));
      const action = rawAction === 'prix_normal' ? 'prix_normal' : rawAction === '' || rawAction === 'fermer' ? 'fermer' : null;
      if (!action) throw new Error(`Ligne ${line} : l’action de fin doit être « fermer » ou « prix_normal ».`);
      const videoUrl = text(get(r, 'video_url')) || null;
      if (videoUrl && !toEmbed(videoUrl)) throw new Error(`Ligne ${line} : le lien vidéo n’est pas reconnu.`);
      imported.push({
        name, category: text(get(r, 'categorie', 'category')) || 'Divers', slug, price: price!, old_price: oldPrice,
        stock, low_stock_alert: alert, description: text(get(r, 'description')),
        usage_notes: text(get(r, 'mode_d_emploi', 'mode_d_emploi_facultatif', 'usage_notes')),
        video_url: videoUrl,
        flash_ends_at: parseDate(get(r, 'fin_vente_flash_iso_8601', 'fin_vente_flash', 'flash_ends_at'), line, XLSX),
        // Import Excel is deliberately always a draft. Publication is an explicit action in the editor.
        flash_end_action: action, active: false,
        photos: photos.map((url) => validPhotoUrl(url, line)),
      });
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  if (!rows.length || !imported.length && !errors.length) throw new Error('Aucun produit à importer : ajoute des lignes sous les en-têtes.');
  if (imported.length > 500) throw new Error('Le fichier contient plus de 500 produits. Importe-les par lots de 500 maximum.');
  if (errors.length) throw new Error(`Import annulé :\n${errors.slice(0, 12).join('\n')}${errors.length > 12 ? `\n…et ${errors.length - 12} autre(s) erreur(s).` : ''}`);
  return imported;
}
