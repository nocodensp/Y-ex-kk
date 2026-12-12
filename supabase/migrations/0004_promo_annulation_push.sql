-- Yéex Ñàkk — v1.2
-- 1. Fin de vente flash au choix : fermer la vente, ou revenir au prix normal (prix barré)
-- 2. Frais de livraison saisis au téléphone pour les commandes hors zone
-- 3. Annulation d'une commande déjà confirmée
-- 4. Notifications push (application fermée) : abonnements + appel de la fonction « notify »

-- ---------------------------------------------------------------- 1. fin de promo
alter table public.products add column if not exists flash_end_action text not null default 'fermer'
  check (flash_end_action in ('fermer', 'prix_normal'));

create or replace function public.place_order(
  p_slug text, p_quantity integer, p_name text, p_phone text, p_zone_id uuid,
  p_zone_other text, p_landmark text, p_message text, p_source text
) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_phone text := public.normalize_sn_phone(p_phone);
  v_product public.products;
  v_zone public.zones;
  v_zone_label text;
  v_fee integer := 0;
  v_existing public.orders;
  v_today integer;
  v_order public.orders;
  v_ended boolean;
  v_price integer;
begin
  if v_phone is null then
    raise exception 'TELEPHONE_INVALIDE' using hint = 'Numéro sénégalais attendu : 7X XXX XX XX';
  end if;
  if coalesce(length(trim(p_name)), 0) < 2 then raise exception 'NOM_MANQUANT'; end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 20 then raise exception 'QUANTITE_INVALIDE'; end if;

  select * into v_product from public.products where slug = p_slug and active for update;
  if not found then raise exception 'PRODUIT_INDISPONIBLE'; end if;

  v_ended := v_product.flash_ends_at is not null and v_product.flash_ends_at < now();
  if v_ended and v_product.flash_end_action = 'fermer' then raise exception 'VENTE_TERMINEE'; end if;
  -- promo terminée avec « prix normal » : le client paie l'ancien prix
  v_price := case when v_ended and v_product.old_price is not null then v_product.old_price else v_product.price end;

  select * into v_existing from public.orders
   where customer_phone = v_phone and product_id = v_product.id
     and status in ('nouvelle', 'a_rappeler') and created_at > now() - interval '10 minutes'
   order by created_at desc limit 1;
  if found then
    return json_build_object('ref', v_existing.ref, 'total', v_existing.total, 'duplicate', true);
  end if;

  select count(*) into v_today from public.orders
   where customer_phone = v_phone and created_at > now() - interval '24 hours';
  if v_today >= 5 then raise exception 'TROP_DE_COMMANDES'; end if;

  if v_product.stock - v_product.reserved < p_quantity then
    raise exception 'STOCK_INSUFFISANT' using detail = (v_product.stock - v_product.reserved)::text;
  end if;

  if p_zone_id is not null then
    select * into v_zone from public.zones where id = p_zone_id and active;
    if not found then raise exception 'ZONE_INVALIDE'; end if;
    v_zone_label := v_zone.name; v_fee := v_zone.delivery_fee;
  else
    v_zone_label := trim(coalesce(p_zone_other, ''));
    if length(v_zone_label) < 2 then raise exception 'ZONE_MANQUANTE'; end if;
  end if;

  insert into public.orders (
    product_id, product_name, quantity, unit_price, delivery_fee, total,
    customer_name, customer_phone, zone_id, zone_label, landmark, message, source
  ) values (
    v_product.id, v_product.name, p_quantity, v_price, v_fee, v_price * p_quantity + v_fee,
    left(trim(p_name), 80), v_phone, p_zone_id, left(v_zone_label, 80),
    left(trim(coalesce(p_landmark, '')), 200), left(trim(coalesce(p_message, '')), 500),
    left(coalesce(nullif(trim(p_source), ''), 'direct'), 30)
  ) returning * into v_order;

  update public.products set reserved = reserved + p_quantity where id = v_product.id;
  perform public.log_order_event(v_order.id, null, 'nouvelle', 'Commande passée par le client');
  return json_build_object('ref', v_order.ref, 'total', v_order.total, 'duplicate', false);
end $$;

-- ---------------------------------------------------------------- 2. frais hors zone
drop function if exists public.agent_action(uuid, text, text, integer, uuid, text);
create or replace function public.agent_action(
  p_order uuid, p_action text, p_reason text default null,
  p_quantity integer default null, p_zone_id uuid default null, p_landmark text default null,
  p_delivery_fee integer default null
) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  v_product public.products;
  v_zone public.zones;
  v_delta integer;
  v_driver uuid;
  v_from public.order_status;
