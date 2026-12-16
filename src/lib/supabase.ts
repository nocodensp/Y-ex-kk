import { createClient } from '@supabase/supabase-js';

// Projet Supabase de la boutique. La clé « publishable » est publique par conception (la sécurité
// repose sur les règles RLS) : elle sert de valeur par défaut si l'hébergeur n'a pas de variables.
const DEFAULT_URL = 'https://sieacvqdlrrpbnyjdhfa.supabase.co';
const DEFAULT_KEY = 'sb_publishable_dGAkSwEFj3MuYwfYHJlQew_oSnyQ2CB';
const envUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const envKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const url = envUrl && !envUrl.includes('xxxx') ? envUrl : DEFAULT_URL;
const key = envKey && !envKey.includes('xxxx') ? envKey : DEFAULT_KEY;

export const isConfigured = Boolean(url && key && !url.includes('xxxx'));
export const publicSupabaseUrl = url ?? '';
export const publicSupabaseAnonKey = key ?? '';

export const supabase = createClient(url || 'http://localhost', key || 'missing', {
  auth: { persistSession: true, autoRefreshToken: true },
});

export type Role = 'admin' | 'agent' | 'livreur';
export type OrderStatus = 'precommande' | 'nouvelle' | 'a_rappeler' | 'confirmee' | 'en_route' | 'livree' | 'annulee' | 'echec';

export interface Zone { id: string; name: string; delivery_fee: number; sort_order: number; active: boolean; center_lat: number | null; center_lng: number | null; radius_m: number }

export interface Product {
  /** mot-clé principal choisi pour le référencement */
  seo_keyword?: string;
  id: string; slug: string; name: string; description: string;
  usage_notes: string; category: string; video_url: string | null;
  price: number; old_price: number | null; stock: number; reserved: number;
  low_stock_alert: number; photos: string[]; flash_ends_at: string | null; active: boolean;
  flash_end_action: 'fermer' | 'prix_normal';
  availability: 'disponible' | 'bientot'; expected_date: string | null; expected_note: string; preorder_limit: number | null;
  offer_buy: number | null; offer_get: number | null; free_delivery: boolean; gift_text: string;
  /** mis en avant en haut de la boutique */
  featured?: boolean; archived_at?: string | null;
  created_at: string;
}

/** Grande bande d'annonce en haut de la boutique */
export interface Banner {
  id: string; image_url: string; title: string; subtitle: string; button_text: string;
  product_id: string | null; active: boolean; sort_order: number; ends_at: string | null; created_at: string;
}

export interface Order {
  is_preorder: boolean; free_items: number; offer_label: string;
  id: string; ref: string; product_id: string; product_name: string; quantity: number;
  unit_price: number; delivery_fee: number; total: number;
  customer_name: string; customer_phone: string; zone_id: string | null; zone_label: string;
  landmark: string; message: string; source: string; status: OrderStatus;
  call_attempts: number; next_call_at: string; cancel_reason: string | null; failure_reason: string | null;
  payment_method: string | null; agent_id: string | null; driver_id: string | null;
  confirmed_at: string | null; delivered_at: string | null; created_at: string; updated_at: string;
  driver_fee_paid_at: string | null; driver_fee_paid_by: string | null;
  cash_remitted_amount: number | null; cash_remitted_at: string | null; cash_remitted_by: string | null; cash_remittance_note: string | null;
  call_claimed_by: string | null; call_claimed_at: string | null;
  cash_declared_at: string | null; cash_declared_method: string | null; cash_declared_note: string | null;
}

export interface Profile {
  id: string; full_name: string; phone: string | null; role: Role; zone_ids: string[]; active: boolean;
  is_owner: boolean; permissions: string[];
  /** null = compte créé avec un lien d'invitation, en attente de validation */
  approved_at: string | null; invited_as: string; created_at: string;
  /** date à laquelle le membre a été supprimé de l'équipe (accès retirés, compte bloqué) */
  removed_at?: string | null;
}

