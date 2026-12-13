-- Yéex Ñàkk — v1.4 : validation des nouveaux membres, liens d'invitation de 15 minutes,
-- droits du tableau de bord bloc par bloc.
--
-- 1. Un lien d'invitation ne vaut plus que 15 minutes et ne sert qu'une fois.
-- 2. Créer son compte avec le lien NE DONNE PAS accès : le compte reste « en attente »
--    tant qu'un administrateur (droit « equipe ») ne l'a pas validé. Tant qu'il n'est pas
--    validé, has_perm() répond non partout : il ne voit ni ne fait rien.
-- 3. « tableau_de_bord » ouvre la page ; chaque bloc a son propre droit :
--      tb_activite     commandes reçues, à appeler, en livraison, livrées, taux de confirmation
--      tb_argent       argent encaissé et argent chez les livreurs
--      tb_ventes       ventes de la semaine, graphique, meilleures ventes
--      tb_audience     visites de la boutique et produits consultés
--      tb_paiements    frais à verser aux livreurs
--      tb_sources      d'où viennent les commandes
--      tb_stock        produits en stock bas

-- ---------------------------------------------------------------- liste des droits
create or replace function public.all_permissions() returns text[]
language sql immutable as $$
  select array['tableau_de_bord', 'tb_activite', 'tb_argent', 'tb_ventes', 'tb_audience', 'tb_paiements',
               'tb_sources', 'tb_stock', 'commandes', 'appels', 'livraison', 'produits', 'zones', 'equipe']
$$;

create or replace function public.role_default_permissions(p_role public.user_role) returns text[]
language sql immutable as $$
  select case p_role
    when 'admin' then array['tableau_de_bord', 'tb_activite', 'tb_argent', 'tb_ventes', 'tb_audience',
                            'tb_paiements', 'tb_sources', 'tb_stock', 'commandes', 'appels', 'produits', 'zones']
    when 'agent' then array['appels']
    when 'livreur' then array['livraison']
  end
$$;

-- ---------------------------------------------------------------- validation des membres
alter table public.profiles
  add column if not exists approved_at timestamptz default now(),
  add column if not exists approved_by uuid references public.profiles (id),
  add column if not exists invited_as text not null default '',
  add column if not exists invited_by uuid references public.profiles (id);

-- les comptes déjà en place restent validés ; ceux qui avaient le tableau de bord gardent tous ses blocs
update public.profiles set approved_at = coalesce(approved_at, created_at);
update public.profiles
   set permissions = array(select distinct x from unnest(permissions || array['tb_activite', 'tb_argent', 'tb_ventes',
                           'tb_audience', 'tb_paiements', 'tb_sources', 'tb_stock']) x)
 where not is_owner and 'tableau_de_bord' = any (permissions);
update public.invitations
   set permissions = array(select distinct x from unnest(permissions || array['tb_activite', 'tb_argent', 'tb_ventes',
                           'tb_audience', 'tb_paiements', 'tb_sources', 'tb_stock']) x)
 where 'tableau_de_bord' = any (permissions) and used_at is null;

-- un droit n'existe que pour un compte actif ET validé (le propriétaire l'est toujours)
create or replace function public.has_perm(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                  where id = auth.uid() and active and (is_owner or (approved_at is not null and p = any (permissions))))
$$;

create or replace function public.protect_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.is_owner then raise exception 'PROPRIETAIRE_PROTEGE'; end if;
    return old;
  end if;
  if old.is_owner and (new.is_owner is distinct from true or new.active is distinct from true
      or new.role is distinct from 'admin' or new.approved_at is null) then
    raise exception 'PROPRIETAIRE_PROTEGE';
  end if;
  if old.is_owner then
    new.permissions := public.all_permissions();
  end if;
  if not old.is_owner and new.is_owner then
    raise exception 'PROPRIETAIRE_PROTEGE';
  end if;
  -- seul le propriétaire accorde le droit de gérer l'équipe
  if not public.is_owner() and 'equipe' = any (new.permissions) and not ('equipe' = any (old.permissions)) then
    raise exception 'RESERVE_PROPRIETAIRE';
  end if;
  new.permissions := array(select distinct x from unnest(new.permissions) x where x = any (public.all_permissions()));
  -- pas de bloc du tableau de bord sans accès au tableau de bord
  if not ('tableau_de_bord' = any (new.permissions)) then
    new.permissions := array(select x from unnest(new.permissions) x where x not like 'tb\_%');
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- invitations : 15 minutes
alter table public.invitations alter column expires_at set default now() + interval '15 minutes';
-- les liens encore ouverts sont ramenés à 15 minutes au plus
update public.invitations set expires_at = least(expires_at, now() + interval '15 minutes') where used_at is null;