begin
  if not public.has_perm('appels') then raise exception 'ACCES_REFUSE'; end if;

  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'COMMANDE_INTROUVABLE'; end if;
  v_from := o.status;
  if o.status not in ('nouvelle', 'a_rappeler', 'echec') then
    raise exception 'STATUT_INCOMPATIBLE' using detail = o.status::text;
  end if;

  if p_action = 'confirmer' then
    if p_quantity is not null and p_quantity <> o.quantity then
      if p_quantity < 1 or p_quantity > 20 then raise exception 'QUANTITE_INVALIDE'; end if;
      select * into v_product from public.products where id = o.product_id for update;
      v_delta := p_quantity - o.quantity;
      if v_delta > 0 and v_product.stock - v_product.reserved < v_delta then raise exception 'STOCK_INSUFFISANT'; end if;
      update public.products set reserved = reserved + v_delta where id = o.product_id;
      o.quantity := p_quantity;
    end if;
    if p_zone_id is not null and p_zone_id is distinct from o.zone_id then
      select * into v_zone from public.zones where id = p_zone_id and active;
      if not found then raise exception 'ZONE_INVALIDE'; end if;
      o.zone_id := v_zone.id; o.zone_label := v_zone.name; o.delivery_fee := v_zone.delivery_fee;
    end if;
    -- commande hors zone : le téléconseiller fixe les frais au téléphone
    if o.zone_id is null and p_delivery_fee is not null then
      if p_delivery_fee < 0 or p_delivery_fee > 100000 then raise exception 'FRAIS_INVALIDES'; end if;
      o.delivery_fee := p_delivery_fee;
    end if;
    if p_landmark is not null then o.landmark := left(trim(p_landmark), 200); end if;

    select p.id into v_driver
      from public.profiles p
     where p.active and (p.is_owner or 'livraison' = any (p.permissions)) and p.role = 'livreur'
       and o.zone_id = any (p.zone_ids)
     order by (select count(*) from public.orders x where x.driver_id = p.id and x.status in ('confirmee', 'en_route')) asc,
              p.created_at asc
     limit 1;

    update public.orders set
      quantity = o.quantity, zone_id = o.zone_id, zone_label = o.zone_label,
      delivery_fee = o.delivery_fee, landmark = o.landmark,
      total = o.unit_price * o.quantity + o.delivery_fee,
      status = 'confirmee', agent_id = auth.uid(), driver_id = v_driver,
      confirmed_at = now(), failure_reason = null
    where id = o.id returning * into o;
    perform public.log_order_event(o.id, v_from, 'confirmee', coalesce(p_reason, 'Confirmée par téléphone'));

  elsif p_action = 'pas_de_reponse' then
    if o.call_attempts + 1 >= 3 then
      update public.products set reserved = greatest(reserved - o.quantity, 0) where id = o.product_id;
      update public.orders set call_attempts = call_attempts + 1, status = 'annulee',
        cancel_reason = 'Injoignable après 3 appels', agent_id = auth.uid()
      where id = o.id returning * into o;
      perform public.log_order_event(o.id, v_from, 'annulee', 'Injoignable après 3 appels');
    else
      update public.orders set call_attempts = call_attempts + 1, status = 'a_rappeler',
        next_call_at = now() + interval '30 minutes', agent_id = auth.uid()
      where id = o.id returning * into o;
      perform public.log_order_event(o.id, v_from, 'a_rappeler', 'Pas de réponse (appel ' || o.call_attempts || '/3)');
    end if;

  elsif p_action = 'annuler' then
    if coalesce(trim(p_reason), '') = '' then raise exception 'MOTIF_REQUIS'; end if;
    update public.products set reserved = greatest(reserved - o.quantity, 0) where id = o.product_id;
    update public.orders set status = 'annulee', cancel_reason = left(p_reason, 200), agent_id = auth.uid()
    where id = o.id returning * into o;
    perform public.log_order_event(o.id, v_from, 'annulee', p_reason);
  else
    raise exception 'ACTION_INCONNUE';
  end if;
  return o;
end $$;
grant execute on function public.agent_action(uuid, text, text, integer, uuid, text, integer) to authenticated;

-- ---------------------------------------------------------------- 3. annuler une commande confirmée
create or replace function public.cancel_order(p_order uuid, p_reason text) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  v_from public.order_status;
begin
  if not (public.has_perm('commandes') or public.has_perm('appels')) then raise exception 'ACCES_REFUSE'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'MOTIF_REQUIS'; end if;
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'COMMANDE_INTROUVABLE'; end if;
  if o.status in ('livree', 'annulee') then raise exception 'STATUT_INCOMPATIBLE'; end if;
  v_from := o.status;
  update public.products set reserved = greatest(reserved - o.quantity, 0) where id = o.product_id;
  update public.orders set status = 'annulee', cancel_reason = left(p_reason, 200), driver_id = null
   where id = o.id returning * into o;
  perform public.log_order_event(o.id, v_from, 'annulee', p_reason);
  return o;
end $$;
grant execute on function public.cancel_order(uuid, text) to authenticated;

-- ---------------------------------------------------------------- 4. notifications push
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists push_moi on public.push_subscriptions;
create policy push_moi on public.push_subscriptions for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- clés et journal internes, lus seulement par la fonction serveur (aucune règle d'accès = personne d'autre)
create table if not exists public.app_secrets (name text primary key, value jsonb not null, created_at timestamptz not null default now());
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;

create table if not exists public.push_log (key text primary key, created_at timestamptz not null default now());
alter table public.push_log enable row level security;
revoke all on public.push_log from anon, authenticated;

create extension if not exists pg_net with schema extensions;

create or replace function public.notify_order_change() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status or new.driver_id is distinct from old.driver_id then
    perform net.http_post(
      url := 'https://sieacvqdlrrpbnyjdhfa.supabase.co/functions/v1/notify',
      body := jsonb_build_object('order_id', new.id),
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
  end if;
  return new;
end $$;
revoke execute on function public.notify_order_change() from public;

drop trigger if exists orders_notify on public.orders;
create trigger orders_notify after insert or update on public.orders
  for each row execute function public.notify_order_change();
