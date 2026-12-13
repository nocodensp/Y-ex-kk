import { useEffect, useRef, useState } from 'react';
import type { Product } from '../lib/supabase';
import { fcfa, publicOrigin } from '../lib/format';
import { Icon, Modal } from './ui';

type Channel = 'wa' | 'fb' | 'tt';
const CH: Record<Channel, string> = { wa: 'WhatsApp', fb: 'Facebook / Instagram', tt: 'TikTok' };

function texts(p: Product, link: (c: Channel) => string) {
  const promo = p.old_price && p.old_price > p.price ? ` au lieu de ${fcfa(p.old_price)} (-${Math.round((1 - p.price / p.old_price) * 100)} %)` : '';
  const offer = p.offer_buy && p.offer_get ? `\n🎁 ${p.offer_buy} achetés = ${p.offer_get} offert${p.offer_get > 1 ? 's' : ''}` : '';
  const free = p.free_delivery ? '\n🚚 Livraison offerte' : '';
  const flash = p.flash_ends_at ? '\n⏳ Vente flash : quantités limitées' : '';
  const first = (p.description || p.usage_notes || '').split(/[.\n]/).map((x) => x.trim()).filter(Boolean)[0] ?? '';
  return {
    wa: `🔥 *${p.name}* à *${fcfa(p.price)}*${promo}${offer}${free}${flash}\n${first ? `✅ ${first}\n` : ''}💵 Paiement à la livraison à Dakar\n👉 Commande ici : ${link('wa')}`,
    fb: `${p.name} — ${fcfa(p.price)}${promo} 🔥\n\n${first ? `${first}.\n\n` : ''}✔️ Paiement à la livraison\n✔️ Livraison rapide à Dakar${offer}${free}${flash}\n\nCommandez en 1 minute 👉 ${link('fb')}\n\n#Dakar #Senegal #VenteFlash #YeexNakk`,
    tt: `${p.name} à ${fcfa(p.price)} 😱${promo ? ' Promo !' : ''} Paiement à la livraison à Dakar. Lien dans la bio 👆 ou ${link('tt')} #dakar #senegal #pourtoi #venteflash`,
  };
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number) {
  const words = text.split(' '); const lines: string[] = []; let line = '';
  for (const w of words) { const t = line ? `${line} ${w}` : w; if (ctx.measureText(t).width > max && line) { lines.push(line); line = w; } else line = t; }
  if (line) lines.push(line);
  return lines.slice(0, 2);
}

