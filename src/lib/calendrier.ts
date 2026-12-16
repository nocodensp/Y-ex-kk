/** Calendrier commercial : fêtes, saisons et idées de produits, par pays. Tout est calculé ici, gratuitement. */

export const COUNTRIES: { code: string; name: string; zone: 'sahel' | 'cote' | 'nord' | 'europe' }[] = [
  { code: 'SN', name: 'Sénégal', zone: 'sahel' },
  { code: 'CI', name: "Côte d'Ivoire", zone: 'cote' },
  { code: 'ML', name: 'Mali', zone: 'sahel' },
  { code: 'GN', name: 'Guinée', zone: 'cote' },
  { code: 'BF', name: 'Burkina Faso', zone: 'sahel' },
  { code: 'CM', name: 'Cameroun', zone: 'cote' },
  { code: 'BJ', name: 'Bénin', zone: 'cote' },
  { code: 'TG', name: 'Togo', zone: 'cote' },
  { code: 'NE', name: 'Niger', zone: 'sahel' },
  { code: 'MR', name: 'Mauritanie', zone: 'sahel' },
  { code: 'GA', name: 'Gabon', zone: 'cote' },
  { code: 'MA', name: 'Maroc', zone: 'nord' },
  { code: 'FR', name: 'France', zone: 'europe' },
];
export const countryName = (code: string) => COUNTRIES.find((c) => c.code === code)?.name ?? code;

export interface CalEvent {
  key: string; name: string; date: Date; estimated: boolean;
  /** combien de jours avant il faut avoir le stock */
  lead: number; ideas: string[]; tip: string;
}

// ---------------------------------------------------------------- dates
const DAY = 86_400_000;
const atNoon = (y: number, m: number, d: number) => new Date(y, m, d, 12);
const hijriFmt = (() => { try { return new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'numeric' }); } catch { return null; } })();

/** Prochaine date (à partir d'aujourd'hui) d'un jour du calendrier musulman. Estimation : l'observation de la lune peut décaler d'un jour. */
function nextHijri(month: number, day: number, from: Date): Date | null {
  if (!hijriFmt) return null;
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate(), 12);
  for (let i = 0; i < 400; i++, d.setDate(d.getDate() + 1)) {
    const p = Object.fromEntries(hijriFmt.formatToParts(d).map((x) => [x.type, x.value]));
    if (Number(p.month) === month && Number(p.day) === day) return new Date(d);
  }
  return null;
}
function nextFixed(m: number, d: number, from: Date) {
  const y = from.getFullYear();
  const t = atNoon(y, m, d);
  return t.getTime() >= atNoon(y, from.getMonth(), from.getDate()).getTime() ? t : atNoon(y + 1, m, d);
}
/** n-ième jour de semaine (0 = dimanche) d'un mois ; n = -1 pour le dernier */
function nthWeekday(y: number, m: number, weekday: number, n: number) {
  if (n > 0) { const d = atNoon(y, m, 1); d.setDate(1 + ((weekday - d.getDay() + 7) % 7) + (n - 1) * 7); return d; }
  const d = atNoon(y, m + 1, 0); d.setDate(d.getDate() - ((d.getDay() - weekday + 7) % 7)); return d;
}
function nextRule(rule: (y: number) => Date, from: Date) {
  const today = atNoon(from.getFullYear(), from.getMonth(), from.getDate()).getTime();
  const a = rule(from.getFullYear());
  return a.getTime() >= today ? a : rule(from.getFullYear() + 1);
}
function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return atNoon(y, month - 1, day);
}
export const daysUntil = (d: Date, from = new Date()) => Math.round((d.getTime() - atNoon(from.getFullYear(), from.getMonth(), from.getDate()).getTime()) / DAY);

// ---------------------------------------------------------------- fêtes
const NATIONAL: Record<string, [number, number, string]> = {
  SN: [3, 4, "Fête de l'Indépendance"], CI: [7, 7, "Fête de l'Indépendance"], ML: [8, 22, "Fête de l'Indépendance"],
  GN: [9, 2, "Fête de l'Indépendance"], BF: [11, 11, "Fête de l'Indépendance"], CM: [4, 20, 'Fête nationale'],
  BJ: [7, 1, "Fête de l'Indépendance"], TG: [3, 27, "Fête de l'Indépendance"], NE: [11, 18, 'Fête de la République'],
  MR: [10, 28, "Fête de l'Indépendance"], GA: [7, 17, "Fête de l'Indépendance"], MA: [6, 30, 'Fête du Trône'], FR: [6, 14, 'Fête nationale'],
};

