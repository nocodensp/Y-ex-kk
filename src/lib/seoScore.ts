import { fcfa } from './format';

/** Ce que le score regarde dans une fiche produit. */
export interface SeoInput {
  name: string; slug: string; description: string; usage_notes: string; category: string;
  price: number; old_price: number | null; photos: number; video_url: string | null;
  keyword: string;
  /** descriptions des autres produits, pour repérer les textes copiés-collés */
  others?: string[];
}

export interface SeoCheck { ok: boolean; text: string; points: number; max: number }
export interface SeoSection { key: string; label: string; score: number; max: number; checks: SeoCheck[] }
export interface SeoResult { total: number; level: 'bon' | 'moyen' | 'faible'; sections: SeoSection[]; googleTitle: string }

const norm = (s: string) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const words = (s: string) => norm(s).split(' ').filter(Boolean);
const has = (hay: string, needle: string) => !!needle && ` ${norm(hay)} `.includes(` ${norm(needle)} `);

/** Titre affiché par Google, identique à celui que fabrique le serveur. */
export function googleTitle(name: string, price: number, oldPrice: number | null) {
  const pct = oldPrice && oldPrice > price ? Math.round((1 - price / oldPrice) * 100) : 0;
  return `${name || 'Nom du produit'} à ${fcfa(price)}${pct ? ` (−${pct} %)` : ''} — Dakar | Yéex Ñàkk`;
}

function section(key: string, label: string, checks: SeoCheck[]): SeoSection {
  return { key, label, checks, score: checks.reduce((a, c) => a + (c.ok ? c.points : 0), 0), max: checks.reduce((a, c) => a + c.max, 0) };
}
const c = (ok: boolean, max: number, text: string, partial = 0): SeoCheck => ({ ok, points: ok ? max : partial, max, text });