create or replace function public.protect_invitation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() and 'equipe' = any (new.permissions) then
    raise exception 'RESERVE_PROPRIETAIRE';
  end if;
  new.permissions := array(select distinct x from unnest(new.permissions) x where x = any (public.all_permissions()));
  if not ('tableau_de_bord' = any (new.permissions)) then
    new.permissions := array(select x from unnest(new.permissions) x where x not like 'tb\_%');
  end if;
  if new.permissions = '{}' then new.permissions := public.role_default_permissions(new.role); end if;
  -- la durée est imposée par la base : impossible de créer un lien de plus de 15 minutes
  if tg_op = 'INSERT' then
    new.expires_at := now() + interval '15 minutes';
  elsif new.expires_at > old.expires_at then
    new.expires_at := old.expires_at;
  end if;
  return new;
end $$;

-- créer son compte avec le lien = demande d'accès, en attente de validation
create or replace function public.accept_invitation(p_token text, p_full_name text, p_phone text) returns public.profiles
language plpgsql security definer set search_path = public as $$
declare
  i public.invitations;
  p public.profiles;
begin
  if auth.uid() is null then raise exception 'NON_CONNECTE'; end if;
  if exists (select 1 from public.profiles where id = auth.uid() and is_owner) then
    raise exception 'PROPRIETAIRE_PROTEGE';
  end if;
  select * into i from public.invitations where token = p_token for update;
  if not found or i.used_at is not null or i.expires_at < now() then
    raise exception 'INVITATION_INVALIDE';
  end if;
  insert into public.profiles (id, full_name, phone, role, zone_ids, permissions, approved_at, approved_by, invited_as, invited_by)
  values (auth.uid(), left(trim(coalesce(nullif(p_full_name, ''), i.full_name)), 80),
          public.normalize_sn_phone(p_phone), i.role, i.zone_ids,
          coalesce(nullif(i.permissions, '{}'), public.role_default_permissions(i.role)),
          null, null, i.full_name, i.created_by)
  on conflict (id) do update set role = excluded.role, zone_ids = excluded.zone_ids,
    full_name = excluded.full_name, phone = excluded.phone, permissions = excluded.permissions, active = true,
    approved_at = null, approved_by = null, invited_as = excluded.invited_as, invited_by = excluded.invited_by
  returning * into p;
  update public.invitations set used_by = auth.uid(), used_at = now() where token = p_token;
  return p;
end $$;

-- valider (avec les droits choisis) ou refuser une demande d'accès
create or replace function public.review_member(p_member uuid, p_approve boolean, p_permissions text[] default null)
returns public.profiles
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  if not public.has_perm('equipe') then raise exception 'ACCES_REFUSE'; end if;
  select * into p from public.profiles where id = p_member for update;
  if not found or p.is_owner then raise exception 'MEMBRE_INTROUVABLE'; end if;
  if p.approved_at is not null then raise exception 'DEJA_VALIDE'; end if;
  if p_approve then
    update public.profiles set approved_at = now(), approved_by = auth.uid(), active = true,
           permissions = coalesce(p_permissions, permissions)
     where id = p_member returning * into p;
  else
    update public.profiles set active = false, permissions = '{}' where id = p_member returning * into p;
  end if;
  return p;
end $$;
revoke execute on function public.review_member(uuid, boolean, text[]) from public;
grant execute on function public.review_member(uuid, boolean, text[]) to authenticated;

-- ---------------------------------------------------------------- alerte « nouvelle demande d'accès »
create or replace function public.notify_member_request() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare cfg jsonb;
begin
  if new.approved_at is null and new.active and not new.is_owner
     and (tg_op = 'INSERT' or old.approved_at is not null or not old.active) then
    select value into cfg from public.app_secrets where name = 'notify_config';
    if cfg is not null then
      perform net.http_post(url := cfg->>'url',
        headers := jsonb_build_object('content-type', 'application/json', 'x-notify-secret', cfg->>'secret'),
        body := jsonb_build_object('member_id', new.id));
    end if;
  end if;
  return null;