export function upcomingEvents(country: string, from = new Date()): CalEvent[] {
  const muslim = country !== 'FR';
  const out: CalEvent[] = [];
  const add = (e: Omit<CalEvent, 'date'> & { date: Date | null }) => { if (e.date) out.push(e as CalEvent); };

  if (muslim) {
    add({ key: 'ramadan', name: 'Début du Ramadan', date: nextHijri(9, 1, from), estimated: true, lead: 21,
      ideas: ['Thermos et bouilloires', 'Dattes, lait, sucre en lot', 'Lampes et lampes solaires', 'Ustensiles de cuisine', 'Tapis et chapelets', 'Vêtements de prière, voiles', 'Blenders et mixeurs'],
      tip: 'Les achats commencent 2 à 3 semaines avant : publie tes offres tôt.' });
    add({ key: 'korite', name: 'Korité (Aïd el-Fitr)', date: nextHijri(10, 1, from), estimated: true, lead: 21,
      ideas: ['Tenues et tissus (bazin, wax)', 'Chaussures et sandales', 'Bijoux et montres', 'Parfums et encens', 'Habits pour enfants', 'Sacs à main', 'Coffrets cadeaux'],
      tip: 'Les 10 derniers jours du Ramadan sont les plus forts : stock prêt avant.' });
    add({ key: 'tabaski', name: 'Tabaski (Aïd el-Kébir)', date: nextHijri(12, 10, from), estimated: true, lead: 30,
      ideas: ['Tenues et tissus (bazin, wax)', 'Chaussures', 'Couteaux et kits de découpe', 'Congélateurs et réfrigérateurs', 'Grandes marmites et bassines', 'Fourneaux et bouteilles de gaz', 'Encens et parfums d’intérieur', 'Habits pour enfants'],
      tip: 'Plus grosse fête commerciale de l’année : commande ton stock un mois avant.' });
    add({ key: 'tamkharit', name: 'Tamkharit (Achoura)', date: nextHijri(1, 10, from), estimated: true, lead: 10,
      ideas: ['Couscous, raisins secs, sucre', 'Grandes marmites', 'Déguisements pour enfants (Taajabóon)', 'Maquillage festif'], tip: 'Fête familiale : lots alimentaires et déguisements.' });
    add({ key: 'gamou', name: 'Gamou (Maouloud)', date: nextHijri(3, 12, from), estimated: true, lead: 14,
      ideas: ['Tenues blanches, boubous', 'Nattes et tapis', 'Lampes torches et powerbanks', 'Glacières et thermos', 'Chapelets'], tip: 'Beaucoup de voyages vers Tivaouane : produits de voyage et de veillée.' });
    if (country === 'SN') add({ key: 'magal', name: 'Grand Magal de Touba', date: nextHijri(2, 18, from), estimated: true, lead: 14,
      ideas: ['Powerbanks et chargeurs', 'Glacières et gourdes', 'Nattes et matelas pliants', 'Tenues', 'Lampes et ventilateurs à batterie'], tip: 'Des millions de pèlerins : tout ce qui sert au voyage et au séjour.' });
  }
  const nat = NATIONAL[country];
  if (nat) add({ key: 'nationale', name: nat[2], date: nextFixed(nat[0], nat[1], from), estimated: false, lead: 10,
    ideas: ['Drapeaux et articles aux couleurs nationales', 'Tenues assorties', 'Enceintes Bluetooth', 'Articles de fête'], tip: 'Pic court : quelques jours avant la date.' });
  add({ key: 'valentin', name: 'Saint-Valentin', date: nextFixed(1, 14, from), estimated: false, lead: 14,
    ideas: ['Parfums', 'Bijoux et montres', 'Coffrets cadeaux', 'Peluches et fleurs artificielles', 'Lingerie', 'Montres connectées'], tip: 'Achats de dernière minute : livraison rapide = argument de vente.' });
  add({ key: 'paques', name: 'Pâques', date: nextRule(easter, from), estimated: false, lead: 10, ideas: ['Tenues', 'Chocolats et confiseries', 'Habits pour enfants'], tip: 'Surtout dans les grandes villes.' });
  add({ key: 'meres', name: 'Fête des mères', date: nextRule((y) => nthWeekday(y, 4, 0, -1), from), estimated: false, lead: 14,
    ideas: ['Parfums', 'Sacs à main', 'Bijoux', 'Électroménager de cuisine', 'Pagnes et tissus', 'Coffrets beauté'], tip: 'Dernier dimanche de mai : vise les enfants qui offrent.' });
  add({ key: 'peres', name: 'Fête des pères', date: nextRule((y) => nthWeekday(y, 5, 0, 3), from), estimated: false, lead: 14,
    ideas: ['Montres', 'Parfums homme', 'Portefeuilles et ceintures', 'Rasoirs et tondeuses'], tip: 'Troisième dimanche de juin.' });
  add({ key: 'rentree', name: 'Rentrée scolaire', date: nextFixed(country === 'FR' ? 8 : 9, 1, from), estimated: true, lead: 30,
    ideas: ['Cartables et sacs à dos', 'Fournitures en lot', 'Uniformes et chaussures', 'Lampes de bureau', 'Gourdes et boîtes à repas', 'Calculatrices'], tip: 'Les parents achètent sur 3 à 4 semaines : propose des packs.' });
  add({ key: 'blackfriday', name: 'Black Friday', date: nextRule((y) => nthWeekday(y, 10, 5, 4), from), estimated: false, lead: 21,
    ideas: ['Téléphones et accessoires', 'Électroménager', 'Écouteurs et enceintes', 'Mode', 'Montres connectées'], tip: 'Annonce tes prix barrés une semaine avant pour créer l’attente.' });
  add({ key: 'noel', name: 'Noël et fin d’année', date: nextFixed(11, 25, from), estimated: false, lead: 30,
    ideas: ['Jouets', 'Décorations et guirlandes', 'Tenues de fête', 'Parfums et coffrets', 'Enceintes et casques', 'Téléphones'], tip: 'Ventes fortes du 1er au 31 décembre.' });
  add({ key: 'nouvelan', name: 'Nouvel an', date: nextFixed(11, 31, from), estimated: false, lead: 14,
    ideas: ['Tenues de soirée', 'Lumières LED', 'Enceintes', 'Agendas et calendriers'], tip: 'À coupler avec les offres de Noël.' });
  return out.sort((a, b) => a.date.getTime() - b.date.getTime());
}

