-- Yéex Ñàkk — schéma v1
-- Commandes sans paiement en ligne : Nouvelle → (À rappeler) → Confirmée → En route → Livrée,
-- ou Annulée / Échec. Trois rôles : admin, agent (téléconseiller), livreur.
-- Toutes les modifications de commandes passent par des fonctions qui vérifient le rôle et
-- tiennent le stock à jour ; les tables ne sont jamais modifiables directement par un client.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- types
create type public.user_role as enum ('admin', 'agent', 'livreur');
create type public.order_status as enum ('nouvelle', 'a_rappeler', 'confirmee', 'en_route', 'livree', 'annulee', 'echec');

-- ---------------------------------------------------------------- tables
create table public.zones (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  delivery_fee integer not null default 0 check (delivery_fee >= 0),
  sort_order integer not null default 0,
  active boolean not null default true
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  phone text,
  role public.user_role not null default 'agent',
  zone_ids uuid[] not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(name) between 2 and 120),
  description text not null default '',
  usage_notes text not null default '',
  category text not null default 'Divers' check (length(category) between 2 and 40),
  -- lien d'une vidéo déjà publiée (Facebook, YouTube, TikTok, Instagram) : aucune vidéo n'est stockée ici
  video_url text check (video_url is null or video_url ~* '^https://'),
  price integer not null check (price >= 0),
  old_price integer check (old_price is null or old_price >= 0),
  stock integer not null default 0 check (stock >= 0),
  reserved integer not null default 0 check (reserved >= 0),
  low_stock_alert integer not null default 3 check (low_stock_alert >= 0),
  photos text[] not null default '{}',
  flash_ends_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reserved_le_stock check (reserved <= stock)
);

create sequence public.order_ref_seq start 1001;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default ('YN-' || nextval('public.order_ref_seq')),
  product_id uuid not null references public.products (id),
  product_name text not null,
  quantity integer not null check (quantity between 1 and 20),
  unit_price integer not null check (unit_price >= 0),
  delivery_fee integer not null default 0 check (delivery_fee >= 0),
  total integer not null check (total >= 0),
  customer_name text not null,
  customer_phone text not null,
  zone_id uuid references public.zones (id),
  zone_label text not null,
  landmark text not null default '',
  message text not null default '',
  source text not null default 'direct',
  status public.order_status not null default 'nouvelle',
  call_attempts integer not null default 0,
  next_call_at timestamptz not null default now(),
  cancel_reason text,
  failure_reason text,
  payment_method text check (payment_method in ('especes', 'wave', 'orange_money', 'autre')),
  agent_id uuid references public.profiles (id),
  driver_id uuid references public.profiles (id),
  confirmed_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_status_next_call_idx on public.orders (status, next_call_at);
create index orders_phone_idx on public.orders (customer_phone);
create index orders_driver_status_idx on public.orders (driver_id, status);
create index orders_created_idx on public.orders (created_at desc);

create table public.order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  actor_id uuid references public.profiles (id),
  from_status public.order_status,
  to_status public.order_status not null,
  note text,
  created_at timestamptz not null default now()
);
create index order_events_order_idx on public.order_events (order_id, created_at);

create table public.invitations (
  token text primary key default encode(gen_random_bytes(18), 'hex'),
  role public.user_role not null,
  full_name text not null default '',
  zone_ids uuid[] not null default '{}',
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_by uuid references public.profiles (id),
  used_at timestamptz
);

-- ---------------------------------------------------------------- utilitaires
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger products_touch before update on public.products
  for each row execute function public.touch_updated_at();
create trigger orders_touch before update on public.orders
  for each row execute function public.touch_updated_at();

-- Rôle de l'utilisateur connecté (null si non connecté ou désactivé)
create or replace function public.my_role() returns public.user_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active
$$;

-- Numéro sénégalais normalisé : 9 chiffres commençant par 70, 75, 76, 77 ou 78
create or replace function public.normalize_sn_phone(p text) returns text
language plpgsql immutable as $$
declare
  d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
begin
  if d like '00221%' then d := substr(d, 6);
  elsif d like '221%' and length(d) = 12 then d := substr(d, 4);
  end if;
  if d !~ '^7[05678][0-9]{7}$' then
    return null;
  end if;
  return d;
end $$;

create or replace function public.log_order_event(p_order uuid, p_from public.order_status, p_to public.order_status, p_note text)
returns void language sql security definer set search_path = public as $$
  insert into public.order_events (order_id, actor_id, from_status, to_status, note)
  values (p_order, auth.uid(), p_from, p_to, p_note);
$$;

