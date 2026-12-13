import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { SITE_URL } from './format';

/** Balises lues par Google : titre, description, adresse officielle (canonique), indexation.
 *  Le serveur les remplit déjà à la première ouverture ; ici on les garde justes quand on navigue dans l'application. */
export function setSeo({ title, description, path, robots = 'index, follow, max-image-preview:large' }: { title: string; description?: string; path?: string; robots?: string }) {
  document.title = title;
  const meta = (selector: string, attr: 'name' | 'property', key: string, value: string) => {
    let el = document.head.querySelector<HTMLMetaElement>(selector);
    if (!el) { el = document.createElement('meta'); el.setAttribute(attr, key); document.head.appendChild(el); }
    el.content = value;
  };
  if (description) { meta('meta[name="description"]', 'name', 'description', description); meta('meta[property="og:description"]', 'property', 'og:description', description); }
  meta('meta[property="og:title"]', 'property', 'og:title', title);
  meta('meta[name="robots"]', 'name', 'robots', robots);
  if (path !== undefined) {
    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) { link = document.createElement('link'); link.rel = 'canonical'; document.head.appendChild(link); }
    link.href = `${SITE_URL}${path}`;
    meta('meta[property="og:url"]', 'property', 'og:url', link.href);
  }
}

const PUBLIC = /^\/($|p\/)/;

/** Les pages de l'équipe (connexion, administration, appels, livraisons) ne doivent jamais apparaître dans Google. */
export function useStaffNoindex() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (!PUBLIC.test(pathname)) setSeo({ title: 'Yéex Ñàkk — Espace équipe', robots: 'noindex, nofollow' });
  }, [pathname]);
}

/** Coupe un texte proprement pour une description de 160 caractères au plus. */
export function snippet(text: string, max = 160) {
  const s = (text || '').replace(/\s+/g, ' ').trim();
  return s.length <= max ? s : `${s.slice(0, max - 1).replace(/[\s,;:.!?-]+\S*$/, '')}…`;
}