// ---------------------------------------------------------------- saisons
export interface Season { name: string; months: number[]; ideas: string[]; tip: string }
const SEASONS: Record<'sahel' | 'cote' | 'nord' | 'europe', Season[]> = {
  sahel: [
    { name: 'Fraîcheur', months: [11, 0, 1], ideas: ['Pulls, sweats, vestes', 'Couvertures et plaids', 'Chauffe-eau et bouilloires', 'Crèmes hydratantes et beurre de karité', 'Bonnets et chaussettes'], tip: 'Nuits fraîches, surtout sur la côte et à l’intérieur : vêtements chauds et soins de la peau.' },
    { name: 'Chaleur', months: [2, 3, 4, 5], ideas: ['Ventilateurs (sur pied, rechargeables)', 'Climatiseurs et rafraîchisseurs', 'Glacières et gourdes isothermes', 'Brumisateurs et mini-ventilateurs', 'Vêtements légers en lin', 'Lunettes de soleil et crèmes solaires', 'Onduleurs (coupures)'], tip: 'Le ventilateur rechargeable est le produit roi : stock avant mars.' },
    { name: 'Hivernage (pluies)', months: [6, 7, 8, 9], ideas: ['Imperméables et parapluies', 'Bottes et sandales en plastique', 'Moustiquaires et anti-moustiques', 'Onduleurs, lampes rechargeables', 'Bâches', 'Sacs étanches'], tip: 'Pluies, moustiques et coupures : solutions pratiques et prix accessibles.' },
  ],
  cote: [
    { name: 'Grande saison sèche', months: [11, 0, 1, 2], ideas: ['Ventilateurs', 'Climatiseurs', 'Glacières', 'Vêtements légers', 'Crèmes et soins (harmattan)'], tip: 'Chaleur et harmattan : rafraîchir et hydrater.' },
    { name: 'Grande saison des pluies', months: [3, 4, 5, 6], ideas: ['Parapluies et imperméables', 'Bottes', 'Moustiquaires', 'Lampes rechargeables', 'Déshumidificateurs'], tip: 'Pluies fortes : produits pratiques.' },
    { name: 'Petite saison sèche', months: [7], ideas: ['Vêtements légers', 'Articles de vacances', 'Glacières'], tip: 'Période de vacances : loisirs et voyages.' },
    { name: 'Petite saison des pluies', months: [8, 9, 10], ideas: ['Parapluies', 'Moustiquaires', 'Fournitures scolaires'], tip: 'Coïncide avec la rentrée.' },
  ],
  nord: [
    { name: 'Hiver', months: [11, 0, 1], ideas: ['Vêtements chauds', 'Chauffages d’appoint', 'Couvertures'], tip: 'Nuits froides.' },
    { name: 'Printemps', months: [2, 3, 4], ideas: ['Mode légère', 'Articles de jardin'], tip: '' },
    { name: 'Été', months: [5, 6, 7, 8], ideas: ['Ventilateurs et climatiseurs', 'Articles de plage', 'Glacières'], tip: 'Forte chaleur.' },
    { name: 'Automne', months: [9, 10], ideas: ['Rentrée', 'Vestes'], tip: '' },
  ],
  europe: [
    { name: 'Hiver', months: [11, 0, 1], ideas: ['Vêtements chauds', 'Chauffages', 'Cadeaux'], tip: '' },
    { name: 'Printemps', months: [2, 3, 4], ideas: ['Mode', 'Jardin'], tip: '' },
    { name: 'Été', months: [5, 6, 7], ideas: ['Ventilateurs', 'Plage', 'Voyage'], tip: '' },
    { name: 'Automne', months: [8, 9, 10], ideas: ['Rentrée', 'Vestes', 'Black Friday'], tip: '' },
  ],
};
export function seasonsFor(country: string) {
  const zone = COUNTRIES.find((c) => c.code === country)?.zone ?? 'sahel';
  return SEASONS[zone];
}
export function currentSeason(country: string, d = new Date()) {
  return seasonsFor(country).find((s) => s.months.includes(d.getMonth())) ?? seasonsFor(country)[0];
}
export function nextSeason(country: string, d = new Date()) {
  const list = seasonsFor(country);
  const i = list.indexOf(currentSeason(country, d));
  return list[(i + 1) % list.length];
}
export const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