-- ---------------------------------------------------------------- commande publique
-- Appelée par la page produit, sans compte. Calcule tout côté serveur.
create or replace function public.place_order(
  p_slug text,
  p_quantity integer,
  p_name text,
  p_phone text,
  p_zone_id uuid,
  p_zone_other text,
  p_landmark text,
  p_message text,
  p_source text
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
begin
  if v_phone is null then
    raise exception 'TELEPHONE_INVALIDE' using hint = 'Numéro sénégalais attendu : 7X XXX XX XX';
  end if;
  if coalesce(length(trim(p_name)), 0) < 2 then
    raise exception 'NOM_MANQUANT';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 20 then
    raise exception 'QUANTITE_INVALIDE';
  end if;

  select * into v_product from public.products where slug = p_slug and active for update;
  if not found then
    raise exception 'PRODUIT_INDISPONIBLE';
  end if;
  if v_product.flash_ends_at is not null and v_product.flash_ends_at < now() then
    raise exception 'VENTE_TERMINEE';
  end if;

  -- double clic ou double envoi : même numéro, même produit, moins de 10 minutes
  select * into v_existing from public.orders
   where customer_phone = v_phone and product_id = v_product.id
     and status in ('nouvelle', 'a_rappeler')
     and created_at > now() - interval '10 minutes'
   order by created_at desc limit 1;
  if found then
    return json_build_object('ref', v_existing.ref, 'total', v_existing.total, 'duplicate', true);
  end if;

  select count(*) into v_today from public.orders
   where customer_phone = v_phone and created_at > now() - interval '24 hours';
  if v_today >= 5 then
    raise exception 'TROP_DE_COMMANDES';
  end if;

  if v_product.stock - v_product.reserved < p_quantity then
    raise exception 'STOCK_INSUFFISANT' using detail = (v_product.stock - v_product.reserved)::text;
  end if;

  if p_zone_id is not null then
    select * into v_zone from public.zones where id = p_zone_id and active;
    if not found then
      raise exception 'ZONE_INVALIDE';
    end if;
    v_zone_label := v_zone.name;
    v_fee := v_zone.delivery_fee;
  else
    v_zone_label := trim(coalesce(p_zone_other, ''));
    if length(v_zone_label) < 2 then
      raise exception 'ZONE_MANQUANTE';
    end if;
  end if;

  insert into public.orders (
    product_id, product_name, quantity, unit_price, delivery_fee, total,
    customer_name, customer_phone, zone_id, zone_label, landmark, message, source
  ) values (
    v_product.id, v_product.name, p_quantity, v_product.price, v_fee,
    v_product.price * p_quantity + v_fee,
    left(trim(p_name), 80), v_phone, p_zone_id, left(v_zone_label, 80),
    left(trim(coalesce(p_landmark, '')), 200), left(trim(coalesce(p_message, '')), 500),
    left(coalesce(nullif(trim(p_source), ''), 'direct'), 30)
  ) returning * into v_order;

  update public.products set reserved = reserved + p_quantity where id = v_product.id;
  perform public.log_order_event(v_order.id, null, 'nouvelle', 'Commande passée par le client');

  return json_build_object('ref', v_order.ref, 'total', v_order.total, 'duplicate', false);
end $$;

-- ---------------------------------------------------------------- téléconseiller
-- p_action : 'confirmer' | 'pas_de_reponse' | 'annuler'
create or replace function public.agent_action(
  p_order uuid,
  p_action text,
  p_reason text default null,
  p_quantity integer default null,
  p_zone_id uuid default null,
  p_landmark text default null
) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  v_role public.user_role := public.my_role();
  o public.orders;
  v_product public.products;
  v_zone public.zones;
  v_delta integer;
  v_driver uuid;
  v_from public.order_status;
begin
  if v_role is null or v_role not in ('admin', 'agent') then
    raise exception 'ACCES_REFUSE';
  end if;

  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'COMMANDE_INTROUVABLE'; end if;
  v_from := o.status;
  if o.status not in ('nouvelle', 'a_rappeler', 'echec') then
    raise exception 'STATUT_INCOMPATIBLE' using detail = o.status::text;
  end if;

  if p_action = 'confirmer' then
    -- correction éventuelle de la quantité (stock réservé ajusté)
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
    -- correction éventuelle de la zone
    if p_zone_id is not null and p_zone_id is distinct from o.zone_id then
      select * into v_zone from public.zones where id = p_zone_id and active;
      if not found then raise exception 'ZONE_INVALIDE'; end if;
      o.zone_id := v_zone.id; o.zone_label := v_zone.name; o.delivery_fee := v_zone.delivery_fee;
    end if;
    if p_landmark is not null then o.landmark := left(trim(p_landmark), 200); end if;

    -- livreur de la zone le moins chargé
    select p.id into v_driver
      from public.profiles p
     where p.role = 'livreur' and p.active and o.zone_id = any (p.zone_ids)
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
    perform public.log_order_event(o.id, v_from, 'confirmee',
      coalesce(p_reason, 'Confirmée par téléphone'));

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
      perform public.log_order_event(o.id, v_from, 'a_rappeler',
        'Pas de réponse (appel ' || o.call_attempts || '/3)');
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

-- ---------------------------------------------------------------- livreur
-- p_action : 'en_route' | 'livree' | 'echec'
create or replace function public.driver_action(
  p_order uuid,
  p_action text,
  p_payment text default null,
  p_reason text default null
) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  v_role public.user_role := public.my_role();
  o public.orders;
  v_from public.order_status;
begin
  if v_role is null or v_role not in ('admin', 'livreur') then
    raise exception 'ACCES_REFUSE';
  end if;
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'COMMANDE_INTROUVABLE'; end if;
  if v_role = 'livreur' and o.driver_id is distinct from auth.uid() then
    raise exception 'ACCES_REFUSE';
  end if;
  v_from := o.status;

  if p_action = 'en_route' then
    if o.status <> 'confirmee' then raise exception 'STATUT_INCOMPATIBLE'; end if;
    update public.orders set status = 'en_route' where id = o.id returning * into o;
    perform public.log_order_event(o.id, 'confirmee', 'en_route', null);

  elsif p_action = 'livree' then
    if o.status not in ('confirmee', 'en_route') then raise exception 'STATUT_INCOMPATIBLE'; end if;
    if p_payment not in ('especes', 'wave', 'orange_money', 'autre') then raise exception 'PAIEMENT_REQUIS'; end if;
    update public.products set
      stock = greatest(stock - o.quantity, 0),
      reserved = greatest(reserved - o.quantity, 0)
    where id = o.product_id;
    update public.orders set status = 'livree', payment_method = p_payment, delivered_at = now()
    where id = o.id returning * into o;
    perform public.log_order_event(o.id, v_from, 'livree', 'Payé : ' || p_payment);

  elsif p_action = 'echec' then
    if o.status not in ('confirmee', 'en_route') then raise exception 'STATUT_INCOMPATIBLE'; end if;
    if coalesce(trim(p_reason), '') = '' then raise exception 'MOTIF_REQUIS'; end if;
    -- le stock reste réservé : le téléconseiller rappelle puis reconfirme ou annule
    update public.orders set status = 'echec', failure_reason = left(p_reason, 200),
      driver_id = null, next_call_at = now()
    where id = o.id returning * into o;
    perform public.log_order_event(o.id, v_from, 'echec', p_reason);

  else
    raise exception 'ACTION_INCONNUE';
  end if;
  return o;
end $$;

-- ---------------------------------------------------------------- admin
create or replace function public.assign_driver(p_order uuid, p_driver uuid) returns public.orders
language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  if public.my_role() is distinct from 'admin' then raise exception 'ACCES_REFUSE'; end if;
  if p_driver is not null and not exists (
    select 1 from public.profiles where id = p_driver and role = 'livreur' and active) then
    raise exception 'LIVREUR_INVALIDE';
  end if;
  update public.orders set driver_id = p_driver
   where id = p_order and status in ('confirmee', 'en_route')
  returning * into o;
  if not found then raise exception 'STATUT_INCOMPATIBLE'; end if;
  return o;
end $$;

-- Historique d'un numéro, pour repérer clients fiables et faux numéros
create or replace function public.customer_history(p_phone text) returns json
language sql stable security definer set search_path = public as $$
  select case when public.my_role() is null then null else json_build_object(
    'total', count(*),
    'livrees', count(*) filter (where status = 'livree'),
    'annulees', count(*) filter (where status = 'annulee'),
    'echecs', (select count(*) from public.order_events e join public.orders o2 on o2.id = e.order_id
                where o2.customer_phone = public.normalize_sn_phone(p_phone) and e.to_status = 'echec')
  ) end
  from public.orders where customer_phone = public.normalize_sn_phone(p_phone)
$$;

-- ---------------------------------------------------------------- équipe
-- Le tout premier compte créé devient administrateur.
create or replace function public.claim_first_admin(p_full_name text) returns public.profiles
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  if auth.uid() is null then raise exception 'NON_CONNECTE'; end if;
  if exists (select 1 from public.profiles) then raise exception 'ADMIN_EXISTE_DEJA'; end if;
  insert into public.profiles (id, full_name, role) values (auth.uid(), left(trim(p_full_name), 80), 'admin')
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
  select * into i from public.invitations where token = p_token for update;
  if not found or i.used_at is not null or i.expires_at < now() then
    raise exception 'INVITATION_INVALIDE';
  end if;
  insert into public.profiles (id, full_name, phone, role, zone_ids)
  values (auth.uid(), left(trim(coalesce(nullif(p_full_name, ''), i.full_name)), 80),
          public.normalize_sn_phone(p_phone), i.role, i.zone_ids)
  on conflict (id) do update set role = excluded.role, zone_ids = excluded.zone_ids,
    full_name = excluded.full_name, phone = excluded.phone, active = true
  returning * into p;
  update public.invitations set used_by = auth.uid(), used_at = now() where token = p_token;
  return p;
end $$;

create or replace function public.invitation_info(p_token text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('role', role, 'full_name', full_name,
    'valid', used_at is null and expires_at > now())
  from public.invitations where token = p_token
$$;

create or replace function public.has_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where role = 'admin')
$$;

-- ---------------------------------------------------------------- sécurité (RLS)
alter table public.zones enable row level security;
alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_events enable row level security;
alter table public.invitations enable row level security;

-- zones : lecture publique, écriture admin
create policy zones_read on public.zones for select using (true);
create policy zones_admin on public.zones for all
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

-- produits : le public voit les produits actifs, l'équipe voit tout, l'admin modifie
create policy products_public_read on public.products for select using (active or public.my_role() is not null);
create policy products_admin on public.products for all
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

-- profils : chacun voit le sien, l'équipe voit les noms, l'admin modifie
create policy profiles_read on public.profiles for select
  using (id = auth.uid() or public.my_role() is not null);
create policy profiles_admin on public.profiles for update
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

-- commandes : admin et téléconseillers voient tout, un livreur voit ses colis
create policy orders_staff_read on public.orders for select
  using (public.my_role() in ('admin', 'agent')
         or (public.my_role() = 'livreur' and driver_id = auth.uid()));

create policy order_events_read on public.order_events for select
  using (exists (select 1 from public.orders o where o.id = order_id));

create policy invitations_admin on public.invitations for all
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

-- droits d'exécution des fonctions
revoke execute on all functions in schema public from public;
grant execute on function public.place_order(text, integer, text, text, uuid, text, text, text, text) to anon, authenticated;
grant execute on function public.invitation_info(text) to anon, authenticated;
grant execute on function public.has_admin() to anon, authenticated;
grant execute on function public.my_role() to anon, authenticated;
grant execute on function public.normalize_sn_phone(text) to anon, authenticated;
grant execute on function public.agent_action(uuid, text, text, integer, uuid, text) to authenticated;
grant execute on function public.driver_action(uuid, text, text, text) to authenticated;
grant execute on function public.assign_driver(uuid, uuid) to authenticated;
grant execute on function public.customer_history(text) to authenticated;
grant execute on function public.claim_first_admin(text) to authenticated;
grant execute on function public.accept_invitation(text, text, text) to authenticated;

-- ---------------------------------------------------------------- temps réel
alter publication supabase_realtime add table public.orders;
alter publication supabase_realtime add table public.products;

-- ---------------------------------------------------------------- photos produits
insert into storage.buckets (id, name, public) values ('produits', 'produits', true)
on conflict (id) do nothing;
create policy produits_lecture on storage.objects for select using (bucket_id = 'produits');
create policy produits_ajout on storage.objects for insert to authenticated
  with check (bucket_id = 'produits' and public.my_role() = 'admin');
create policy produits_modif on storage.objects for update to authenticated
  using (bucket_id = 'produits' and public.my_role() = 'admin');
create policy produits_suppr on storage.objects for delete to authenticated
  using (bucket_id = 'produits' and public.my_role() = 'admin');

-- ---------------------------------------------------------------- zones de départ (modifiables dans l'admin)
insert into public.zones (name, delivery_fee, sort_order) values
  ('Dakar Plateau', 1500, 1), ('Médina', 1500, 2), ('Fann / Point E / Mermoz', 1500, 3),
  ('Sacré-Cœur / Liberté', 1500, 4), ('Ouakam / Ngor / Almadies', 2000, 5),
  ('Grand Yoff / HLM', 1500, 6), ('Parcelles Assainies', 2000, 7), ('Pikine', 2000, 8),
  ('Guédiawaye', 2000, 9), ('Keur Massar', 2500, 10), ('Rufisque', 3000, 11);