/** Messages d'erreur lisibles pour les codes levés par les fonctions SQL. */
const ERRORS: Record<string, string> = {
  IA_SANS_ABONNEMENT: 'L’analyse IA est une option payante : choisis une formule dans Abonnement IA.',
  IA_CREDITS_EPUISES: 'Tu as utilisé toutes tes analyses du mois : renouvelle ou change de formule dans Abonnement IA.',
  IA_NON_RELIEE: 'Le service IA n’est pas encore relié : le propriétaire doit coller la clé dans Abonnement IA › Connexion.',
  IA_PATIENCE: 'Une analyse est déjà en cours : attends qu’elle se termine.',
  IA_DEMANDE_INVALIDE: 'Demande d’analyse invalide.',
  IA_FORMULE_INVALIDE: 'Cette formule n’existe plus. Actualise la page.',
  IA_REFERENCE_MANQUANTE: 'Indique la référence de la transaction reçue par SMS.',
  IA_PAIEMENT_EN_ATTENTE: 'Tu as déjà un paiement en cours de vérification.',
  IA_PAIEMENT_TRAITE: 'Ce paiement a déjà été traité. Actualise la page.',
  IA_CLE_INVALIDE: 'Cette clé n’est pas reconnue : elle doit commencer par sk-ant-.',
  PAYS_INVALIDE: 'Pays invalide.',
  ACHAT_INTROUVABLE: 'Commande d’achat introuvable. Actualise la page.',
  ACHAT_DEJA_RECU: 'Cette commande d’achat a déjà été reçue.',
  ACHAT_ANNULE: 'Cette commande d’achat est annulée.',
  SEO_PATIENCE: 'Une mise à jour vient d’être lancée : patiente une minute avant d’en relancer une.',
  SEO_CLE_INVALIDE: 'Cette clé n’est pas reconnue. Pour Google, colle tout le contenu du fichier .json ; pour Open PageRank, colle la clé API seule.',
  TELEPHONE_INVALIDE: 'Ce numéro ne semble pas valide. Écris un numéro sénégalais : 77 123 45 67.',
  NOM_MANQUANT: 'Écris ton prénom et ton nom.',
  QUANTITE_INVALIDE: 'Choisis une quantité entre 1 et 20.',
  PRODUIT_INDISPONIBLE: "Ce produit n'est plus disponible.",
  VENTE_TERMINEE: 'Trop tard, cette vente flash est terminée. Yéex ñàkk !',
  STOCK_INSUFFISANT: "Il n'en reste pas assez en stock pour cette quantité.",
  TROP_DE_COMMANDES: "Tu as déjà passé plusieurs commandes aujourd'hui. On t'appelle très vite.",
  ZONE_INVALIDE: 'Choisis ton quartier dans la liste.',
  LOCALISATION_REQUISE: 'Démarre ta tournée et autorise la localisation pour livrer : la boutique doit voir où tu en es.',
  COLIS_EN_COURS: 'Tu as encore des colis à livrer : livre-les ou signale un échec avant de terminer ta tournée.',
  ZONE_MANQUANTE: 'Indique ton quartier.',
  ACCES_REFUSE: "Tu n'as pas accès à cette action.",
  STATUT_INCOMPATIBLE: "Cette commande a déjà été traitée par quelqu'un d'autre. Actualise la liste.",
  MOTIF_REQUIS: 'Choisis un motif.',
  PAIEMENT_REQUIS: 'Indique le mode de paiement.',
  INVITATION_INVALIDE: 'Cette invitation a expiré ou a déjà été utilisée. Demande un nouveau lien.',
  ADMIN_EXISTE_DEJA: 'Un administrateur existe déjà. Demande une invitation.',
  LIVREUR_INVALIDE: 'Ce livreur est introuvable ou désactivé.',
  LIVRAISON_NON_REGLEE: 'Seule une livraison terminée et attribuée peut être réglée.',
  PROPRIETAIRE_PROTEGE: "Le compte de l'administrateur principal ne peut être ni supprimé, ni désactivé, ni limité.",
  FRAIS_INVALIDES: 'Frais de livraison invalides.',
  APPEL_DEJA_PRIS: 'Cette commande est déjà prise en charge par un autre membre. Actualise la liste.',
  APPEL_NON_RESERVE: 'Prends en charge cet appel avant de le traiter.',
  ECART_CAISSE_JUSTIFICATION: 'Indique une explication pour la différence de caisse.',
  RIEN_A_DECLARER: "Il n'y a plus d'argent à déclarer : tout est déjà signalé ou confirmé.",
  PRODUIT_COMMANDES_EN_COURS: 'Ce produit a encore des commandes en cours : termine-les ou annule-les avant de le supprimer.',
  PRODUIT_INTROUVABLE: 'Produit introuvable. Actualise la page.',
  CAISSE_DEJA_VERSEE: 'Cette remise a déjà été enregistrée. Actualise la page.',
  MONTANT_CAISSE_INVALIDE: 'Le montant remis est invalide.',
  DEJA_VALIDE: 'Ce membre a déjà été validé.',
  MEMBRE_INTROUVABLE: 'Membre introuvable.',
  RESERVATIONS_COMPLETES: 'Toutes les réservations pour ce produit sont déjà prises.',
  RESERVE_PROPRIETAIRE: "Seul l'administrateur principal peut donner le droit de gérer l'équipe.",
};

export function errorMessage(e: unknown): string {
  const raw = (e as { message?: string })?.message ?? String(e);
  for (const code of Object.keys(ERRORS)) if (raw.includes(code)) return ERRORS[code];
  if (/Failed to fetch|NetworkError/i.test(raw)) return 'Pas de connexion internet. Vérifie ta connexion et réessaie.';
  if (/Invalid login credentials/i.test(raw)) return 'E-mail ou mot de passe incorrect.';
  if (/already registered/i.test(raw)) return 'Cet e-mail a déjà un compte : connecte-toi.';
  return 'Une erreur est survenue. Réessaie dans un instant.';
}
