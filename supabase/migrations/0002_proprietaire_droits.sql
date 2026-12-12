-- Yéex Ñàkk — v1.1 : administrateur principal protégé et droits par membre
-- • Le premier administrateur devient le PROPRIÉTAIRE : il a tous les droits, et personne
--   (lui compris) ne peut le supprimer, le désactiver, changer son rôle ou lui retirer un droit.
-- • Chaque membre a une liste de droits que le propriétaire choisit :
--     tableau_de_bord  voir les chiffres du jour et l'argent chez les livreurs
--     commandes        voir toutes les commandes et attribuer les livreurs
--     appels           rappeler et confirmer les clients
--     livraison        livrer (voit seulement ses colis)
--     produits         produits, prix, stock et photos
--     zones            quartiers et frais de livraison
--     equipe           inviter et gérer les membres (seul le propriétaire peut accorder ce droit)

alter table public.profiles add column if not exists is_owner boolean not null default false;
alter table public.profiles add column if not exists permissions text[] not null default '{}';
alter table public.invitations add column if not exists permissions text[] not null default '{}';

create unique index if not exists profiles_un_seul_proprietaire on public.profiles ((true)) where is_owner;

create or replace function public.all_permissions() returns text[]
language sql immutable as $$
  select array['tableau_de_bord', 'commandes', 'appels', 'livraison', 'produits', 'zones', 'equipe']
$$;

create or replace function public.role_default_permissions(p_role public.user_role) returns text[]
language sql immutable as $$
  select case p_role
    when 'admin' then array['tableau_de_bord', 'commandes', 'appels', 'produits', 'zones']
    when 'agent' then array['appels']
    when 'livreur' then array['livraison']
  end
$$;

-- Le compte existant (créé avant cette mise à jour) est le propriétaire
update public.profiles set is_owner = true, permissions = public.all_permissions()
 where id = (select id from public.profiles where role = 'admin' order by created_at limit 1)
   and not exists (select 1 from public.profiles where is_owner);
update public.profiles set permissions = public.role_default_permissions(role)
 where not is_owner and permissions = '{}';

create or replace function public.has_perm(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                  where id = auth.uid() and active and (is_owner or p = any (permissions)))
$$;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and is_owner)
$$;

-- ---------------------------------------------------------------- protection du propriétaire
create or replace function public.protect_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.is_owner then raise exception 'PROPRIETAIRE_PROTEGE'; end if;
    return old;
  end if;
  if old.is_owner and (new.is_owner is distinct from true or new.active is distinct from true
      or new.role is distinct from 'admin') then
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
  return new;
end $$;

drop trigger if exists profiles_protect_owner on public.profiles;
create trigger profiles_protect_owner before update or delete on public.profiles
  for each row execute function public.protect_owner();

create or replace function public.protect_invitation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() and 'equipe' = any (new.permissions) then
    raise exception 'RESERVE_PROPRIETAIRE';
  end if;
  new.permissions := array(select distinct x from unnest(new.permissions) x where x = any (public.all_permissions()));
  if new.permissions = '{}' then new.permissions := public.role_default_permissions(new.role); end if;
  return new;
end $$;

drop trigger if exists invitations_protect on public.invitations;
create trigger invitations_protect before insert or update on public.invitations
  for each row execute function public.protect_invitation();

-- ---------------------------------------------------------------- équipe
create or replace function public.claim_first_admin(p_full_name text) returns public.profiles
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  if auth.uid() is null then raise exception 'NON_CONNECTE'; end if;
  if exists (select 1 from public.profiles) then raise exception 'ADMIN_EXISTE_DEJA'; end if;
  insert into public.profiles (id, full_name, role, is_owner, permissions)
  values (auth.uid(), left(trim(p_full_name), 80), 'admin', true, public.all_permissions())
  returning * into p;
  return p;
end $$;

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
  insert into public.profiles (id, full_name, phone, role, zone_ids, permissions)
  values (auth.uid(), left(trim(coalesce(nullif(p_full_name, ''), i.full_name)), 80),
          public.normalize_sn_phone(p_phone), i.role, i.zone_ids,
          coalesce(nullif(i.permissions, '{}'), public.role_default_permissions(i.role)))
  on conflict (id) do update set role = excluded.role, zone_ids = excluded.zone_ids,
    full_name = excluded.full_name, phone = excluded.phone, permissions = excluded.permissions, active = true
  returning * into p;
  update public.invitations set used_by = auth.uid(), used_at = now() where token = p_token;
  return p;
end $$;

