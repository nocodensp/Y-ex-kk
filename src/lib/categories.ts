/** Taxonomie de départ pour aider à ranger les produits sans bloquer les catégories personnalisées. */
export const PRODUCT_CATEGORIES = [
  'Téléphones et accessoires', 'Smartphones', 'Coques et protections', 'Chargeurs et câbles', 'Écouteurs et casques',
  'Informatique', 'Ordinateurs', 'Tablettes', 'Accessoires informatiques', 'Réseau et Wi-Fi', 'Imprimantes',
  'Télévision et vidéo', 'Audio et enceintes', 'Photo et caméra', 'Jeux vidéo', 'Électroménager', 'Cuisine et cuisson',
  'Réfrigérateurs et congélateurs', 'Ventilateurs et climatiseurs', 'Lavage et entretien', 'Maison et décoration',
  'Meubles et rangement', 'Linge de maison', 'Éclairage', 'Ustensiles de cuisine', 'Mode femme', 'Mode homme',
  'Mode enfant', 'Chaussures', 'Sacs et bagages', 'Montres et bijoux', 'Beauté et maquillage', 'Soins de la peau',
  'Soins des cheveux', 'Parfums', 'Bébé et puériculture', 'Jouets et jeux', 'Sport et fitness', 'Loisirs et plein air',
  'Auto et moto', 'Bricolage et outillage', 'Jardin', 'Alimentation et boissons', 'Santé et bien-être',
  'Livres et papeterie', 'Animaux', 'Autres produits',
] as const;

const ALIASES: Record<string, string[]> = {
  tel: ['telephone', 'smartphone', 'portable'], telephone: ['smartphone', 'portable', 'iphone', 'android'],
  portable: ['telephone', 'smartphone'], iphone: ['telephone', 'smartphone'], android: ['telephone', 'smartphone'],
  frigo: ['refrigerateur', 'congelateur'], congel: ['congelateur', 'refrigerateur'], ventilo: ['ventilateur'],
  clim: ['climatiseur', 'climatisation'], ecouteur: ['casque', 'airpods'], airpod: ['ecouteurs', 'casque'],
  mixeur: ['blender', 'robot'], blender: ['mixeur', 'robot'], tv: ['television', 'ecran'], baskets: ['chaussures', 'sneakers'],
  chaussure: ['baskets', 'sneakers'], laptop: ['ordinateur', 'pc'], pc: ['ordinateur', 'laptop'], sac: ['bagage'],
  maquillage: ['beaute', 'cosmetique'], cosmetique: ['beaute', 'maquillage'],
};
const STOPWORDS = new Set(['a', 'ai', 'au', 'aux', 'avec', 'besoin', 'cherche', 'cherches', 'cherchez', 'chercher', 'de', 'des', 'du', 'en', 'est', 'je', 'la', 'le', 'les', 'moi', 'mon', 'ma', 'mes', 'pour', 'quoi', 'que', 'quel', 'quelle', 'quels', 'quelles', 'recherche', 'recherches', 'rechercher', 's', 'un', 'une', 'veux', 'voudrais', 'vous', 'y']);

export function normalizeSearch(value: string) {
  return value.toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; let j = 0; let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    edits++;
    if (edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + Number(i < a.length || j < b.length) <= 1;
}

function tokenMatches(query: string, token: string): boolean {
  if (query === token || (query.length >= 3 && token.startsWith(query)) || (query.length >= 4 && token.includes(query))) return true;
  if (query.length >= 5 && token.length >= 5 && editDistanceAtMostOne(query, token)) return true;
  return (ALIASES[query] ?? []).some((alias) => token === alias || token.startsWith(alias));
}

/** Score local, tolerant search: accents, word order, common aliases and one-character typos. */
export function productSearchScore(product: { name: string; category: string; description?: string; usage_notes?: string }, query: string) {
  const q = normalizeSearch(query);
  if (!q) return 1;
  const name = normalizeSearch(product.name);
  const category = normalizeSearch(product.category);
  const all = normalizeSearch(`${product.name} ${product.category} ${product.description ?? ''} ${product.usage_notes ?? ''}`);
  const tokens = all.split(' ');
  const words = q.split(' ').filter((word) => word && !STOPWORDS.has(word));
  if (words.length === 0) return 1;
  if (all.includes(q)) return 100 + (name.includes(q) ? 30 : 0);
  let score = 0; let matched = 0;
  for (const word of words) {
    const match = tokens.find((token) => tokenMatches(word, token));
    if (!match) continue;
    matched++;
    score += name.split(' ').some((token) => tokenMatches(word, token)) ? 12
      : category.split(' ').some((token) => tokenMatches(word, token)) ? 7 : 3;
  }
  return matched ? score - (words.length - matched) : 0;
}