/** Note SEO sur 100, section par section, avec un conseil pour chaque point. */
export function scoreProduct(p: SeoInput): SeoResult {
  const name = p.name.trim();
  const desc = p.description.trim();
  const kw = p.keyword.trim();
  const descWords = words(desc).length;
  const nameWords = words(name).length;
  const lines = desc.split(/\n+/).map((l) => l.trim()).filter(Boolean).length;
  const title = googleTitle(name, p.price, p.old_price);
  const shouting = /[A-ZÀ-Ý]{5,}/.test(name.replace(/\b[A-Z0-9-]{1,4}\b/g, '')) || /[!?]{2,}/.test(name);
  const kwCount = kw ? (` ${norm(desc)} `.split(` ${norm(kw)} `).length - 1) : 0;
  const density = descWords ? (kwCount * words(kw).length) / descWords : 0;
  const dup = (p.others ?? []).some((o) => {
    const a = norm(o); const b = norm(desc);
    return b.length > 60 && a.length > 60 && (a === b || a.includes(b.slice(0, 120)) || b.includes(a.slice(0, 120)));
  });

  const sections = [
    section('nom', 'Nom du produit', [
      c(name.length >= 15 && name.length <= 70, 8, name.length < 15 ? `Nom trop court (${name.length} caractères) : ajoute marque, modèle, capacité…` : name.length > 70 ? `Nom trop long (${name.length} caractères) : 70 au maximum` : 'Longueur du nom idéale (15 à 70 caractères)', name.length >= 8 && name.length <= 90 ? 3 : 0),
      c(nameWords >= 3 && /\d/.test(name), 6, /\d/.test(name) ? 'Le nom contient un chiffre utile (capacité, taille, modèle)' : 'Ajoute un détail chiffré : 1,5 L, 128 Go, 16 pouces…', nameWords >= 3 ? 3 : 0),
      c(!shouting && name.length > 0, 3, shouting ? 'Évite les MAJUSCULES et les « !!! » dans le nom' : 'Nom écrit proprement, sans majuscules criardes'),
      c(title.length <= 65, 3, title.length <= 65 ? 'Le titre tient en entier sur Google' : `Titre Google de ${title.length} caractères : il sera coupé après ~65`, title.length <= 80 ? 1 : 0),
    ]),
    section('motcle', 'Mot-clé principal', [
      c(!!kw, 3, kw ? `Mot-clé choisi : « ${kw} »` : 'Choisis le mot-clé que les clients tapent sur Google (ex. « mixeur Moulinex »)'),
      c(has(name, kw), 4, 'Le mot-clé est dans le nom du produit'),
      c(has(desc.slice(0, 200), kw), 4, 'Le mot-clé est au début de la description'),
      c(!!kw && has(p.slug.replace(/-/g, ' '), kw), 2, 'Le mot-clé est dans le lien du produit'),
      c(!!kw && kwCount >= 1 && density <= 0.04, 2, density > 0.04 ? 'Mot-clé trop répété : Google pourrait pénaliser' : 'Mot-clé répété avec naturel (1 à 3 fois)'),
    ]),
    section('description', 'Description', [
      c(descWords >= 80, 10, `Description de 80 mots ou plus (${descWords} pour l'instant)`, descWords >= 40 ? 5 : descWords >= 15 ? 2 : 0),
      c(lines >= 3, 4, 'Texte aéré en plusieurs paragraphes ou lignes'),
      c(/\d/.test(desc) && /(\d+\s?(w|watts?|l|litres?|cm|mm|m|kg|g|go|gb|mah|v|pouces?|"|ml|mois|ans?|places?|vitesses?))\b/i.test(desc), 4, 'Des caractéristiques chiffrées (puissance, taille, capacité, garantie…)'),
      c(/livr|paiement|wave|orange money|esp[eè]ces/i.test(desc), 3, 'Mentionne la livraison à Dakar et le paiement à la livraison'),
      c(desc.length > 0 && !dup, 4, dup ? 'Ce texte ressemble à celui d’un autre produit : écris un texte unique' : 'Texte unique, différent des autres produits'),
    ]),
    section('photos', 'Photos et vidéo', [
      c(p.photos >= 1, 6, 'Au moins une photo (obligatoire pour publier)'),
      c(p.photos >= 3, 6, `3 photos ou plus sous plusieurs angles (${p.photos}/4)`, p.photos === 2 ? 3 : 0),
      c(!!(p.video_url && p.video_url.trim()), 3, 'Une vidéo du produit (Facebook, TikTok, YouTube…)'),
    ]),
    section('lien', 'Lien du produit', [
      c(!!p.slug && p.slug.length <= 60 && p.slug.split('-').length >= 2, 5, p.slug.length > 60 ? 'Lien trop long : garde l’essentiel (60 caractères maximum)' : 'Lien court et lisible (mots séparés par des tirets)', p.slug ? 2 : 0),
    ]),
    section('categorie', 'Catégorie', [
      c(!!p.category.trim() && !/^(divers|autres?( produits)?)$/i.test(p.category.trim()), 5, 'Une catégorie précise (pas « Divers »)'),
    ]),
    section('usage', 'Mode d’emploi', [
      c(p.usage_notes.split(/\n+/).filter((l) => l.trim()).length >= 3, 5, 'Un mode d’emploi en 3 étapes ou plus', p.usage_notes.trim() ? 2 : 0),
    ]),
    section('prix', 'Prix et offre', [
      c(p.price > 0, 2, 'Un prix renseigné (affiché par Google)'),
      c(!!p.old_price && p.old_price > p.price, 3, 'Un prix barré : la réduction (−x %) apparaît dans le titre Google'),
    ]),
  ];
  const total = Math.round(sections.reduce((a, s) => a + s.score, 0));
  return { total, level: total >= 75 ? 'bon' : total >= 50 ? 'moyen' : 'faible', sections, googleTitle: title };
}

/** Score d'un produit enregistré. */
export function scoreOf(p: { name: string; slug: string; description: string; usage_notes: string; category: string; price: number; old_price: number | null; photos: string[]; video_url: string | null; seo_keyword?: string | null }, others: string[] = []) {
  return scoreProduct({ ...p, photos: p.photos.length, keyword: p.seo_keyword ?? '', others });
}

export const LEVEL_LABEL = { bon: 'Bon', moyen: 'À améliorer', faible: 'Faible' } as const;