end $$;
revoke execute on function public.notify_member_request() from public;
drop trigger if exists profiles_notify_request on public.profiles;
create trigger profiles_notify_request after insert or update of approved_at, active on public.profiles
  for each row execute function public.notify_member_request();

-- ---------------------------------------------------------------- livreurs non validés : aucun colis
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
     where p.active and p.approved_at is not null and (p.is_owner or 'livraison' = any (p.permissions)) and p.role = 'livreur'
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

create or replace function public.assign_driver(p_order uuid, p_driver uuid) returns public.orders
language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  if not public.has_perm('commandes') then raise exception 'ACCES_REFUSE'; end if;
  if p_driver is not null and not exists (
    select 1 from public.profiles where id = p_driver and active and approved_at is not null
       and (is_owner or 'livraison' = any (permissions))) then
    raise exception 'LIVREUR_INVALIDE';
  end if;
  update public.orders set driver_id = p_driver
   where id = p_order and status in ('confirmee', 'en_route')
  returning * into o;
  if not found then raise exception 'STATUT_INCOMPATIBLE'; end if;
  return o;
end $$;

-- ---------------------------------------------------------------- audience : droit « tb_audience »
drop policy if exists store_analytics_dashboard_read on public.store_analytics_daily;
create policy store_analytics_dashboard_read on public.store_analytics_daily
  for select to authenticated using (public.has_perm('tb_audience'));
create or replace function public.get_store_analytics() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Africa/Dakar')::date;
  v_month_start date := date_trunc('month', (now() at time zone 'Africa/Dakar'))::date;
  v_result jsonb;
begin
  if not public.has_perm('tb_audience') then raise exception 'ACCES_REFUSE'; end if;

  select jsonb_build_object(
    'visits_today', coalesce((select sum(event_count) from public.store_analytics_daily where event_date = v_today and event_type = 'page_view'), 0),
    'sessions_today', (select count(distinct session_id) from public.store_analytics_session_events where event_date = v_today and event_type = 'page_view'),
    'clicks_today', coalesce((select sum(event_count) from public.store_analytics_daily where event_date = v_today and event_type = 'product_click'), 0),
    'visits_month', coalesce((select sum(event_count) from public.store_analytics_daily where event_date between v_month_start and v_today and event_type = 'page_view'), 0),
    'sessions_month', (select count(distinct session_id) from public.store_analytics_session_events where event_date between v_month_start and v_today and event_type = 'page_view'),
    'clicks_month', coalesce((select sum(event_count) from public.store_analytics_daily where event_date between v_month_start and v_today and event_type = 'product_click'), 0),
    'visits_all_time', coalesce((select sum(event_count) from public.store_analytics_daily where event_type = 'page_view'), 0),
    'sessions_all_time', (select count(distinct session_id) from public.store_analytics_session_events where event_type = 'page_view'),
    'clicks_all_time', coalesce((select sum(event_count) from public.store_analytics_daily where event_type = 'product_click'), 0),
    'visits_by_day', coalesce((
      select jsonb_agg(jsonb_build_object('day', d::date::text, 'visits', coalesce(a.event_count, 0)) order by d)
      from generate_series(v_month_start, v_today, interval '1 day') d
      left join (
        select event_date, sum(event_count) as event_count from public.store_analytics_daily
        where event_type = 'page_view' group by event_date
      ) a on a.event_date = d::date
    ), '[]'::jsonb),
    'products_today', coalesce((
      select jsonb_agg(jsonb_build_object('slug', ranked.slug, 'name', ranked.name, 'views', ranked.views, 'clicks', ranked.clicks) order by ranked.clicks desc, ranked.views desc)
      from (
        select p.slug, p.name, coalesce(v.event_count, 0) as views, coalesce(c.event_count, 0) as clicks
        from public.products p
        left join public.store_analytics_daily v on v.event_date = v_today and v.event_type = 'page_view' and v.product_slug = p.slug
        left join public.store_analytics_daily c on c.event_date = v_today and c.event_type = 'product_click' and c.product_slug = p.slug
        where p.active and (v.event_count is not null or c.event_count is not null)
        order by coalesce(c.event_count, 0) desc, coalesce(v.event_count, 0) desc
        limit 5
      ) ranked
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end $$;
