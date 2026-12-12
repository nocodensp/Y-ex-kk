-- Identifiant créé côté appareil pour qu'une commande remise en ligne par
-- Background Sync et par la page reste strictement idempotente.
alter table public.orders add column if not exists client_request_id uuid;
create unique index if not exists orders_client_request_id_uidx
  on public.orders (client_request_id);

drop function if exists public.place_order(text, integer, text, text, uuid, text, text, text, text);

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
begin
  if p_client_request_id is not null then
    select * into v_existing from public.orders where client_request_id = p_client_request_id;
    if found then return json_build_object('ref', v_existing.ref, 'total', v_existing.total, 'duplicate', true); end if;
  end if;

  if v_phone is null then raise exception 'TELEPHONE_INVALIDE' using hint = 'Numéro sénégalais attendu : 7X XXX XX XX'; end if;
  if coalesce(length(trim(p_name)), 0) < 2 then raise exception 'NOM_MANQUANT'; end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 20 then raise exception 'QUANTITE_INVALIDE'; end if;

  select * into v_product from public.products where slug = p_slug and active for update;
  if not found then raise exception 'PRODUIT_INDISPONIBLE'; end if;

  -- Le verrou produit sérialise aussi les reprises concurrentes d'une même file.
  if p_client_request_id is not null then
    select * into v_existing from public.orders where client_request_id = p_client_request_id;
    if found then return json_build_object('ref', v_existing.ref, 'total', v_existing.total, 'duplicate', true); end if;
  end if;

  v_ended := v_product.flash_ends_at is not null and v_product.flash_ends_at < now();
  if v_ended and v_product.flash_end_action = 'fermer' then raise exception 'VENTE_TERMINEE'; end if;
  v_price := case when v_ended and v_product.old_price is not null then v_product.old_price else v_product.price end;

  select * into v_existing from public.orders
   where customer_phone = v_phone and product_id = v_product.id
     and status in ('nouvelle', 'a_rappeler') and created_at > now() - interval '10 minutes'
   order by created_at desc limit 1;
  if found then return json_build_object('ref', v_existing.ref, 'total', v_existing.total, 'duplicate', true); end if;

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
    customer_name, customer_phone, zone_id, zone_label, landmark, message, source, client_request_id
  ) values (
    v_product.id, v_product.name, p_quantity, v_price, v_fee, v_price * p_quantity + v_fee,
    left(trim(p_name), 80), v_phone, p_zone_id, left(v_zone_label, 80),
    left(trim(coalesce(p_landmark, '')), 200), left(trim(coalesce(p_message, '')), 500),
    left(coalesce(nullif(trim(p_source), ''), 'direct'), 30), p_client_request_id
  ) on conflict do nothing returning * into v_order;

  if not found then
    select * into v_existing from public.orders where client_request_id = p_client_request_id;
    if found then return json_build_object('ref', v_existing.ref, 'total', v_existing.total, 'duplicate', true); end if;
    raise exception 'COMMANDE_NON_ENREGISTREE';
  end if;

  update public.products set reserved = reserved + p_quantity where id = v_product.id;
  perform public.log_order_event(v_order.id, null, 'nouvelle', 'Commande passée par le client');
  return json_build_object('ref', v_order.ref, 'total', v_order.total, 'duplicate', false);
end $$;

revoke execute on function public.place_order(text, integer, text, text, uuid, text, text, text, text, uuid) from public;
grant execute on function public.place_order(text, integer, text, text, uuid, text, text, text, text, uuid) to anon, authenticated;