/** Kit pub d'un produit : visuel carré prêt à publier + textes WhatsApp, Facebook et TikTok avec lien suivi. */
export function KitPub({ p, onClose }: { p: Product; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ch, setCh] = useState<Channel>('wa');
  const [copied, setCopied] = useState(false);
  const [imgErr, setImgErr] = useState(false);
  const link = (c: Channel) => `${publicOrigin()}/p/${p.slug}?src=${c}`;
  const t = texts(p, link);

  useEffect(() => {
    const cv = canvas.current; if (!cv) return;
    const ctx = cv.getContext('2d')!; const S = 1080;
    const draw = (img: HTMLImageElement | null) => {
      const g = ctx.createLinearGradient(0, 0, S, S); g.addColorStop(0, '#4A0B73'); g.addColorStop(1, '#2A0545');
      ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
      if (img) {
        const box = 760, x0 = (S - box) / 2, y0 = 110;
        ctx.save(); ctx.beginPath(); ctx.roundRect(x0, y0, box, box * 0.78, 36); ctx.clip();
        ctx.fillStyle = '#fff'; ctx.fillRect(x0, y0, box, box * 0.78);
        const r = Math.min(box / img.width, (box * 0.78) / img.height);
        ctx.drawImage(img, x0 + (box - img.width * r) / 2, y0 + (box * 0.78 - img.height * r) / 2, img.width * r, img.height * r);
        ctx.restore();
      }
      ctx.fillStyle = '#FFC107'; ctx.font = '800 44px Poppins, Arial, sans-serif'; ctx.textAlign = 'left';
      ctx.fillText('⚡ VENTE FLASH', 60, 78);
      ctx.textAlign = 'right'; ctx.fillStyle = '#fff'; ctx.font = '700 36px Poppins, Arial, sans-serif'; ctx.fillText('Yéex Ñàkk', S - 60, 76);
      ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = '800 54px Poppins, Arial, sans-serif';
      wrap(ctx, p.name, S - 140).forEach((l, i) => ctx.fillText(l, S / 2, 780 + i * 62));
      const y = 905;
      ctx.font = '900 84px Poppins, Arial, sans-serif'; ctx.fillStyle = '#FF7A00'; ctx.fillText(fcfa(p.price), S / 2, y);
      if (p.old_price && p.old_price > p.price) {
        ctx.font = '600 40px Poppins, Arial, sans-serif'; ctx.fillStyle = '#E4D7FF';
        const old = fcfa(p.old_price); const w = ctx.measureText(old).width; ctx.fillText(old, S / 2, y + 52);
        ctx.fillRect(S / 2 - w / 2, y + 38, w, 4);
        const pct = `-${Math.round((1 - p.price / p.old_price) * 100)}%`;
        ctx.fillStyle = '#FF5A1F'; ctx.beginPath(); ctx.arc(S - 150, 200, 90, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = '900 56px Poppins, Arial, sans-serif'; ctx.fillText(pct, S - 150, 220);
      }
      ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fillRect(0, S - 90, S, 90);
      ctx.fillStyle = '#fff'; ctx.font = '700 36px Poppins, Arial, sans-serif';
      ctx.fillText('Paiement à la livraison · yeexnakk.com', S / 2, S - 32);
    };
    if (!p.photos[0]) { draw(null); return; }
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => draw(img);
    img.onerror = () => { setImgErr(true); draw(null); };
    img.src = p.photos[0];
  }, [p]);

  async function download() {
    const cv = canvas.current; if (!cv) return;
    cv.toBlob(async (blob) => {
      if (!blob) return;
      const file = new File([blob], `${p.slug}-pub.png`, { type: 'image/png' });
      const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
      if (nav.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], text: t[ch] }); return; } catch { /* annulé : on télécharge */ } }
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); URL.revokeObjectURL(a.href);
    }, 'image/png');
  }
  async function copy() { try { await navigator.clipboard.writeText(t[ch]); setCopied(true); window.setTimeout(() => setCopied(false), 2000); } catch { /* */ } }

  return (
    <Modal label={`Kit pub · ${p.name}`} onClose={onClose} wide>
      <h2>Kit pub · {p.name}</h2>
      <p className="small muted">Un visuel carré et des textes prêts à publier. Chaque lien est suivi : tu verras d’où viennent les commandes dans le tableau de bord.</p>
      <canvas ref={canvas} width={1080} height={1080} className="kit-canvas" aria-label="Visuel publicitaire" />
      {imgErr && <p className="small muted">La photo n’a pas pu être ajoutée au visuel ; le reste est prêt.</p>}
      <button className="btn btn-primary btn-block" onClick={download}>Télécharger / partager le visuel</button>
      <div className="segmented seo-tabs" role="tablist" style={{ margin: '12px 0 8px' }}>
        {(Object.keys(CH) as Channel[]).map((c) => <button key={c} role="tab" aria-selected={ch === c} className={ch === c ? 'on' : ''} onClick={() => setCh(c)}>{CH[c]}</button>)}
      </div>
      <div className="kit-text">{t[ch]}</div>
      <div className="row" style={{ marginTop: 8 }}>
        <button className="btn btn-soft" onClick={copy}><Icon name="copy" size={16} /> {copied ? 'Copié !' : 'Copier le texte'}</button>
        {ch === 'wa' && <a className="btn btn-soft" href={`https://wa.me/?text=${encodeURIComponent(t.wa)}`} target="_blank" rel="noreferrer"><Icon name="wa" size={16} /> Envoyer sur WhatsApp</a>}
      </div>
      <button className="btn btn-ghost btn-block" onClick={onClose}>Fermer</button>
    </Modal>
  );
}
