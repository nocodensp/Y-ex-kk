-- Yéex Ñàkk — v1.8 : installations de l'application et notifications clients.
--
-- 1. devices : chaque navigateur ou application installée (anonyme : un identifiant aléatoire
--    gardé sur l'appareil). On sait s'il a installé l'application, sur quel type d'appareil,
--    s'il accepte les notifications, et quand il a ouvert la boutique pour la dernière fois.
-- 2. device_watches : les produits qu'un appareil a réservés (prévenu à l'arrivée).
-- 3. settings.customer_notif : réglages des notifications clients (tout est modifiable).
-- 4. customer_notifications : file d'attente + historique des notifications envoyées.
--    Les produits ajoutent eux-mêmes leurs notifications (nouveau produit, arrivage, promo) ;
--    une tâche planifiée toutes les 10 minutes gère les fins de vente flash et les heures calmes.
-- 5. Nouveau droit de tableau de bord : tb_installations.

-- ---------------------------------------------------------------- droits
create or replace function public.all_permissions() returns text[]
language sql immutable as $$
  select array['tableau_de_bord',
               'tb_activite', 'tb_argent', 'tb_ventes', 'tb_audience', 'tb_paiements', 'tb_sources', 'tb_stock',
               'tb_installations',
               'tb_mes_livraisons', 'tb_mon_argent', 'tb_mes_gains',
               'tb_file_appels', 'tb_mes_appels', 'tb_mes_ventes',
               'commandes', 'appels', 'livraison', 'produits', 'zones', 'equipe']
$$;

create or replace function public.role_default_permissions(p_role public.user_role) returns text[]
language sql immutable as $$
  select case p_role
    when 'admin' then array['tableau_de_bord', 'tb_activite', 'tb_argent', 'tb_ventes', 'tb_audience',
                            'tb_paiements', 'tb_sources', 'tb_stock', 'tb_installations', 'commandes', 'appels', 'produits', 'zones']
    when 'agent' then array['appels', 'tableau_de_bord', 'tb_file_appels', 'tb_mes_appels', 'tb_mes_ventes']
    when 'livreur' then array['livraison', 'tableau_de_bord', 'tb_mes_livraisons', 'tb_mon_argent', 'tb_mes_gains']
  end
$$;

-- le propriétaire garde tous les droits ; les administrateurs qui voient l'audience voient aussi les installations
update public.profiles set permissions = public.all_permissions() where is_owner;
update public.profiles set permissions = permissions || array['tb_installations']
 where not is_owner and 'tb_audience' = any (permissions) and not ('tb_installations' = any (permissions));

-- ---------------------------------------------------------------- appareils
create table if not exists public.devices (
  id uuid primary key,
  platform text not null default 'autre' check (platform in ('android', 'ios', 'ordinateur', 'autre')),
  installed boolean not null default false,
  installed_at timestamptz,
  push_status text not null default 'off' check (push_status in ('on', 'off', 'denied', 'unsupported')),
  push_endpoint text unique,
  push_p256dh text,
  push_auth text,
  push_at timestamptz,
  user_agent text,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  day date,
  day_count integer not null default 0
);
create index if not exists devices_push_idx on public.devices (push_status) where push_endpoint is not null;
alter table public.devices enable row level security;
revoke all on public.devices from anon, authenticated;