// ---------------------------------------------------------------- liens gratuits
export const trendsExplore = (q: string, geo: string, time = 'today 12-m') =>
  `https://trends.google.com/trends/explore?date=${encodeURIComponent(time)}&geo=${geo}&q=${encodeURIComponent(q)}&hl=fr`;
export const trendsEmbed = (keywords: string[], geo: string, time = 'today 12-m') => {
  const req = { comparisonItem: keywords.map((keyword) => ({ keyword, geo, time })), category: 0, property: '' };
  return `https://trends.google.com/trends/embed/explore/TIMESERIES?req=${encodeURIComponent(JSON.stringify(req))}&tz=0&hl=fr`;
};
const UA = typeof navigator !== 'undefined' ? navigator.userAgent : '';
const isAndroid = /Android/i.test(UA);
const isMobile = isAndroid || /iPhone|iPad|iPod/i.test(UA);

/** Sur Android, ouvre le lien dans Chrome au lieu de l'application (Facebook…) qui l'intercepte et n'affiche rien. */
function inBrowser(url: string) {
  if (!isAndroid) return url;
  const u = new URL(url);
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url)};end`;
}
/** Cible d'un lien externe : un lien « intent » Android ne doit pas ouvrir d'onglet vide. */
export const linkTarget = (url: string) => (url.startsWith('intent:') ? undefined : '_blank');
/** Ouvre un lien externe depuis un bouton (gère les liens « intent » Android). */
export function openExternal(url: string) {
  if (url.startsWith('intent:')) window.location.href = url;
  else window.open(url, '_blank', 'noreferrer');
}

export const metaAds = (q: string, geo: string) =>
  inBrowser(`https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${geo}&q=${encodeURIComponent(q)}&search_type=keyword_unordered&media_type=all`);
/** Sur téléphone, la recherche TikTok web exige l'application ou une connexion et reste vide :
 *  on passe par Google Vidéos limité à TikTok (chaque vidéo s'ouvre ensuite normalement). */
export const tiktokSearch = (q: string) =>
  isMobile
    ? inBrowser(`https://www.google.com/search?tbm=vid&q=${encodeURIComponent(`${q} site:tiktok.com`)}`)
    : `https://www.tiktok.com/search?q=${encodeURIComponent(q)}`;
