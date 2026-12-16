/** Réduit une photo avant l'envoi (plus rapide sur les connexions mobiles) */
export async function compress(file: File, maxSide = 1200, quality = 0.82): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('compression'))), 'image/jpeg', quality));
}

/** Taille recommandée et minimale des photos produits (format carré) */
export const PRODUCT_PHOTO = { side: 1200, min: 800 };

/**
 * Photo produit au format carré 1200 × 1200, sans rien couper : l'image entière est centrée
 * et les bords vides sont remplis avec la couleur du fond de la photo (blanc le plus souvent).
 * Ainsi toutes les photos de la boutique ont le même format, sur les cartes comme sur la fiche.
 */
export async function squareProductPhoto(file: File, quality = 0.85): Promise<{ blob: Blob; small: boolean }> {
  const bmp = await createImageBitmap(file);
  const side = PRODUCT_PHOTO.side;
  const c = document.createElement('canvas');
  c.width = side; c.height = side;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = edgeColor(bmp); ctx.fillRect(0, 0, side, side);
  const scale = Math.min(side / bmp.width, side / bmp.height);
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, Math.round((side - w) / 2), Math.round((side - h) / 2), w, h);
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('compression'))), 'image/jpeg', quality));
  return { blob, small: Math.max(bmp.width, bmp.height) < PRODUCT_PHOTO.min };
}

/** Couleur moyenne des bords de la photo (pour remplir les côtés sans trait visible) */
function edgeColor(bmp: ImageBitmap): string {
  const n = 64;
  const c = document.createElement('canvas'); c.width = n; c.height = n;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, n, n);
  const d = ctx.getImageData(0, 0, n, n).data;
  let r = 0, g = 0, b = 0, k = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (x > 1 && x < n - 2 && y > 1 && y < n - 2) continue;
    const i = (y * n + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; k++;
  }
  r = Math.round(r / k); g = Math.round(g / k); b = Math.round(b / k);
  // fond presque blanc : on met du blanc pur
  if (r > 235 && g > 235 && b > 235) return '#FFFFFF';
  return `rgb(${r},${g},${b})`;
}