create table if not exists public.device_watches (
  device_id uuid not null references public.devices (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (device_id, product_id)
);
alter table public.device_watches enable row level security;
revoke all on public.device_watches from anon, authenticated;

/** Appelée par l'application à l'ouverture : enregistre ou met à jour cet appareil */
create or replace function public.register_device(p_id uuid, p_platform text, p_installed boolean, p_push text, p_ua text default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_id is null then return; end if;
  insert into public.devices (id, platform, installed, installed_at, push_status, user_agent)
  values (p_id,
          case when p_platform in ('android', 'ios', 'ordinateur') then p_platform else 'autre' end,
          coalesce(p_installed, false),
          case when p_installed then now() end,
          case when p_push in ('on', 'off', 'denied', 'unsupported') then p_push else 'off' end,
          left(p_ua, 200))
  on conflict (id) do update set
    platform = excluded.platform,
    installed = devices.installed or excluded.installed,
    installed_at = coalesce(devices.installed_at, excluded.installed_at),
    -- « on » n'est confirmé que par save_device_push (abonnement réel)
    push_status = case when excluded.push_status = 'on' and devices.push_endpoint is null then 'off' else excluded.push_status end,
    user_agent = excluded.user_agent,
    last_seen = now();
end $$;

/** Enregistre l'abonnement aux notifications de cet appareil */
create or replace function public.save_device_push(p_id uuid, p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_id is null or coalesce(p_endpoint, '') !~ '^https://' or length(p_endpoint) > 1000 then raise exception 'ABONNEMENT_INVALIDE'; end if;
  update public.devices set push_endpoint = null, push_status = 'off' where push_endpoint = p_endpoint and id <> p_id;
  insert into public.devices (id, push_status, push_endpoint, push_p256dh, push_auth, push_at)
  values (p_id, 'on', p_endpoint, left(p_p256dh, 200), left(p_auth, 100), now())
  on conflict (id) do update set push_status = 'on', push_endpoint = excluded.push_endpoint,
    push_p256dh = excluded.push_p256dh, push_auth = excluded.push_auth, push_at = now(), last_seen = now();
end $$;

/** Cet appareil veut être prévenu quand ce produit arrive (fait automatiquement à la réservation) */
create or replace function public.watch_product(p_device uuid, p_product uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_device is null or p_product is null then return; end if;
  if not exists (select 1 from public.devices where id = p_device) then
    insert into public.devices (id) values (p_device) on conflict do nothing;
  end if;
  insert into public.device_watches (device_id, product_id)
  select p_device, p_product where exists (select 1 from public.products where id = p_product)
  on conflict do nothing;
end $$;

revoke execute on function public.register_device(uuid, text, boolean, text, text) from public;
revoke execute on function public.save_device_push(uuid, text, text, text) from public;
revoke execute on function public.watch_product(uuid, uuid) from public;
grant execute on function public.register_device(uuid, text, boolean, text, text) to anon, authenticated;
grant execute on function public.save_device_push(uuid, text, text, text) to anon, authenticated;
grant execute on function public.watch_product(uuid, uuid) to anon, authenticated;

/** Chiffres du bloc « Installations » du tableau de bord */
create or replace function public.device_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.has_perm('tb_installations') then raise exception 'ACCES_REFUSE'; end if;
  select jsonb_build_object(
    'installed_total', count(*) filter (where installed),
    'android', count(*) filter (where installed and platform = 'android'),
    'ios', count(*) filter (where installed and platform = 'ios'),
    'ordinateur', count(*) filter (where installed and platform = 'ordinateur'),
    'autre', count(*) filter (where installed and platform = 'autre'),
    'installed_today', count(*) filter (where installed_at >= date_trunc('day', now())),
    'installed_7d', count(*) filter (where installed_at >= now() - interval '7 days'),
    'installed_30d', count(*) filter (where installed_at >= now() - interval '30 days'),
    'active_30d', count(*) filter (where installed and last_seen >= now() - interval '30 days'),
    'push_on', count(*) filter (where push_status = 'on' and push_endpoint is not null),
    'push_denied', count(*) filter (where push_status = 'denied'),
    'devices_total', count(*),
    'by_day', coalesce((
      select jsonb_agg(jsonb_build_object('day', d::date, 'n', (select count(*) from public.devices x where x.installed_at::date = d::date)) order by d)
        from generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') d), '[]'::jsonb)
  ) into r from public.devices;
  return r;
end $$;
revoke execute on function public.device_stats() from public, anon;
grant execute on function public.device_stats() to authenticated;

-- ---------------------------------------------------------------- réglages
alter table public.settings add column if not exists customer_notif jsonb not null default jsonb_build_object(
  'nouveau', jsonb_build_object('on', true, 'title', 'Nouveau chez Yéex Ñàkk', 'body', '{produit} vient d''arriver à {prix}. Les premiers servis !'),
  'arrivee', jsonb_build_object('on', true, 'title', 'Ta réservation est arrivée', 'body', '{produit} est disponible. On t''appelle très vite pour la livraison.'),
  'promo', jsonb_build_object('on', true, 'min_pct', 50, 'title', '−{reduction} % sur {produit}', 'body', 'Maintenant {prix} au lieu de {ancien_prix}. Qui tarde, perd !'),
  'fin_flash', jsonb_build_object('on', false, 'hours', 2, 'title', 'Plus que {heures} h !', 'body', 'La vente flash sur {produit} se termine bientôt. Profites-en avant la fin.'),
  'quiet', jsonb_build_object('on', true, 'start', 22, 'end', 8),
  'max_per_day', 3
);

-- ---------------------------------------------------------------- file et historique
create table if not exists public.customer_notifications (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('nouveau', 'arrivee', 'promo', 'fin_flash', 'manuel', 'test')),
  dedupe_key text unique,
  product_id uuid,
  target_device uuid,
  title text not null check (length(title) between 1 and 80),
  body text not null check (length(body) between 1 and 200),
  url text not null default '/',
  status text not null default 'en_attente' check (status in ('en_attente', 'envoi', 'envoye', 'annule', 'echec')),
  scheduled_for timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  sent_at timestamptz,
  targeted integer not null default 0,
  delivered integer not null default 0
);
create index if not exists customer_notifications_due_idx on public.customer_notifications (scheduled_for) where status = 'en_attente';
alter table public.customer_notifications enable row level security;
revoke all on public.customer_notifications from anon;
grant select, update, delete on public.customer_notifications to authenticated;
drop policy if exists cn_lecture on public.customer_notifications;
create policy cn_lecture on public.customer_notifications for select using (public.has_perm('equipe'));
drop policy if exists cn_modif on public.customer_notifications;
create policy cn_modif on public.customer_notifications for update
  using (public.has_perm('equipe') and status = 'en_attente') with check (public.has_perm('equipe') and status in ('en_attente', 'annule'));
drop policy if exists cn_suppr on public.customer_notifications;
create policy cn_suppr on public.customer_notifications for delete using (public.has_perm('equipe') and status <> 'envoi');

/** Prochaine heure d'envoi permise (Dakar = UTC) en tenant compte des heures calmes */
create or replace function public.notif_send_time(p_at timestamptz default now()) returns timestamptz
language plpgsql stable set search_path = public as $$
declare q jsonb; s int; e int; h int; d timestamptz;
begin
  select customer_notif->'quiet' into q from public.settings where id = 1;
  if q is null or not coalesce((q->>'on')::boolean, false) then return p_at; end if;
  s := coalesce((q->>'start')::int, 22); e := coalesce((q->>'end')::int, 8);
  if s = e then return p_at; end if;
  h := extract(hour from p_at at time zone 'UTC');
  d := date_trunc('day', p_at at time zone 'UTC') at time zone 'UTC';
  if s > e then            -- ex. 22 h → 8 h (passe minuit)
    if h >= s then return d + interval '1 day' + make_interval(hours => e); end if;
    if h < e then return d + make_interval(hours => e); end if;
  else                     -- ex. 13 h → 15 h
    if h >= s and h < e then return d + make_interval(hours => e); end if;
  end if;
  return p_at;
end $$;

create or replace function public.notif_fill(p_tpl text, p public.products, p_hours int default null) returns text
language sql stable as $$
  select replace(replace(replace(replace(replace(coalesce(p_tpl, ''),
    '{produit}', p.name),
    '{prix}', replace(to_char(p.price, 'FM999,999,999'), ',', ' ') || ' F CFA'),
    '{ancien_prix}', coalesce(replace(to_char(p.old_price, 'FM999,999,999'), ',', ' ') || ' F CFA', '')),
    '{reduction}', case when coalesce(p.old_price, 0) > p.price then round(100.0 * (p.old_price - p.price) / p.old_price)::text else '0' end),
    '{heures}', coalesce(p_hours::text, ''))
$$;

/** Ajoute une notification produit dans la file (une seule fois par clé) puis réveille l'envoi */
create or replace function public.enqueue_product_notif(p_kind text, p public.products, p_key text, p_hours int default null)
returns void
language plpgsql security definer set search_path = public, extensions as $$
declare cfg jsonb; v_at timestamptz; v_title text; v_body text;
begin
  select customer_notif->p_kind into cfg from public.settings where id = 1;
  if cfg is null or not coalesce((cfg->>'on')::boolean, false) then return; end if;
  v_title := left(nullif(trim(public.notif_fill(cfg->>'title', p, p_hours)), ''), 80);
  v_body := left(nullif(trim(public.notif_fill(cfg->>'body', p, p_hours)), ''), 200);
  if v_title is null or v_body is null then return; end if;
  v_at := public.notif_send_time(now());
  insert into public.customer_notifications (kind, dedupe_key, product_id, title, body, url, scheduled_for)
  values (p_kind, p_key, p.id, v_title, v_body, '/p/' || p.slug, v_at)
  on conflict (dedupe_key) do nothing;
  if found and v_at <= now() then perform public.post_notify(jsonb_build_object('event', 'customer_queue')); end if;
end $$;
revoke execute on function public.enqueue_product_notif(text, public.products, text, int) from public, anon, authenticated;

-- produits déjà en ligne : considérés comme déjà annoncés
alter table public.products add column if not exists announced_at timestamptz;
update public.products set announced_at = coalesce(announced_at, now()) where active;

create or replace function public.products_customer_notif() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_min int;
  v_live boolean;
  v_pct int;
  v_old_pct int := 0;
begin
  v_live := new.active and new.archived_at is null and new.availability = 'disponible'
            and new.stock - new.reserved > 0 and coalesce(array_length(new.photos, 1), 0) > 0
            and (new.flash_ends_at is null or new.flash_ends_at > now());
  select coalesce((customer_notif->'promo'->>'min_pct')::int, 50) into v_min from public.settings where id = 1;
  v_pct := case when coalesce(new.old_price, 0) > new.price then round(100.0 * (new.old_price - new.price) / new.old_price) else 0 end;
  if tg_op = 'UPDATE' and old.active and coalesce(old.old_price, 0) > old.price then
    v_old_pct := round(100.0 * (old.old_price - old.price) / old.old_price);
  end if;

  -- produit réservé qui arrive : seuls ceux qui l'ont réservé sont prévenus
  if tg_op = 'UPDATE' and old.availability = 'bientot' and new.availability = 'disponible' and new.active then
    perform public.enqueue_product_notif('arrivee', new, 'arrivee:' || new.id || ':' || current_date);
  end if;

  if not v_live then return new; end if;

  -- grosse promo (au moins le seuil choisi)
  if v_pct >= v_min and (tg_op = 'INSERT' or not old.active or v_old_pct < v_min or new.announced_at is null) then
    perform public.enqueue_product_notif('promo', new, 'promo:' || new.id || ':' || current_date);
    new.announced_at := coalesce(new.announced_at, now());
  end if;

  -- nouveau produit : une seule fois dans sa vie
  if new.announced_at is null then
    new.announced_at := now();
    perform public.enqueue_product_notif('nouveau', new, 'nouveau:' || new.id);
  end if;
  return new;
end $$;

drop trigger if exists products_customer_notif on public.products;
create trigger products_customer_notif before insert or update on public.products
  for each row execute function public.products_customer_notif();

/** Toutes les 10 minutes : fins de vente flash + envoi de ce qui attendait (heures calmes) */
create or replace function public.customer_notif_tick() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare cfg jsonb; v_hours int; p public.products;
begin
  select customer_notif->'fin_flash' into cfg from public.settings where id = 1;
  if cfg is not null and coalesce((cfg->>'on')::boolean, false) then
    v_hours := greatest(1, least(48, coalesce((cfg->>'hours')::int, 2)));
    for p in select * from public.products
              where active and archived_at is null and availability = 'disponible' and stock - reserved > 0
                and flash_ends_at > now() and flash_ends_at <= now() + make_interval(hours => v_hours)
    loop
      -- trop tard si l'heure calme dure jusqu'après la fin de la vente
      if public.notif_send_time(now()) < p.flash_ends_at then
        perform public.enqueue_product_notif('fin_flash', p, 'fin_flash:' || p.id || ':' || extract(epoch from p.flash_ends_at)::bigint, v_hours);
      end if;
    end loop;
  end if;
  -- notifications de fin de vente devenues inutiles
  update public.customer_notifications c set status = 'annule'
   where c.status = 'en_attente' and c.kind = 'fin_flash'
     and exists (select 1 from public.products p where p.id = c.product_id and (p.flash_ends_at is null or p.flash_ends_at <= now()));
  if exists (select 1 from public.customer_notifications where status = 'en_attente' and scheduled_for <= now()) then
    perform public.post_notify(jsonb_build_object('event', 'customer_queue'));
  end if;
end $$;
revoke execute on function public.customer_notif_tick() from public, anon, authenticated;

/** Notification écrite à la main depuis les réglages, ou test sur son propre appareil */
create or replace function public.send_customer_notification(p_title text, p_body text, p_url text default '/',
  p_device uuid default null, p_respect_quiet boolean default true)
returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid; v_at timestamptz;
begin
  if not public.has_perm('equipe') then raise exception 'ACCES_REFUSE'; end if;
  if length(trim(coalesce(p_title, ''))) = 0 or length(trim(coalesce(p_body, ''))) = 0 then raise exception 'TEXTE_MANQUANT'; end if;
  if p_device is not null and not exists (select 1 from public.devices where id = p_device and push_endpoint is not null) then
    raise exception 'APPAREIL_SANS_NOTIFICATIONS';
  end if;
  v_at := case when p_device is null and p_respect_quiet then public.notif_send_time(now()) else now() end;
  insert into public.customer_notifications (kind, target_device, title, body, url, scheduled_for, created_by)
  values (case when p_device is null then 'manuel' else 'test' end, p_device,
          left(trim(p_title), 80), left(trim(p_body), 200),
          case when coalesce(p_url, '') ~ '^/' then left(p_url, 200) else '/' end, v_at, auth.uid())
  returning id into v_id;
  if v_at <= now() then perform public.post_notify(jsonb_build_object('event', 'customer_queue')); end if;
  return v_id;
end $$;
revoke execute on function public.send_customer_notification(text, text, text, uuid, boolean) from public, anon;
grant execute on function public.send_customer_notification(text, text, text, uuid, boolean) to authenticated;

/** Après un envoi : compte les notifications reçues aujourd'hui par chaque appareil */
create or replace function public.devices_bump(p_ids uuid[]) returns void
language sql security definer set search_path = public as $$
  update public.devices set day_count = case when day = current_date then day_count + 1 else 1 end, day = current_date
   where id = any (p_ids)
$$;
revoke execute on function public.devices_bump(uuid[]) from public, anon, authenticated;

-- ---------------------------------------------------------------- tâche planifiée
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'yeex-notif-clients';
select cron.schedule('yeex-notif-clients', '*/10 * * * *', 'select public.customer_notif_tick()');
