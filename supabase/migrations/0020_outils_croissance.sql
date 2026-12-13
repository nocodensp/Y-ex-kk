-- Yéex Ñàkk — 0020 : outils de croissance (« tout-en-un » des e-commerçants).
--
-- 1. Nouveaux droits : tendances, fournisseurs, analyses, abonnement.
-- 2. Coûts des produits (prix d'achat, frais d'approche, fournisseur, délai) — table à part :
--    la table products est lisible par les clients, les coûts ne doivent jamais y figurer.
-- 3. Fournisseurs et commandes d'achat (la réception ajoute le stock).
-- 4. Clients à surveiller (repérage automatique + marquage manuel modifiable et supprimable).
-- 5. Recherches faites sur la boutique (anonymes), pour savoir ce que les clients cherchent.
-- 6. Tendances Google du moment par pays (flux officiel gratuit), mises à jour chaque jour.
-- 7. Analyse IA par abonnement : formules, crédits, demandes de paiement validées par le propriétaire.
-- 8. Rapport de la semaine : chaque lundi matin, un résumé arrive dans la cloche.

-- ---------------------------------------------------------------- droits
create or replace function public.all_permissions() returns text[]
language sql immutable as $$
  select array['tableau_de_bord',
               'tb_activite', 'tb_argent', 'tb_ventes', 'tb_audience', 'tb_paiements', 'tb_sources', 'tb_stock',
               'tb_installations',
               'tb_mes_livraisons', 'tb_mon_argent', 'tb_mes_gains',
               'tb_file_appels', 'tb_mes_appels', 'tb_mes_ventes',
               'commandes', 'appels', 'livraison', 'produits', 'seo', 'zones', 'equipe',
               'tendances', 'fournisseurs', 'analyses', 'abonnement']
$$;

create or replace function public.role_default_permissions(p_role public.user_role) returns text[]
language sql immutable as $$
  select case p_role
    when 'admin' then array['tableau_de_bord', 'tb_activite', 'tb_argent', 'tb_ventes', 'tb_audience',
                            'tb_paiements', 'tb_sources', 'tb_stock', 'tb_installations', 'commandes', 'appels', 'produits', 'seo', 'zones',
                            'tendances', 'fournisseurs', 'analyses']
    when 'agent' then array['appels', 'tableau_de_bord', 'tb_file_appels', 'tb_mes_appels', 'tb_mes_ventes']
    when 'livreur' then array['livraison', 'tableau_de_bord', 'tb_mes_livraisons', 'tb_mon_argent', 'tb_mes_gains']
  end
$$;

update public.profiles set permissions = public.all_permissions() where is_owner;

-- les analyses et le réapprovisionnement lisent les commandes
drop policy if exists orders_lecture on public.orders;
create policy orders_lecture on public.orders for select
  using (
    public.has_any_perm(array['commandes', 'appels', 'tb_activite', 'tb_argent', 'tb_ventes', 'tb_paiements', 'tb_sources', 'analyses', 'fournisseurs'])
    or (driver_id = auth.uid() and public.has_any_perm(array['livraison']))
    or (agent_id = auth.uid() and public.has_any_perm(array['tableau_de_bord']))
  );

-- ---------------------------------------------------------------- fournisseurs et coûts
create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) >= 2),
  phone text not null default '', country text not null default '', city text not null default '',
  lead_days integer not null default 7 check (lead_days between 0 and 365),
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.product_costs (
  product_id uuid primary key references public.products (id) on delete cascade,
  purchase_cost integer not null default 0 check (purchase_cost >= 0),
  extra_cost integer not null default 0 check (extra_cost >= 0),
  ad_cost integer not null default 0 check (ad_cost >= 0),
  supplier_id uuid references public.suppliers (id) on delete set null,
  lead_days integer check (lead_days between 0 and 365),
  updated_at timestamptz not null default now()
);

create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid references public.suppliers (id) on delete set null,
  status text not null default 'brouillon' check (status in ('brouillon', 'commandee', 'recue', 'annulee')),
  shipping_cost integer not null default 0 check (shipping_cost >= 0),
  note text not null default '',
  expected_at date,
  ordered_at timestamptz, received_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create table if not exists public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  po_id uuid not null references public.purchase_orders (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  quantity integer not null check (quantity between 1 and 100000),
  unit_cost integer not null default 0 check (unit_cost >= 0)
);
create index if not exists poi_po_idx on public.purchase_order_items (po_id);

