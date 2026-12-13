-- Yéex Ñàkk — v1.8 : page d'accueil client refaite
--  1. Produits « en vedette » (case à cocher) et suppression d'un produit.
--     Un produit déjà commandé ne peut pas disparaître de l'historique : il est alors archivé
--     (retiré de la boutique et de la liste) au lieu d'être effacé.
--  2. Annonces : grandes bandes image en haut de la boutique, avec lien vers un produit.
--  3. Pied de page : numéro à appeler, adresse / zone, horaires (réglages de la boutique).

alter table public.products
  add column if not exists featured boolean not null default false,
  add column if not exists archived_at timestamptz;

create or replace function public.delete_product(p_product uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('produits') then raise exception 'ACCES_REFUSE'; end if;
  if exists (select 1 from public.orders where product_id = p_product and status in ('precommande', 'nouvelle', 'a_rappeler', 'confirmee', 'en_route')) then
    raise exception 'PRODUIT_COMMANDES_EN_COURS';
  end if;
  if exists (select 1 from public.orders where product_id = p_product) then
    update public.products set active = false, featured = false, archived_at = now() where id = p_product;
    return 'archive';
  end if;
  delete from public.products where id = p_product;
  if not found then raise exception 'PRODUIT_INTROUVABLE'; end if;
  return 'supprime';
end $$;
revoke execute on function public.delete_product(uuid) from public, anon;
grant execute on function public.delete_product(uuid) to authenticated;

create table if not exists public.banners (
  id uuid primary key default gen_random_uuid(),
  image_url text not null,
  title text not null default '' check (length(title) <= 80),
  subtitle text not null default '' check (length(subtitle) <= 140),
  button_text text not null default '' check (length(button_text) <= 30),
  product_id uuid references public.products (id) on delete set null,
  active boolean not null default true,
  sort_order integer not null default 0,
  ends_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.banners enable row level security;
drop policy if exists banners_lecture on public.banners;
create policy banners_lecture on public.banners for select
  using ((active and (ends_at is null or ends_at > now())) or public.has_perm('produits'));
drop policy if exists banners_gestion on public.banners;
create policy banners_gestion on public.banners for all
  using (public.has_perm('produits')) with check (public.has_perm('produits'));
grant select on public.banners to anon, authenticated;
grant insert, update, delete on public.banners to authenticated;

alter table public.settings
  add column if not exists call_phone text,
  add column if not exists address text not null default 'Dakar, Sénégal',
  add column if not exists facebook_url text,
  add column if not exists tiktok_url text;
