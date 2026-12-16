-- Yéex Ñàkk — suivi GPS des livreurs pendant leur tournée.
-- Le livreur appuie sur « Je démarre ma tournée » : son téléphone envoie sa position
-- (environ toutes les 30 secondes) tant que la tournée dure, jamais en dehors.
-- La boutique (droit « commandes ») voit les livreurs sur une carte en direct.
-- La position est aussi notée au moment où un colis est livré ou en échec (preuve).
-- Historique effacé après 7 jours. Une tournée sans signal depuis 3 heures se ferme seule.

create table if not exists public.driver_shifts (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.profiles (id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by text check (ended_by in ('livreur', 'auto', 'boutique'))
);
create unique index if not exists driver_shifts_open_idx on public.driver_shifts (driver_id) where ended_at is null;
create index if not exists driver_shifts_started_idx on public.driver_shifts (started_at desc);

/** Dernière position connue de chaque livreur (une ligne par livreur, mise à jour en direct) */
create table if not exists public.driver_live (
  driver_id uuid primary key references public.profiles (id) on delete cascade,
  shift_id uuid references public.driver_shifts (id) on delete set null,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  accuracy real,
  speed real,
  heading real,
  updated_at timestamptz not null default now()
);

/** Trajet : les positions de la tournée (gardées 7 jours) */
create table if not exists public.driver_positions (
  id bigint generated always as identity primary key,
  driver_id uuid not null references public.profiles (id) on delete cascade,
  shift_id uuid not null references public.driver_shifts (id) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  accuracy real,
  recorded_at timestamptz not null default now()
);
create index if not exists driver_positions_shift_idx on public.driver_positions (shift_id, recorded_at);
create index if not exists driver_positions_time_idx on public.driver_positions (recorded_at);

/** Position au moment d'une livraison ou d'un échec */
create table if not exists public.delivery_points (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  driver_id uuid not null references public.profiles (id) on delete cascade,
  action text not null check (action in ('en_route', 'livree', 'echec')),
  lat double precision not null,
  lng double precision not null,
  accuracy real,
  recorded_at timestamptz not null default now()
);
create index if not exists delivery_points_order_idx on public.delivery_points (order_id);

-- ---------------------------------------------------------------- droits : lecture seule pour la boutique
alter table public.driver_shifts enable row level security;
alter table public.driver_live enable row level security;
alter table public.driver_positions enable row level security;
alter table public.delivery_points enable row level security;
revoke all on public.driver_shifts, public.driver_live, public.driver_positions, public.delivery_points from anon, authenticated;
grant select on public.driver_shifts, public.driver_live, public.driver_positions, public.delivery_points to authenticated;

drop policy if exists shifts_lecture on public.driver_shifts;
create policy shifts_lecture on public.driver_shifts for select to authenticated
  using (driver_id = auth.uid() or public.has_perm('commandes'));
drop policy if exists live_lecture on public.driver_live;
create policy live_lecture on public.driver_live for select to authenticated
  using (driver_id = auth.uid() or public.has_perm('commandes'));
drop policy if exists positions_lecture on public.driver_positions;
create policy positions_lecture on public.driver_positions for select to authenticated
  using (driver_id = auth.uid() or public.has_perm('commandes'));
drop policy if exists points_lecture on public.delivery_points;
create policy points_lecture on public.delivery_points for select to authenticated
  using (driver_id = auth.uid() or public.has_perm('commandes'));

-- ---------------------------------------------------------------- actions du livreur (seul moyen d'écrire)
/** Démarrer la tournée (reprend la tournée ouverte s'il y en a une) */
create or replace function public.shift_start() returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not public.has_perm('livraison') then raise exception 'ACCES_REFUSE'; end if;
  select id into v from public.driver_shifts where driver_id = auth.uid() and ended_at is null;
  if v is null then
    insert into public.driver_shifts (driver_id) values (auth.uid()) returning id into v;
  end if;
  return v;
end $$;

/** Terminer la tournée : la position n'est plus visible par la boutique */
create or replace function public.shift_end() returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.driver_shifts set ended_at = now(), ended_by = 'livreur' where driver_id = auth.uid() and ended_at is null;
  delete from public.driver_live where driver_id = auth.uid();
end $$;

/** Position envoyée par le téléphone pendant la tournée */
create or replace function public.driver_ping(p_lat double precision, p_lng double precision, p_accuracy real default null,
  p_speed real default null, p_heading real default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_shift uuid; v_last timestamptz;
begin
  if not public.has_perm('livraison') then raise exception 'ACCES_REFUSE'; end if;
  if p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'POSITION_INVALIDE'; end if;
  select id into v_shift from public.driver_shifts where driver_id = auth.uid() and ended_at is null;
  if v_shift is null then return false; end if;  -- pas de tournée en cours : rien n'est gardé
  insert into public.driver_live (driver_id, shift_id, lat, lng, accuracy, speed, heading, updated_at)
  values (auth.uid(), v_shift, p_lat, p_lng, p_accuracy, p_speed, p_heading, now())
  on conflict (driver_id) do update set shift_id = excluded.shift_id, lat = excluded.lat, lng = excluded.lng,
    accuracy = excluded.accuracy, speed = excluded.speed, heading = excluded.heading, updated_at = now();
  -- trajet : au plus un point toutes les 20 secondes
  select max(recorded_at) into v_last from public.driver_positions where shift_id = v_shift;
  if v_last is null or v_last < now() - interval '20 seconds' then
    insert into public.driver_positions (driver_id, shift_id, lat, lng, accuracy) values (auth.uid(), v_shift, p_lat, p_lng, p_accuracy);
  end if;
  return true;
end $$;

/** Position au moment où le livreur part, livre ou signale un échec (seulement ses propres colis) */
create or replace function public.delivery_point(p_order uuid, p_action text, p_lat double precision, p_lng double precision, p_accuracy real default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('livraison') then raise exception 'ACCES_REFUSE'; end if;
  if not exists (select 1 from public.orders where id = p_order and driver_id = auth.uid()) then raise exception 'ACCES_REFUSE'; end if;
  insert into public.delivery_points (order_id, driver_id, action, lat, lng, accuracy)
  values (p_order, auth.uid(), p_action, p_lat, p_lng, p_accuracy);
end $$;

revoke execute on function public.shift_start(), public.shift_end(), public.driver_ping(double precision, double precision, real, real, real),
  public.delivery_point(uuid, text, double precision, double precision, real) from public, anon;
grant execute on function public.shift_start(), public.shift_end(), public.driver_ping(double precision, double precision, real, real, real),
  public.delivery_point(uuid, text, double precision, double precision, real) to authenticated;

-- ---------------------------------------------------------------- ménage
create or replace function public.driver_tracking_tick() returns void
language plpgsql security definer set search_path = public as $$
begin
  -- tournée oubliée : plus aucun signal depuis 3 heures
  update public.driver_shifts s set ended_at = now(), ended_by = 'auto'
   where s.ended_at is null
     and coalesce((select updated_at from public.driver_live l where l.driver_id = s.driver_id), s.started_at) < now() - interval '3 hours';
  delete from public.driver_live l where not exists (select 1 from public.driver_shifts s where s.driver_id = l.driver_id and s.ended_at is null);
  delete from public.driver_positions where recorded_at < now() - interval '7 days';
  delete from public.delivery_points where recorded_at < now() - interval '30 days';
  delete from public.driver_shifts where ended_at < now() - interval '7 days';
end $$;
revoke execute on function public.driver_tracking_tick() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'yeex-suivi-livreurs';
select cron.schedule('yeex-suivi-livreurs', '*/15 * * * *', 'select public.driver_tracking_tick()');

-- ---------------------------------------------------------------- carte en direct
do $$ begin
  alter publication supabase_realtime add table public.driver_live;
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- secteurs sur la carte
-- Centre et rayon de chaque quartier, pour dessiner le cercle du secteur et calculer le trajet.
-- Positions de départ approximatives, à ajuster dans « Zones de livraison » (clic sur la carte).
alter table public.zones add column if not exists center_lat double precision check (center_lat between -90 and 90);
alter table public.zones add column if not exists center_lng double precision check (center_lng between -180 and 180);
alter table public.zones add column if not exists radius_m integer not null default 2000 check (radius_m between 200 and 20000);

update public.zones z set center_lat = v.lat, center_lng = v.lng, radius_m = v.r
  from (values
    ('Dakar Plateau', 14.6680, -17.4380, 1500),
    ('Médina', 14.6830, -17.4510, 1200),
    ('Fann / Point E / Mermoz', 14.6950, -17.4700, 1800),
    ('Sacré-Cœur / Liberté', 14.7150, -17.4600, 1800),
    ('Ouakam / Ngor / Almadies', 14.7300, -17.4950, 3000),
    ('Grand Yoff / HLM', 14.7300, -17.4450, 2000),
    ('Parcelles Assainies', 14.7650, -17.4400, 2000),
    ('Pikine', 14.7550, -17.3900, 2500),
    ('Guédiawaye', 14.7800, -17.4000, 2500),
    ('Keur Massar', 14.7850, -17.3150, 2500),
    ('Rufisque', 14.7150, -17.2700, 3000)
  ) as v(name, lat, lng, r)
 where z.name = v.name and z.center_lat is null;

-- ---------------------------------------------------------------- localisation obligatoire pour livrer
-- Un livreur ne peut partir, livrer ou signaler un échec que si sa tournée est ouverte
-- et que sa position a été reçue il y a moins de 10 minutes. La boutique (droit « commandes ») n'est pas concernée.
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
  if not v_manager and not exists (
    select 1 from public.driver_shifts s join public.driver_live l on l.driver_id = s.driver_id
     where s.driver_id = auth.uid() and s.ended_at is null and l.updated_at > now() - interval '10 minutes'
  ) then raise exception 'LOCALISATION_REQUISE'; end if;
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

-- le livreur ne peut pas fermer sa tournée tant qu'il a des colis à livrer
create or replace function public.shift_end() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.orders where driver_id = auth.uid() and status in ('confirmee', 'en_route')) then
    raise exception 'COLIS_EN_COURS';
  end if;
  update public.driver_shifts set ended_at = now(), ended_by = 'livreur' where driver_id = auth.uid() and ended_at is null;
  delete from public.driver_live where driver_id = auth.uid();
end $$;
