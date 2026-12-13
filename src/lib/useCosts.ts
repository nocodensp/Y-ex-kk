import { useCallback, useEffect, useState } from 'react';
import { supabase, type Order, type Product } from './supabase';
import { useLiveRefresh } from './useLiveRefresh';

export interface Supplier { id: string; name: string; phone: string; country: string; city: string; lead_days: number; notes: string; created_at: string }
export interface ProductCost { product_id: string; purchase_cost: number; extra_cost: number; ad_cost: number; supplier_id: string | null; lead_days: number | null }

/** Produits, coûts, fournisseurs et commandes des 60 derniers jours : la base des marges et du réapprovisionnement. */
export function useCostData() {
  const [products, setProducts] = useState<Product[]>([]);
  const [costs, setCosts] = useState<Map<string, ProductCost>>(new Map());
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loaded, setLoaded] = useState(false);
  const load = useCallback(async () => {
    const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
    const [p, c, s, o] = await Promise.all([
      supabase.from('products').select('*').is('archived_at', null).order('name'),
      supabase.from('product_costs').select('*'),
      supabase.from('suppliers').select('*').order('name'),
      supabase.from('orders').select('*').gte('created_at', since).limit(5000),
    ]);
    setProducts((p.data ?? []) as Product[]);
    setCosts(new Map(((c.data ?? []) as ProductCost[]).map((x) => [x.product_id, x])));
    setSuppliers((s.data ?? []) as Supplier[]);
    setOrders((o.data ?? []) as Order[]);
    setLoaded(true);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useLiveRefresh(load, { tables: ['products', 'product_costs', 'suppliers', 'orders'], every: 120_000 });
  return { products, costs, suppliers, orders, loaded, reload: load };
}

const SOLD: Order['status'][] = ['confirmee', 'en_route', 'livree'];

/** Ventes par jour (moyenne sur 14 jours, commandes confirmées, en route ou livrées) */
export function velocity(orders: Order[], productId: string, days = 14) {
  const since = Date.now() - days * 86_400_000;
  const qty = orders.filter((o) => o.product_id === productId && SOLD.includes(o.status) && new Date(o.created_at).getTime() >= since)
    .reduce((s, o) => s + o.quantity + (o.free_items ?? 0), 0);
  return qty / days;
}

/** Taux de refus réel d'un produit (échecs ÷ (livrées + échecs)), sur 60 jours ; null si trop peu de données */
export function refusalRate(orders: Order[], productId?: string) {
  const list = orders.filter((o) => !productId || o.product_id === productId);
  const done = list.filter((o) => o.status === 'livree').length;
  const fail = list.filter((o) => o.status === 'echec').length;
  return done + fail >= 5 ? fail / (done + fail) : null;
}

/** Bénéfice d'une vente livrée, en tenant compte des refus (les frais d'un colis refusé sont perdus) */
export function unitProfit(price: number, c: Pick<ProductCost, 'purchase_cost' | 'extra_cost' | 'ad_cost'>, refusal: number, lostPerRefusal = 0) {
  const cost = c.purchase_cost + c.extra_cost + c.ad_cost;
  const margin = price - cost;
  const r = Math.min(0.9, Math.max(0, refusal));
  return { cost, margin, real: Math.round(margin - (r / (1 - r)) * lostPerRefusal), pct: price > 0 ? margin / price : 0 };
}
