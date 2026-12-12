-- Yéex Ñàkk — v1.3 : offres commerciales, produits « bientôt disponibles » (précommandes)
-- et configuration automatique des notifications push.
-- À exécuter APRÈS 0005 à 0008.
--
-- Offres (toutes facultatives, cumulables) :
--   • promotion : prix barré + vente flash (déjà en place)
--   • « Achetez X, recevez Y offerts » : offer_buy / offer_get
--   • livraison offerte : free_delivery
--   • cadeau offert : gift_text (texte libre, ex. « Une housse offerte »)
-- Disponibilité :
--   • disponible : vente normale avec stock
--   • bientot : le client RÉSERVE (précommande), sans stock réservé ; quand le produit
--     repasse « disponible » avec du stock, les réservations passent automatiquement
--     dans la liste « À appeler », dans l'ordre d'arrivée.

-- ---------------------------------------------------------------- statut de précommande
alter type public.order_status add value if not exists 'precommande' before 'nouvelle';

-- ---------------------------------------------------------------- produits
alter table public.products
  add column if not exists availability text not null default 'disponible',
  add column if not exists expected_date date,
  add column if not exists expected_note text not null default '',
  add column if not exists preorder_limit integer,
  add column if not exists offer_buy integer,
  add column if not exists offer_get integer,
  add column if not exists free_delivery boolean not null default false,
  add column if not exists gift_text text not null default '';

alter table public.products drop constraint if exists products_availability_chk;
alter table public.products add constraint products_availability_chk check (availability in ('disponible', 'bientot'));
alter table public.products drop constraint if exists products_offer_chk;
alter table public.products add constraint products_offer_chk check (
  (offer_buy is null and offer_get is null)
  or (offer_buy between 1 and 20 and offer_get between 1 and 20));
alter table public.products drop constraint if exists products_preorder_limit_chk;
alter table public.products add constraint products_preorder_limit_chk check (preorder_limit is null or preorder_limit >= 1);
alter table public.products drop constraint if exists products_gift_chk;
alter table public.products add constraint products_gift_chk check (length(gift_text) <= 80);

-- ---------------------------------------------------------------- commandes
alter table public.orders
  add column if not exists is_preorder boolean not null default false,
  add column if not exists free_items integer not null default 0,
  add column if not exists offer_label text not null default '';
alter table public.orders drop constraint if exists orders_free_items_chk;
alter table public.orders add constraint orders_free_items_chk check (free_items between 0 and 400);

-- Pièces offertes pour une quantité donnée (« Achetez 2, recevez 1 offert » → 4 achetées = 2 offertes)
create or replace function public.free_items_for(p public.products, p_quantity integer) returns integer
language sql immutable as $$
  select case when p.offer_buy is null or p.offer_get is null then 0
              else (p_quantity / p.offer_buy) * p.offer_get end
$$;

create or replace function public.offer_label_for(p public.products) returns text
language sql immutable as $$
  select concat_ws(' · ',
    case when p.offer_buy is not null then 'Achetez ' || p.offer_buy || ', ' || p.offer_get || ' offert' || case when p.offer_get > 1 then 's' else '' end end,
    case when p.free_delivery then 'Livraison offerte' end,
    nullif(trim(p.gift_text), ''))
$$;