do $$
declare t text;
begin
  foreach t in array array['suppliers', 'product_costs', 'purchase_orders', 'purchase_order_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists fournisseurs_tout on public.%I', t);
    execute format('create policy fournisseurs_tout on public.%I for all to authenticated using (public.has_perm(''fournisseurs'')) with check (public.has_perm(''fournisseurs''))', t);
  end loop;
end $$;

/** Réception d'une commande d'achat : le stock des produits augmente, une seule fois. */
create or replace function public.po_receive(p_po uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v public.purchase_orders;
begin
  if not public.has_perm('fournisseurs') then raise exception 'ACCES_REFUSE'; end if;
  select * into v from public.purchase_orders where id = p_po for update;
  if v.id is null then raise exception 'ACHAT_INTROUVABLE'; end if;
  if v.status = 'recue' then raise exception 'ACHAT_DEJA_RECU'; end if;
  if v.status = 'annulee' then raise exception 'ACHAT_ANNULE'; end if;
  update public.products p set stock = p.stock + i.qty
    from (select product_id, sum(quantity) qty from public.purchase_order_items where po_id = p_po group by product_id) i
   where p.id = i.product_id;
  -- le dernier prix d'achat devient le coût du produit
  insert into public.product_costs (product_id, purchase_cost, supplier_id)
  select distinct on (product_id) product_id, unit_cost, v.supplier_id
    from public.purchase_order_items where po_id = p_po and unit_cost > 0
  on conflict (product_id) do update set purchase_cost = excluded.purchase_cost,
    supplier_id = coalesce(excluded.supplier_id, public.product_costs.supplier_id), updated_at = now();
  update public.purchase_orders set status = 'recue', received_at = now() where id = p_po;
end $$;
revoke execute on function public.po_receive(uuid) from public, anon;
grant execute on function public.po_receive(uuid) to authenticated;

-- ---------------------------------------------------------------- clients à surveiller
create table if not exists public.customer_flags (
  phone text primary key check (phone ~ '^[0-9]{9}$'),
  level text not null default 'surveiller' check (level in ('surveiller', 'bloque')),
  note text not null default '',
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.customer_flags enable row level security;
revoke all on public.customer_flags from anon;
grant select, insert, update, delete on public.customer_flags to authenticated;
drop policy if exists flags_lecture on public.customer_flags;
create policy flags_lecture on public.customer_flags for select to authenticated using (public.has_any_perm(array['commandes', 'appels']));
drop policy if exists flags_ecriture on public.customer_flags;
create policy flags_ecriture on public.customer_flags for all to authenticated
  using (public.has_perm('commandes')) with check (public.has_perm('commandes'));

/** Historique d'un numéro (pour le téléconseiller) : uniquement des compteurs. */
create or replace function public.client_historique(p_phone text) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.has_any_perm(array['commandes', 'appels']) then null else jsonb_build_object(
    'total', count(*),
    'livrees', count(*) filter (where status = 'livree'),
    'refus', count(*) filter (where status = 'echec'),
    'annulees', count(*) filter (where status = 'annulee'),
    'flag', (select jsonb_build_object('level', level, 'note', note) from public.customer_flags where phone = p_phone)
  ) end
  from public.orders where customer_phone = p_phone
$$;
revoke execute on function public.client_historique(text) from public, anon;
grant execute on function public.client_historique(text) to authenticated;

-- ---------------------------------------------------------------- recherches sur la boutique
create table if not exists public.store_searches_daily (
  day date not null, query text not null, results integer not null default 0,
  searches integer not null default 0, primary key (day, query)
);
create table if not exists public.store_searches_session (
  day date not null, session_id uuid not null, query text not null, primary key (day, session_id, query)
);
alter table public.store_searches_daily enable row level security;
alter table public.store_searches_session enable row level security;
revoke all on public.store_searches_daily from anon, authenticated;
revoke all on public.store_searches_session from anon, authenticated;
grant select on public.store_searches_daily to authenticated;
drop policy if exists recherches_lecture on public.store_searches_daily;
create policy recherches_lecture on public.store_searches_daily for select to authenticated using (public.has_perm('tendances'));

create or replace function public.record_store_search(p_query text, p_results integer, p_session_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_day date := (now() at time zone 'Africa/Dakar')::date; v_q text;
begin
  v_q := left(lower(regexp_replace(trim(coalesce(p_query, '')), '\s+', ' ', 'g')), 60);
  if length(v_q) < 3 or p_session_id is null then return; end if;
  -- une même session compte au plus 30 recherches par jour
  if (select count(*) from public.store_searches_session where day = v_day and session_id = p_session_id) >= 30 then return; end if;
  insert into public.store_searches_session (day, session_id, query) values (v_day, p_session_id, v_q) on conflict do nothing;
  if not found then return; end if;
  insert into public.store_searches_daily (day, query, results, searches) values (v_day, v_q, greatest(0, coalesce(p_results, 0)), 1)
  on conflict (day, query) do update set searches = public.store_searches_daily.searches + 1, results = excluded.results;
end $$;
revoke all on function public.record_store_search(text, integer, uuid) from public;
grant execute on function public.record_store_search(text, integer, uuid) to anon, authenticated;

-- ---------------------------------------------------------------- tendances Google
create table if not exists public.trend_feeds (
  geo text primary key check (geo ~ '^[A-Z]{2}$'),
  items jsonb not null default '[]',
  fetched_at timestamptz not null default now()
);
alter table public.trend_feeds enable row level security;
revoke all on public.trend_feeds from anon, authenticated;
grant select on public.trend_feeds to authenticated;
drop policy if exists tendances_lecture on public.trend_feeds;
create policy tendances_lecture on public.trend_feeds for select to authenticated using (public.has_perm('tendances'));

-- ---------------------------------------------------------------- analyse IA par abonnement
create table if not exists public.ia_plans (
  key text primary key, label text not null, price integer not null check (price >= 0),
  analyses integer not null check (analyses between 1 and 1000), active boolean not null default true,
  sort_order integer not null default 0
);
insert into public.ia_plans (key, label, price, analyses, sort_order) values
  ('essentiel', 'Essentiel', 5000, 10, 1),
  ('pro', 'Pro', 15000, 40, 2)
on conflict (key) do nothing;

create table if not exists public.ia_subscription (
  id integer primary key default 1 check (id = 1),
  plan text references public.ia_plans (key) on delete set null,
  credits integer not null default 0 check (credits >= 0),
  period_end timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.ia_subscription (id) values (1) on conflict do nothing;

/** Moyens de paiement affichés à l'abonné (lien Wave, numéro Orange Money…) : réglés par le propriétaire. */
create table if not exists public.ia_billing (
  id integer primary key default 1 check (id = 1),
  wave_link text not null default '', orange_money text not null default '', instructions text not null default ''
);
insert into public.ia_billing (id) values (1) on conflict do nothing;

create table if not exists public.ia_payments (
  id uuid primary key default gen_random_uuid(),
  plan text not null references public.ia_plans (key),
  amount integer not null, method text not null check (method in ('wave', 'orange_money', 'autre')),
  reference text not null default '',
  status text not null default 'en_attente' check (status in ('en_attente', 'validee', 'refusee')),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(), decided_at timestamptz
);

create table if not exists public.ia_analyses (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('tendances', 'periode', 'produit', 'pub')),
  country text not null default 'SN', topic text not null default '',
  status text not null default 'en_cours' check (status in ('en_cours', 'terminee', 'erreur')),
  result text not null default '', sources jsonb not null default '[]', error text not null default '',
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(), finished_at timestamptz
);
create index if not exists ia_analyses_date_idx on public.ia_analyses (created_at desc);

alter table public.ia_plans enable row level security;
alter table public.ia_subscription enable row level security;
alter table public.ia_billing enable row level security;
alter table public.ia_payments enable row level security;
alter table public.ia_analyses enable row level security;
revoke all on public.ia_plans, public.ia_subscription, public.ia_billing, public.ia_payments, public.ia_analyses from anon;
grant select on public.ia_plans, public.ia_subscription, public.ia_billing, public.ia_payments, public.ia_analyses to authenticated;
grant insert, update, delete on public.ia_plans, public.ia_billing to authenticated;
grant delete on public.ia_analyses to authenticated;

drop policy if exists ia_plans_lecture on public.ia_plans;
create policy ia_plans_lecture on public.ia_plans for select to authenticated using (public.has_any_perm(array['tendances', 'abonnement']));
drop policy if exists ia_plans_ecriture on public.ia_plans;
create policy ia_plans_ecriture on public.ia_plans for all to authenticated using (public.has_perm('abonnement')) with check (public.has_perm('abonnement'));
drop policy if exists ia_sub_lecture on public.ia_subscription;
create policy ia_sub_lecture on public.ia_subscription for select to authenticated using (public.has_any_perm(array['tendances', 'abonnement']));
drop policy if exists ia_billing_lecture on public.ia_billing;
create policy ia_billing_lecture on public.ia_billing for select to authenticated using (public.has_any_perm(array['tendances', 'abonnement']));
drop policy if exists ia_billing_ecriture on public.ia_billing;
create policy ia_billing_ecriture on public.ia_billing for update to authenticated using (public.has_perm('abonnement')) with check (public.has_perm('abonnement'));
drop policy if exists ia_payments_lecture on public.ia_payments;
create policy ia_payments_lecture on public.ia_payments for select to authenticated using (public.has_perm('abonnement') or created_by = auth.uid());
drop policy if exists ia_analyses_lecture on public.ia_analyses;
create policy ia_analyses_lecture on public.ia_analyses for select to authenticated using (public.has_perm('tendances'));
drop policy if exists ia_analyses_suppr on public.ia_analyses;
create policy ia_analyses_suppr on public.ia_analyses for delete to authenticated using (public.has_perm('tendances'));

-- ---------------------------------------------------------------- liaison avec la fonction « croissance »
insert into public.app_secrets (name, value)
values ('croissance_config', jsonb_build_object(
  'url', 'https://sieacvqdlrrpbnyjdhfa.supabase.co/functions/v1/croissance',
  'secret', encode(extensions.gen_random_bytes(32), 'hex')))
on conflict (name) do nothing;

create or replace function public.croissance_post(p_body jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare cfg jsonb;
begin
  select value into cfg from public.app_secrets where name = 'croissance_config';
  if cfg is null then return; end if;
  perform net.http_post(url := cfg->>'url',
    headers := jsonb_build_object('content-type', 'application/json', 'x-croissance-secret', cfg->>'secret'),
    body := p_body, timeout_milliseconds := 300000);
end $$;
revoke execute on function public.croissance_post(jsonb) from public, anon, authenticated;

/** Bouton « Actualiser » des tendances d'un pays (au plus une fois toutes les 10 minutes par pays). */
create or replace function public.tendances_actualiser(p_geo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('tendances') then raise exception 'ACCES_REFUSE'; end if;
  if p_geo !~ '^[A-Z]{2}$' then raise exception 'PAYS_INVALIDE'; end if;
  if exists (select 1 from public.trend_feeds where geo = p_geo and fetched_at > now() - interval '10 minutes') then return; end if;
  perform public.croissance_post(jsonb_build_object('action', 'rss', 'geo', p_geo));
end $$;
revoke execute on function public.tendances_actualiser(text) from public, anon;
grant execute on function public.tendances_actualiser(text) to authenticated;

/** Lance une analyse IA : vérifie l'abonnement, retire un crédit, et confie le travail à la fonction. */
create or replace function public.ia_lancer(p_kind text, p_country text, p_topic text) returns uuid
language plpgsql security definer set search_path = public as $$
declare s public.ia_subscription; v_id uuid;
begin
  if not public.has_perm('tendances') then raise exception 'ACCES_REFUSE'; end if;
  if p_kind not in ('tendances', 'periode', 'produit', 'pub') or coalesce(p_country, '') !~ '^[A-Z]{2}$' then raise exception 'IA_DEMANDE_INVALIDE'; end if;
  if not exists (select 1 from public.app_secrets where name = 'ia_anthropic') then raise exception 'IA_NON_RELIEE'; end if;
  select * into s from public.ia_subscription where id = 1 for update;
  if s.plan is null or s.period_end is null or s.period_end < now() then raise exception 'IA_SANS_ABONNEMENT'; end if;
  if s.credits <= 0 then raise exception 'IA_CREDITS_EPUISES'; end if;
  if exists (select 1 from public.ia_analyses where status = 'en_cours' and created_at > now() - interval '5 minutes') then raise exception 'IA_PATIENCE'; end if;
  update public.ia_subscription set credits = credits - 1, updated_at = now() where id = 1;
  insert into public.ia_analyses (kind, country, topic) values (p_kind, p_country, left(coalesce(p_topic, ''), 200)) returning id into v_id;
  perform public.croissance_post(jsonb_build_object('action', 'ia', 'id', v_id));
  return v_id;
end $$;
revoke execute on function public.ia_lancer(text, text, text) from public, anon;
grant execute on function public.ia_lancer(text, text, text) to authenticated;

/** L'abonné signale un paiement (Wave, Orange Money) : le propriétaire le valide ensuite. */
create or replace function public.ia_payer(p_plan text, p_method text, p_reference text) returns void
language plpgsql security definer set search_path = public as $$
declare v_price integer;
begin
  if not public.has_any_perm(array['tendances', 'abonnement']) then raise exception 'ACCES_REFUSE'; end if;
  select price into v_price from public.ia_plans where key = p_plan and active;
  if v_price is null then raise exception 'IA_FORMULE_INVALIDE'; end if;
  if length(trim(coalesce(p_reference, ''))) < 4 then raise exception 'IA_REFERENCE_MANQUANTE'; end if;
  if exists (select 1 from public.ia_payments where status = 'en_attente' and created_by = auth.uid()) then raise exception 'IA_PAIEMENT_EN_ATTENTE'; end if;
  insert into public.ia_payments (plan, amount, method, reference) values (p_plan, v_price, p_method, left(trim(p_reference), 80));
  insert into public.staff_notifications (user_id, title, body, url)
  select id, 'Paiement d’abonnement à vérifier', 'Formule ' || p_plan || ' · ' || v_price || ' F CFA · réf. ' || left(trim(p_reference), 40), '/admin/abonnement'
    from public.profiles where active and (is_owner or (approved_at is not null and 'abonnement' = any (permissions)));
end $$;
revoke execute on function public.ia_payer(text, text, text) from public, anon;
grant execute on function public.ia_payer(text, text, text) to authenticated;

/** Le propriétaire valide ou refuse un paiement ; validé = formule active 30 jours avec ses crédits. */
create or replace function public.ia_decider(p_payment uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare p public.ia_payments; v_plan public.ia_plans;
begin
  if not public.has_perm('abonnement') then raise exception 'ACCES_REFUSE'; end if;
  select * into p from public.ia_payments where id = p_payment for update;
  if p.id is null or p.status <> 'en_attente' then raise exception 'IA_PAIEMENT_TRAITE'; end if;
  update public.ia_payments set status = case when p_ok then 'validee' else 'refusee' end, decided_at = now() where id = p_payment;
  if p_ok then
    select * into v_plan from public.ia_plans where key = p.plan;
    perform public.ia_activer_interne(v_plan.key, v_plan.analyses);
  end if;
  if p.created_by is not null then
    insert into public.staff_notifications (user_id, title, body, url) values (p.created_by,
      case when p_ok then 'Abonnement activé' else 'Paiement non reconnu' end,
      case when p_ok then 'L’analyse IA est prête à servir.' else 'Vérifie la référence du paiement et réessaie.' end, '/admin/tendances');
  end if;
end $$;
revoke execute on function public.ia_decider(uuid, boolean) from public, anon;
grant execute on function public.ia_decider(uuid, boolean) to authenticated;

create or replace function public.ia_activer_interne(p_plan text, p_credits integer) returns void
language sql security definer set search_path = public as $$
  update public.ia_subscription set plan = p_plan,
    credits = case when period_end > now() and plan = p_plan then credits + p_credits else p_credits end,
    period_end = greatest(coalesce(period_end, now()), now()) + interval '30 days', updated_at = now()
  where id = 1
$$;
revoke execute on function public.ia_activer_interne(text, integer) from public, anon, authenticated;

/** Le propriétaire active une formule sans paiement (sa propre boutique) ou l'arrête. */
create or replace function public.ia_activer(p_plan text) returns void
language plpgsql security definer set search_path = public as $$
declare v_plan public.ia_plans;
begin
  if not public.has_perm('abonnement') then raise exception 'ACCES_REFUSE'; end if;
  if p_plan is null then
    update public.ia_subscription set plan = null, credits = 0, period_end = null, updated_at = now() where id = 1;
    return;
  end if;
  select * into v_plan from public.ia_plans where key = p_plan;
  if v_plan.key is null then raise exception 'IA_FORMULE_INVALIDE'; end if;
  perform public.ia_activer_interne(v_plan.key, v_plan.analyses);
end $$;
revoke execute on function public.ia_activer(text) from public, anon;
grant execute on function public.ia_activer(text) to authenticated;

/** Clé Anthropic collée par le propriétaire (vide = retirée). Jamais relisible par l'application. */
create or replace function public.ia_save_key(p_value text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('abonnement') then raise exception 'ACCES_REFUSE'; end if;
  if coalesce(trim(p_value), '') = '' then delete from public.app_secrets where name = 'ia_anthropic'; return; end if;
  if trim(p_value) !~ '^sk-ant-[A-Za-z0-9_-]{20,}$' then raise exception 'IA_CLE_INVALIDE'; end if;
  insert into public.app_secrets (name, value) values ('ia_anthropic', jsonb_build_object('key', trim(p_value)))
  on conflict (name) do update set value = excluded.value;
end $$;
revoke execute on function public.ia_save_key(text) from public, anon;
grant execute on function public.ia_save_key(text) to authenticated;

create or replace function public.ia_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.has_any_perm(array['tendances', 'abonnement'])
    then jsonb_build_object('linked', exists (select 1 from public.app_secrets where name = 'ia_anthropic')) end
$$;
revoke execute on function public.ia_status() from public, anon;
grant execute on function public.ia_status() to authenticated;

-- ---------------------------------------------------------------- rapport du lundi
create or replace function public.rapport_hebdo_tick() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_end timestamptz := date_trunc('week', now() at time zone 'Africa/Dakar') at time zone 'Africa/Dakar';
  v_start timestamptz := v_end - interval '7 days';
  n_orders int; n_delivered int; v_cash bigint; v_top text;
begin
  select count(*), count(*) filter (where status = 'livree'),
         coalesce(sum(total) filter (where status = 'livree'), 0)
    into n_orders, n_delivered, v_cash
    from public.orders where created_at >= v_start and created_at < v_end;
  select product_name into v_top from public.orders
   where created_at >= v_start and created_at < v_end and status = 'livree'
   group by product_name order by sum(quantity) desc limit 1;
  insert into public.staff_notifications (user_id, title, body, url)
  select id, 'Ton rapport de la semaine est prêt',
         n_orders || ' commande(s), ' || n_delivered || ' livrée(s), ' || v_cash || ' F CFA encaissés'
           || coalesce(' · meilleure vente : ' || v_top, ''), '/admin/rapport'
    from public.profiles where active and (is_owner or (approved_at is not null and 'analyses' = any (permissions)));
end $$;
revoke execute on function public.rapport_hebdo_tick() from public, anon, authenticated;

-- ---------------------------------------------------------------- tâches planifiées
select cron.unschedule(jobid) from cron.job where jobname in ('yeex-tendances', 'yeex-rapport');
select cron.schedule('yeex-tendances', '0 7 * * *', $$select public.croissance_post('{"action": "rss_all"}'::jsonb)$$);
select cron.schedule('yeex-rapport', '0 8 * * 1', 'select public.rapport_hebdo_tick()');

-- ---------------------------------------------------------------- en direct
do $$
declare t text;
begin
  foreach t in array array['ia_analyses', 'ia_subscription', 'ia_payments', 'trend_feeds', 'purchase_orders', 'suppliers', 'product_costs', 'customer_flags'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
