import { isConfigured, supabase } from './supabase';

type StoreEvent = 'page_view' | 'product_click';

const SESSION_KEY = 'yeex-nakk-audience-session-v1';
let sessionId: string | null = null;

function getSessionId() {
  if (sessionId) return sessionId;
  try {
    const saved = sessionStorage.getItem(SESSION_KEY);
    if (saved && /^[0-9a-f-]{36}$/i.test(saved)) return (sessionId = saved);
  } catch { /* la mémoire de session reste le recours */ }
  sessionId = crypto.randomUUID();
  try { sessionStorage.setItem(SESSION_KEY, sessionId); } catch { /* stockage bloqué */ }
  return sessionId;
}

/** Comptage anonyme, limité à la session du navigateur et à des événements publics. */
export function trackStoreEvent(event: StoreEvent, productSlug: string | null = null) {
  if (!isConfigured || !navigator.onLine) return;
  if (event === 'product_click' && !productSlug) return;
  // la base ne compte qu'une fois par session et par page : inutile de renvoyer le même événement
  const key = `yn-tracked:${event}:${productSlug ?? ''}`;
  try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch { /* stockage bloqué */ }
  void supabase.rpc('record_store_analytics', {
    p_event_type: event,
    p_product_slug: productSlug,
    p_session_id: getSessionId(),
  });
}

/** Recherche faite dans la boutique (anonyme) : sert à repérer les produits demandés qui manquent. */
export function trackStoreSearch(query: string, results: number) {
  const q = query.trim();
  if (!isConfigured || !navigator.onLine || q.length < 3) return;
  void supabase.rpc('record_store_search', { p_query: q, p_results: results, p_session_id: getSessionId() });
}

export interface StoreAnalytics {
  visits_today: number;
  sessions_today: number;
  clicks_today: number;
  visits_month: number;
  sessions_month: number;
  clicks_month: number;
  visits_all_time: number;
  sessions_all_time: number;
  clicks_all_time: number;
  visits_by_day: { day: string; visits: number }[];
  products_today: { slug: string; name: string; views: number; clicks: number }[];
}

export const EMPTY_STORE_ANALYTICS: StoreAnalytics = {
  visits_today: 0, sessions_today: 0, clicks_today: 0,
  visits_month: 0, sessions_month: 0, clicks_month: 0,
  visits_all_time: 0, sessions_all_time: 0, clicks_all_time: 0,
  visits_by_day: [], products_today: [],
};

export async function loadStoreAnalytics() {
  const { data, error } = await supabase.rpc('get_store_analytics');
  if (error) throw error;
  return { ...EMPTY_STORE_ANALYTICS, ...(data as Partial<StoreAnalytics>) };
}