-- ---------------------------------------------------------------- commande / réservation publique
create or replace function public.place_order(
  p_slug text, p_quantity integer, p_name text, p_phone text, p_zone_id uuid,
  p_zone_other text, p_landmark text, p_message text, p_source text,
  p_client_request_id uuid default null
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
  v_free integer;
  v_pre boolean;
  v_booked integer;
begin
  if p_client_request_id is not null then
    select * into v_existing from public.orders where client_request_id = p_client_request_id;
    if found then return json_build_object('ref', v_existing.ref, 'total', v_existing.total, 'duplicate', true, 'preorder', v_existing.is_preorder); end if;
  end if;

  if v_phone is null then raise exception 'TELEPHONE_INVALIDE' using hint = 'Numéro sénégalais attendu : 7X XXX XX XX'; end if;
  if coalesce(length(trim(p_name)), 0) < 2 then raise exception 'NOM_MANQUANT'; end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 20 then raise exception 'QUANTITE_INVALIDE'; end if;

  select * into v_product from public.products where slug = p_slug and active for update;
  if not found then raise exception 'PRODUIT_INDISPONIBLE'; end if;

  if p_client_request_id is not null then
    select * into v_existing from public.orders where client_request_id = p_client_request_id;
    if found then return json_build_object('ref', v_existing.ref, 'total', v_existing.total, 'duplicate', true, 'preorder', v_existing.is_preorder); end if;
  end if;

  v_pre := v_product.availability = 'bientot';
  v_ended := v_product.flash_ends_at is not null and v_product.flash_ends_at < now();
  if not v_pre and v_ended and v_product.flash_end_action = 'fermer' then raise exception 'VENTE_TERMINEE'; end if;
  v_price := case when v_ended and v_product.old_price is not null then v_product.old_price else v_product.price end;
  v_free := public.free_items_for(v_product, p_quantity);

  select * into v_existing from public.orders
   where customer_phone = v_phone and product_id = v_product.id
     and status in ('precommande', 'nouvelle', 'a_rappeler') and created_at > now() - interval '10 minutes'
   order by created_at desc limit 1;
  if found then return json_build_object('ref', v_existing.ref, 'total', v_existing.total, 'duplicate', true, 'preorder', v_existing.is_preorder); end if;

  select count(*) into v_today from public.orders
   where customer_phone = v_phone and created_at > now() - interval '24 hours';
  if v_today >= 5 then raise exception 'TROP_DE_COMMANDES'; end if;

  if v_pre then
    if v_product.preorder_limit is not null then
      select coalesce(sum(quantity + free_items), 0) into v_booked from public.orders
       where product_id = v_product.id and status = 'precommande';
      if v_booked + p_quantity + v_free > v_product.preorder_limit then raise exception 'RESERVATIONS_COMPLETES'; end if;
    end if;
  elsif v_product.stock - v_product.reserved < p_quantity + v_free then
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
  if v_product.free_delivery then v_fee := 0; end if;

  insert into public.orders (
    product_id, product_name, quantity, free_items, offer_label, unit_price, delivery_fee, total,
    customer_name, customer_phone, zone_id, zone_label, landmark, message, source, client_request_id,
    status, is_preorder
  ) values (
    v_product.id, v_product.name, p_quantity, v_free, public.offer_label_for(v_product), v_price, v_fee,
    v_price * p_quantity + v_fee,
    left(trim(p_name), 80), v_phone, p_zone_id, left(v_zone_label, 80),
    left(trim(coalesce(p_landmark, '')), 200), left(trim(coalesce(p_message, '')), 500),
    left(coalesce(nullif(trim(p_source), ''), 'direct'), 30), p_client_request_id,
    case when v_pre then 'precommande'::public.order_status else 'nouvelle'::public.order_status end, v_pre
  ) on conflict do nothing returning * into v_order;

  if not found then
    select * into v_existing from public.orders where client_request_id = p_client_request_id;
    if found then return json_build_object('ref', v_existing.ref, 'total', v_existing.total, 'duplicate', true, 'preorder', v_existing.is_preorder); end if;
    raise exception 'COMMANDE_NON_ENREGISTREE';
  end if;

  if not v_pre then
    update public.products set reserved = reserved + p_quantity + v_free where id = v_product.id;
  end if;
  perform public.log_order_event(v_order.id, null, v_order.status,
    case when v_pre then 'Réservation passée par le client (produit bientôt disponible)' else 'Commande passée par le client' end);
  return json_build_object('ref', v_order.ref, 'total', v_order.total, 'duplicate', false, 'preorder', v_pre);
end $$;

revoke execute on function public.place_order(text, integer, text, text, uuid, text, text, text, text, uuid) from public;
grant execute on function public.place_order(text, integer, text, text, uuid, text, text, text, text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------- arrivée du stock : les réservations passent « À appeler »
create or replace function public.release_preorders(p_product uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_product public.products;
  o public.orders;
  v_units integer;
  v_done integer := 0;
begin
  select * into v_product from public.products where id = p_product for update;
  if not found or v_product.availability <> 'disponible' then return 0; end if;
  for o in select * from public.orders where product_id = p_product and status = 'precommande'
           order by created_at for update loop
    v_units := o.quantity + o.free_items;
    exit when v_product.stock - v_product.reserved < v_units;
    update public.products set reserved = reserved + v_units where id = p_product
      returning * into v_product;
    update public.orders set status = 'nouvelle', next_call_at = now() where id = o.id;
    perform public.log_order_event(o.id, 'precommande', 'nouvelle', 'Produit arrivé : client à appeler');
    v_done := v_done + 1;
  end loop;
  return v_done;
end $$;
revoke execute on function public.release_preorders(uuid) from public;

create or replace function public.products_release_preorders() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.availability = 'disponible'
     and (old.availability is distinct from 'disponible' or new.stock > old.stock) then
    perform public.release_preorders(new.id);
  end if;
  return null;
end $$;
revoke execute on function public.products_release_preorders() from public;
drop trigger if exists products_release_preorders on public.products;
create trigger products_release_preorders after update of availability, stock on public.products
  for each row execute function public.products_release_preorders();

-- ---------------------------------------------------------------- appels (pièces offertes comprises dans le stock)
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
  v_new_free integer;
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
  select * into v_product from public.products where id = o.product_id for update;

  if p_action = 'confirmer' then
    if p_quantity is not null and p_quantity <> o.quantity then
      if p_quantity < 1 or p_quantity > 20 then raise exception 'QUANTITE_INVALIDE'; end if;
      v_new_free := public.free_items_for(v_product, p_quantity);
      v_delta := (p_quantity + v_new_free) - (o.quantity + o.free_items);
      if v_delta > 0 and v_product.stock - v_product.reserved < v_delta then raise exception 'STOCK_INSUFFISANT'; end if;
      update public.products set reserved = greatest(reserved + v_delta, 0) where id = o.product_id;
      o.quantity := p_quantity; o.free_items := v_new_free;
    end if;
    if p_zone_id is not null and p_zone_id is distinct from o.zone_id then
      select * into v_zone from public.zones where id = p_zone_id and active;
      if not found then raise exception 'ZONE_INVALIDE'; end if;
      o.zone_id := v_zone.id; o.zone_label := v_zone.name;
      o.delivery_fee := case when v_product.free_delivery then 0 else v_zone.delivery_fee end;
    end if;
    if o.zone_id is null and p_delivery_fee is not null and not v_product.free_delivery then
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
      quantity = o.quantity, free_items = o.free_items, zone_id = o.zone_id, zone_label = o.zone_label,
      delivery_fee = o.delivery_fee, landmark = o.landmark,
      total = o.unit_price * o.quantity + o.delivery_fee,
      status = 'confirmee', agent_id = auth.uid(), driver_id = v_driver,
      confirmed_at = now(), failure_reason = null
    where id = o.id returning * into o;
    perform public.log_order_event(o.id, v_from, 'confirmee', coalesce(p_reason, 'Confirmée par téléphone'));

  elsif p_action = 'pas_de_reponse' then
    if o.call_attempts + 1 >= 3 then
      update public.products set reserved = greatest(reserved - o.quantity - o.free_items, 0) where id = o.product_id;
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
    update public.products set reserved = greatest(reserved - o.quantity - o.free_items, 0) where id = o.product_id;
    update public.orders set status = 'annulee', cancel_reason = left(p_reason, 200), agent_id = auth.uid()
    where id = o.id returning * into o;
    perform public.log_order_event(o.id, v_from, 'annulee', p_reason);
  else
    raise exception 'ACTION_INCONNUE';
  end if;
  return o;
end $$;
grant execute on function public.agent_action(uuid, text, text, integer, uuid, text, integer) to authenticated;

-- ---------------------------------------------------------------- livraison (le stock sort avec les pièces offertes)
create or replace function public.driver_action(
  p_order uuid, p_action text, p_payment text default null, p_reason text default null
) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  v_from public.order_status;
  v_manager boolean := public.has_perm('commandes');
begin
  if not (public.has_perm('livraison') or v_manager) then raise exception 'ACCES_REFUSE'; end if;
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'COMMANDE_INTROUVABLE'; end if;
  if not v_manager and o.driver_id is distinct from auth.uid() then raise exception 'ACCES_REFUSE'; end if;
  v_from := o.status;

  if p_action = 'en_route' then
    if o.status <> 'confirmee' then raise exception 'STATUT_INCOMPATIBLE'; end if;
    update public.orders set status = 'en_route' where id = o.id returning * into o;
    perform public.log_order_event(o.id, 'confirmee', 'en_route', null);
  elsif p_action = 'livree' then
    if o.status not in ('confirmee', 'en_route') then raise exception 'STATUT_INCOMPATIBLE'; end if;
    if p_payment not in ('especes', 'wave', 'orange_money', 'autre') then raise exception 'PAIEMENT_REQUIS'; end if;
    update public.products set
      stock = greatest(stock - o.quantity - o.free_items, 0),
      reserved = greatest(reserved - o.quantity - o.free_items, 0)
     where id = o.product_id;
    update public.orders set status = 'livree', payment_method = p_payment, delivered_at = now()
     where id = o.id returning * into o;
    perform public.log_order_event(o.id, v_from, 'livree', 'Payé : ' || p_payment);
  elsif p_action = 'echec' then
    if o.status not in ('confirmee', 'en_route') then raise exception 'STATUT_INCOMPATIBLE'; end if;
    if coalesce(trim(p_reason), '') = '' then raise exception 'MOTIF_REQUIS'; end if;
    update public.orders set status = 'echec', failure_reason = left(p_reason, 200), driver_id = null, next_call_at = now()
     where id = o.id returning * into o;
    perform public.log_order_event(o.id, v_from, 'echec', p_reason);
  else
    raise exception 'ACTION_INCONNUE';
  end if;
  return o;
end $$;

-- ---------------------------------------------------------------- annulation (une réservation n'a rien bloqué en stock)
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
  if o.status <> 'precommande' then
    update public.products set reserved = greatest(reserved - o.quantity - o.free_items, 0) where id = o.product_id;
  end if;
  update public.orders set status = 'annulee', cancel_reason = left(p_reason, 200), driver_id = null
   where id = o.id returning * into o;
  perform public.log_order_event(o.id, v_from, 'annulee', p_reason);
  return o;
end $$;
grant execute on function public.cancel_order(uuid, text) to authenticated;

-- ---------------------------------------------------------------- notifications : secret créé par la base elle-même
-- Personne n'a de clé à recopier : la base génère le secret, le garde dans app_secrets
-- (illisible pour les comptes de l'application) et la fonction « notify » le relit.
insert into public.app_secrets (name, value)
values ('notify_config', jsonb_build_object(
  'url', 'https://sieacvqdlrrpbnyjdhfa.supabase.co/functions/v1/notify',
  'secret', encode(extensions.gen_random_bytes(32), 'hex')))
on conflict (name) do nothing;
