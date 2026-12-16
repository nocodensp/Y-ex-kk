-- Yéex Ñàkk — Crédits clients (produits donnés à crédit, payés plus tard).
-- Le commerçant note qui a pris quoi, combien, quand, et la date promise de paiement.
-- Chaque matin, la boutique est prévenue des crédits à encaisser (aujourd'hui, bientôt, en retard).
-- Le rappel au client part par WhatsApp : en un geste depuis l'application, ou automatiquement
-- quand l'API WhatsApp sera branchée (réglage « rappel automatique » par crédit).
-- Un crédit entièrement payé passe dans « Payés » et sort de la liste des crédits en cours.

-- ---------------------------------------------------------------- nouveau droit « credits »
create or replace function public.all_permissions() returns text[]
language sql immutable as $$
  select array['tableau_de_bord',
               'tb_activite', 'tb_argent', 'tb_ventes', 'tb_audience', 'tb_paiements', 'tb_sources', 'tb_stock',
               'tb_installations',
               'tb_mes_livraisons', 'tb_mon_argent', 'tb_mes_gains',
               'tb_file_appels', 'tb_mes_appels', 'tb_mes_ventes',
               'commandes', 'appels', 'livraison', 'produits', 'seo', 'zones', 'equipe',
               'tendances', 'fournisseurs', 'analyses', 'abonnement',
               'boutique', 'notifs_clients', 'credits']
$$;

create or replace function public.role_default_permissions(p_role public.user_role) returns text[]
language sql immutable as $$
  select case p_role
    when 'admin' then array['tableau_de_bord', 'tb_activite', 'tb_argent', 'tb_ventes', 'tb_audience',
                            'tb_paiements', 'tb_sources', 'tb_stock', 'tb_installations', 'commandes', 'appels', 'produits', 'seo', 'zones',
                            'tendances', 'fournisseurs', 'analyses', 'credits']
    when 'agent' then array['appels', 'tableau_de_bord', 'tb_file_appels', 'tb_mes_appels', 'tb_mes_ventes']
    when 'livreur' then array['livraison', 'tableau_de_bord', 'tb_mes_livraisons', 'tb_mon_argent', 'tb_mes_gains']
  end
$$;

update public.profiles set permissions = public.all_permissions() where is_owner;

-- ---------------------------------------------------------------- crédits
create table if not exists public.credits (
  id uuid primary key default gen_random_uuid(),
  client_name text not null check (length(trim(client_name)) between 1 and 120),
  phone text not null check (phone ~ '^7[05678][0-9]{7}$'),
  items text not null check (length(trim(items)) between 1 and 500),
  quantity integer not null default 1 check (quantity between 1 and 100000),
  amount bigint not null check (amount > 0),
  paid_amount bigint not null default 0 check (paid_amount >= 0),
  taken_on date not null default (now() at time zone 'Africa/Dakar')::date,
  due_on date not null,
  status text not null default 'en_cours' check (status in ('en_cours', 'paye')),
  auto_remind boolean not null default false,
  note text not null default '' check (length(note) <= 500),
  reminders_count integer not null default 0,
  last_reminded_at timestamptz,
  paid_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists credits_status_due_idx on public.credits (status, due_on);
create index if not exists credits_phone_idx on public.credits (phone);

create table if not exists public.credit_payments (
  id uuid primary key default gen_random_uuid(),
  credit_id uuid not null references public.credits (id) on delete cascade,
  amount bigint not null check (amount > 0),
  method text not null default 'especes' check (method in ('especes', 'wave', 'orange_money', 'autre')),
  paid_on date not null default (now() at time zone 'Africa/Dakar')::date,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists credit_payments_credit_idx on public.credit_payments (credit_id);

/** Réglages des rappels (une seule ligne) */
create table if not exists public.credit_settings (
  id int primary key default 1 check (id = 1),
  remind_days_before int not null default 1 check (remind_days_before between 0 and 30),
  repeat_every_days int not null default 2 check (repeat_every_days between 1 and 30),
  auto_default boolean not null default false,
  message text not null default
    'Bonjour {nom}, petit rappel de {boutique} : il reste {reste} à payer pour {produits} (pris le {date_prise}), prévu pour le {date_paiement}. Tu peux payer par Wave ou Orange Money. Merci !'
    check (length(message) between 10 and 800),
  updated_at timestamptz not null default now()
);
insert into public.credit_settings (id) values (1) on conflict do nothing;

-- ---------------------------------------------------------------- calculs automatiques
/** Total payé et statut recalculés à chaque paiement ajouté, modifié ou supprimé */
create or replace function public.credit_recompute(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_paid bigint;
begin
  select coalesce(sum(amount), 0) into v_paid from public.credit_payments where credit_id = p_id;
  perform set_config('yeex.credit_sync', '1', true);
  update public.credits set paid_amount = v_paid where id = p_id;
  perform set_config('yeex.credit_sync', '', true);
end $$;
revoke execute on function public.credit_recompute(uuid) from public, anon, authenticated;

create or replace function public.credit_payments_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.credit_recompute(coalesce(new.credit_id, old.credit_id));
  return null;
end $$;
drop trigger if exists credit_payments_sync on public.credit_payments;
create trigger credit_payments_sync after insert or update or delete on public.credit_payments
  for each row execute function public.credit_payments_sync();

/** Si le montant dû change, le statut suit ; le total payé n'est jamais saisi à la main */
create or replace function public.credits_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.paid_amount := 0; new.status := 'en_cours'; new.paid_at := null; new.reminders_count := 0; new.last_reminded_at := null;
  else
    -- total payé et compteur de rappels : seulement via les paiements et les rappels, jamais à la main
    if coalesce(current_setting('yeex.credit_sync', true), '') <> '1' and coalesce(auth.role(), '') <> 'service_role' then
      new.paid_amount := old.paid_amount; new.reminders_count := old.reminders_count; new.last_reminded_at := old.last_reminded_at;
    end if;
    new.created_by := old.created_by; new.created_at := old.created_at;
    new.status := case when new.paid_amount >= new.amount then 'paye' else 'en_cours' end;
    new.paid_at := case when new.status = 'paye' then coalesce(old.paid_at, now()) else null end;
  end if;
  if new.due_on < new.taken_on then raise exception 'DATE_PAIEMENT_AVANT_PRISE'; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists credits_guard on public.credits;
create trigger credits_guard before insert or update on public.credits
  for each row execute function public.credits_guard();

/** Marquer entièrement payé : ajoute un paiement du reste */
create or replace function public.credit_mark_paid(p_id uuid, p_method text default 'especes') returns void
language plpgsql security definer set search_path = public as $$
declare c public.credits;
begin
  if not public.has_perm('credits') then raise exception 'ACCES_REFUSE'; end if;
  select * into c from public.credits where id = p_id for update;
  if c.id is null then raise exception 'INTROUVABLE'; end if;
  if c.amount - c.paid_amount > 0 then
    insert into public.credit_payments (credit_id, amount, method) values (p_id, c.amount - c.paid_amount, p_method);
  end if;
end $$;

/** Le rappel vient d'être envoyé (depuis WhatsApp sur le téléphone, ou automatiquement) */
create or replace function public.credit_reminded(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('credits') then raise exception 'ACCES_REFUSE'; end if;
  perform set_config('yeex.credit_sync', '1', true);
  update public.credits set reminders_count = reminders_count + 1, last_reminded_at = now() where id = p_id;
  perform set_config('yeex.credit_sync', '', true);
end $$;

-- ---------------------------------------------------------------- droits
alter table public.credits enable row level security;
alter table public.credit_payments enable row level security;
alter table public.credit_settings enable row level security;
revoke all on public.credits, public.credit_payments, public.credit_settings from anon;
grant select, insert, update, delete on public.credits, public.credit_payments to authenticated;
grant select, update on public.credit_settings to authenticated;

drop policy if exists credits_tout on public.credits;
create policy credits_tout on public.credits for all to authenticated
  using (public.has_perm('credits')) with check (public.has_perm('credits'));
drop policy if exists credit_payments_tout on public.credit_payments;
create policy credit_payments_tout on public.credit_payments for all to authenticated
  using (public.has_perm('credits')) with check (public.has_perm('credits'));
drop policy if exists credit_settings_lecture on public.credit_settings;
create policy credit_settings_lecture on public.credit_settings for select to authenticated using (public.has_perm('credits'));
drop policy if exists credit_settings_modif on public.credit_settings;
create policy credit_settings_modif on public.credit_settings for update to authenticated
  using (public.has_perm('credits')) with check (public.has_perm('credits'));

-- ---------------------------------------------------------------- rappel du matin
/** Chaque matin : la boutique reçoit la liste des crédits à encaisser ; les rappels automatiques partent. */
create or replace function public.credits_tick() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  s public.credit_settings;
  today date := (now() at time zone 'Africa/Dakar')::date;
  n_today int; n_soon int; n_late int; v_late bigint;
begin
  select * into s from public.credit_settings where id = 1;
  select count(*) filter (where due_on = today),
         count(*) filter (where due_on > today and due_on <= today + s.remind_days_before),
         count(*) filter (where due_on < today),
         coalesce(sum(amount - paid_amount) filter (where due_on < today), 0)
    into n_today, n_soon, n_late, v_late
    from public.credits where status = 'en_cours';
  if n_today + n_soon + n_late > 0 then
    perform public.post_notify(jsonb_build_object('event', 'credits_due',
      'today', n_today, 'soon', n_soon, 'late', n_late, 'late_amount', v_late));
  end if;
  -- rappels automatiques : à J-x, le jour J, puis tous les « repeat_every_days » jours tant que ce n'est pas payé
  if exists (
    select 1 from public.credits c
     where c.status = 'en_cours' and c.auto_remind and c.due_on <= today + s.remind_days_before
       and (c.last_reminded_at is null or c.last_reminded_at < now() - make_interval(days => s.repeat_every_days) + interval '1 hour')
  ) then
    perform public.post_notify(jsonb_build_object('event', 'credits_auto'));
  end if;
end $$;
revoke execute on function public.credits_tick() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'yeex-credits';
select cron.schedule('yeex-credits', '0 9 * * *', 'select public.credits_tick()');

-- ---------------------------------------------------------------- en direct
do $$ begin
  alter publication supabase_realtime add table public.credits;
exception when duplicate_object then null; end $$;
