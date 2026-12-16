import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { isFresh, readLocal, TTL, writeLocal } from './publicCatalogCache';
import { applyBrand, brandState, normalizeBrand, type Brand } from './brand';

export interface Settings {
  shop_name: string; whatsapp: string | null; call_hours: string; delivery_promise: string;
  /** numéro à appeler affiché dans le pied de page (sinon le numéro WhatsApp) */
  call_phone: string | null;
  /** adresse e-mail de contact (bas de page) */
  contact_email: string | null;
  address: string; facebook_url: string | null; tiktok_url: string | null;
  /** phrase sous le nom (titre des pages, pied de page) */
  tagline: string;
  /** phrase d'accroche du pied de page */
  slogan: string;
  /** courte présentation du pied de page */
  about: string;
  /** logo affiché sur la barre colorée du haut (sinon le logo d'origine) */
  logo_url: string | null;
  /** icône carrée : onglet du navigateur et raccourci du téléphone */
  icon_url: string | null;
  brand: Brand;
}

const FALLBACK: Settings = {
  shop_name: 'Yéex Ñàkk',
  whatsapp: (import.meta.env.VITE_SHOP_WHATSAPP as string | undefined) || null,
  call_hours: 'Lun–Sam, 9 h–21 h',
  delivery_promise: 'Livraison en 24 h à Dakar',
  call_phone: null, contact_email: 'contact@yeexnakk.com', address: 'Dakar, Sénégal', facebook_url: null, tiktok_url: null,
  tagline: 'Ventes flash à Dakar', slogan: 'Qui tarde, perd.', about: 'Ventes flash chaque jour, livrées chez toi.', logo_url: null, icon_url: null, brand: normalizeBrand(null),
};

export const DEFAULT_LOGO = '/logo-blanc.svg';
const paint = (x: Settings) => { if (!brandState.previewing && typeof document !== 'undefined') applyBrand(normalizeBrand(x.brand), x.icon_url); };

const saved = readLocal<Settings>('settings');
let cache: Settings | null = saved ? { ...FALLBACK, ...saved, brand: normalizeBrand(saved.brand) } : null;
if (cache) paint(cache);
let pending: Promise<Settings> | null = null;
const listeners = new Set<(s: Settings) => void>();

export function loadSettings(force = false): Promise<Settings> {
  // réglages gardés 10 min sur le téléphone : pas d'appel à la base à chaque page
  if (cache && !force && isFresh('settings', TTL.settings)) return Promise.resolve(cache);
  if (!force && cache && !navigator.onLine) return Promise.resolve(cache);
  if (pending && !force) return pending;
  const p: Promise<Settings> = (async () => {
    const { data } = await supabase.from('settings').select('*').eq('id', 1).maybeSingle();
    if (!data) return cache ?? FALLBACK;
    const next: Settings = { ...FALLBACK, ...data, whatsapp: (data.whatsapp as string | null) || FALLBACK.whatsapp, tagline: (data.tagline as string | null) || FALLBACK.tagline, slogan: (data.slogan as string | null) || FALLBACK.slogan, about: (data.about as string | null) || FALLBACK.about, brand: normalizeBrand(data.brand as Partial<Brand> | null) };
    paint(next);
    cache = next;
    writeLocal('settings', next);
    listeners.forEach((l) => l(next));
    return next;
  })().finally(() => { pending = null; });
  pending = p;
  return p;
}

/** Réglages de la boutique (numéro WhatsApp, horaires…), partagés et mis en cache */
export function useSettings(): Settings {
  const [s, setS] = useState<Settings>(cache ?? FALLBACK);
  useEffect(() => {
    listeners.add(setS);
    loadSettings().then(setS);
    return () => { listeners.delete(setS); };
  }, []);
  return s;
}

/** Nom de la boutique au moment de l'appel (messages WhatsApp, textes générés) */
export const shopName = () => (cache ?? FALLBACK).shop_name;
/** Activité de la boutique (ex. « Ventes flash à Dakar ») au moment de l'appel */
export const shopTagline = () => (cache ?? FALLBACK).tagline;
/** Couleurs de la boutique au moment de l'appel (visuels générés) */
export const shopBrand = () => normalizeBrand((cache ?? FALLBACK).brand);
