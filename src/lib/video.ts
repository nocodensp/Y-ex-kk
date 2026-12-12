// Transforme le lien d'une vidéo déjà publiée en lecteur intégré, pour que le client
// la regarde sans quitter la page produit. Aucune vidéo n'est stockée chez nous.

export interface VideoEmbed { src: string; vertical: boolean; platform: string }

export function toEmbed(raw: string | null | undefined): VideoEmbed | null {
  if (!raw) return null;
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  const host = u.hostname.replace(/^www\.|^m\./, '');

  // YouTube : watch?v=, youtu.be/, shorts/
  if (host === 'youtu.be') return yt(u.pathname.slice(1), false);
  if (host.endsWith('youtube.com')) {
    const short = u.pathname.match(/^\/shorts\/([\w-]{6,})/);
    if (short) return yt(short[1], true);
    const v = u.searchParams.get('v');
    if (v) return yt(v, false);
  }

  // Facebook : vidéos, reels, fb.watch
  if (host.endsWith('facebook.com') || host === 'fb.watch') {
    const vertical = /\/reel\//.test(u.pathname);
    return {
      src: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(u.toString())}&show_text=false&autoplay=false`,
      vertical, platform: 'Facebook',
    };
  }

  // TikTok
  if (host.endsWith('tiktok.com')) {
    const id = u.pathname.match(/\/video\/(\d+)/)?.[1];
    if (id) return { src: `https://www.tiktok.com/embed/v2/${id}`, vertical: true, platform: 'TikTok' };
  }

  // Instagram (reel ou publication)
  if (host.endsWith('instagram.com')) {
    const m = u.pathname.match(/^\/(reel|p|tv)\/([\w-]+)/);
    if (m) return { src: `https://www.instagram.com/${m[1]}/${m[2]}/embed`, vertical: true, platform: 'Instagram' };
  }
  return null;
}

function yt(id: string, vertical: boolean): VideoEmbed | null {
  if (!/^[\w-]{6,}$/.test(id)) return null;
  return { src: `https://www.youtube-nocookie.com/embed/${id}?rel=0`, vertical, platform: 'YouTube' };
}