-- ---------------------------------------------------------------- actions sur les commandes (contrôle par droits)
create or replace function public.agent_action(
  p_order uuid, p_action text, p_reason text default null,
  p_quantity integer default null, p_zone_id uuid default null, p_landmark text default null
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
      if v_delta > 0 and v_product.stock - v_product.reserved < v_delta then
        raise exception 'STOCK_INSUFFISANT';
      end if;
      update public.products set reserved = reserved + v_delta where id = o.product_id;
      o.quantity := p_quantity;
    end if;
    if p_zone_id is not null and p_zone_id is distinct from o.zone_id then
      select * into v_zone from public.zones where id = p_zone_id and active;
      if not found then raise exception 'ZONE_INVALIDE'; end if;
      o.zone_id := v_zone.id; o.zone_label := v_zone.name; o.delivery_fee := v_zone.delivery_fee;
    end if;
    if p_landmark is not null then o.landmark := left(trim(p_landmark), 200); end if;

    select p.id into v_driver
      from public.profiles p
     where p.active and (p.is_owner or 'livraison' = any (p.permissions)) and p.role = 'livreur'
       and o.zone_id = any (p.zone_ids)
     order by (select count(*) from public.orders x
                where x.driver_id = p.id and x.status in ('confirmee', 'en_route')) asc,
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
    update public.products set stock = greatest(stock - o.quantity, 0), reserved = greatest(reserved - o.quantity, 0)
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

create or replace function public.assign_driver(p_order uuid, p_driver uuid) returns public.orders
language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  if not public.has_perm('commandes') then raise exception 'ACCES_REFUSE'; end if;
  if p_driver is not null and not exists (
    select 1 from public.profiles where id = p_driver and active and (is_owner or 'livraison' = any (permissions))) then
    raise exception 'LIVREUR_INVALIDE';
  end if;
  update public.orders set driver_id = p_driver
   where id = p_order and status in ('confirmee', 'en_route')
  returning * into o;
  if not found then raise exception 'STATUT_INCOMPATIBLE'; end if;
  return o;
end $$;

create or replace function public.customer_history(p_phone text) returns json
language sql stable security definer set search_path = public as $$
  select case when not (public.has_perm('appels') or public.has_perm('commandes')) then null else json_build_object(
    'total', count(*),
    'livrees', count(*) filter (where status = 'livree'),
    'annulees', count(*) filter (where status = 'annulee'),
    'echecs', (select count(*) from public.order_events e join public.orders o2 on o2.id = e.order_id
                where o2.customer_phone = public.normalize_sn_phone(p_phone) and e.to_status = 'echec')
  ) end
  from public.orders where customer_phone = public.normalize_sn_phone(p_phone)
$$;

-- ---------------------------------------------------------------- règles d'accès par droits
drop policy if exists zones_admin on public.zones;
create policy zones_gestion on public.zones for all
  using (public.has_perm('zones')) with check (public.has_perm('zones'));

drop policy if exists products_admin on public.products;
create policy products_gestion on public.products for all
  using (public.has_perm('produits')) with check (public.has_perm('produits'));

drop policy if exists profiles_admin on public.profiles;
create policy profiles_gestion on public.profiles for update
  using (public.has_perm('equipe')) with check (public.has_perm('equipe'));

drop policy if exists orders_staff_read on public.orders;
create policy orders_lecture on public.orders for select
  using (public.has_perm('tableau_de_bord') or public.has_perm('commandes') or public.has_perm('appels')
         or (public.has_perm('livraison') and driver_id = auth.uid()));

drop policy if exists invitations_admin on public.invitations;
create policy invitations_gestion on public.invitations for all
  using (public.has_perm('equipe')) with check (public.has_perm('equipe'));

drop policy if exists produits_ajout on storage.objects;
drop policy if exists produits_modif on storage.objects;
drop policy if exists produits_suppr on storage.objects;
create policy produits_ajout on storage.objects for insert to authenticated
  with check (bucket_id = 'produits' and public.has_perm('produits'));
create policy produits_modif on storage.objects for update to authenticated
  using (bucket_id = 'produits' and public.has_perm('produits'));
create policy produits_suppr on storage.objects for delete to authenticated
  using (bucket_id = 'produits' and public.has_perm('produits'));

grant execute on function public.has_perm(text) to authenticated;
grant execute on function public.is_owner() to authenticated;
grant execute on function public.all_permissions() to authenticated;
grant execute on function public.role_default_permissions(public.user_role) to authenticated;
revoke execute on function public.protect_owner() from public;
revoke execute on function public.protect_invitation() from public;

alter publication supabase_realtime add table public.profiles;
