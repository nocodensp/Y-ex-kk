-- Yéex Ñàkk — 0018 : onglet « SEO » de l'administration.
--
-- 1. Nouveau droit « seo » (le propriétaire l'a ; les administrateurs qui gèrent les produits aussi).
-- 2. products.seo_keyword : le mot-clé principal choisi pour chaque produit.
-- 3. Statistiques Google (Search Console) : par jour pour le site et pour chaque page,
--    recherches qui amènent sur chaque page, et état d'indexation de chaque produit.
-- 4. Autorité (Open PageRank, gratuit) : la note du site et des concurrents, semaine après semaine.
-- 5. Concurrents : liste modifiable et supprimable depuis l'onglet SEO.
-- 6. Connexions : les clés Google et Open PageRank sont collées une fois dans l'onglet SEO
--    et gardées dans app_secrets (illisible pour l'application). On peut les retirer à tout moment.
-- 7. Une tâche planifiée met tout à jour chaque matin ; un bouton permet de le faire à la demande.

-- ---------------------------------------------------------------- droits
create or replace function public.all_permissions() returns text[]
language sql immutable as $$
  select array['tableau_de_bord',
               'tb_activite', 'tb_argent', 'tb_ventes', 'tb_audience', 'tb_paiements', 'tb_sources', 'tb_stock',
               'tb_installations',
               'tb_mes_livraisons', 'tb_mon_argent', 'tb_mes_gains',
               'tb_file_appels', 'tb_mes_appels', 'tb_mes_ventes',
               'commandes', 'appels', 'livraison', 'produits', 'seo', 'zones', 'equipe']
$$;

create or replace function public.role_default_permissions(p_role public.user_role) returns text[]
language sql immutable as $$
  select case p_role
    when 'admin' then array['tableau_de_bord', 'tb_activite', 'tb_argent', 'tb_ventes', 'tb_audience',
                            'tb_paiements', 'tb_sources', 'tb_stock', 'tb_installations', 'commandes', 'appels', 'produits', 'seo', 'zones']
    when 'agent' then array['appels', 'tableau_de_bord', 'tb_file_appels', 'tb_mes_appels', 'tb_mes_ventes']
    when 'livreur' then array['livraison', 'tableau_de_bord', 'tb_mes_livraisons', 'tb_mon_argent', 'tb_mes_gains']
  end
$$;

update public.profiles set permissions = public.all_permissions() where is_owner;
update public.profiles set permissions = permissions || array['seo']
 where not is_owner and 'produits' = any (permissions) and not ('seo' = any (permissions));

-- ---------------------------------------------------------------- mot-clé des produits
alter table public.products add column if not exists seo_keyword text not null default '';

-- ---------------------------------------------------------------- statistiques Google
create table if not exists public.seo_site_stats (
  day date primary key,
  clicks integer not null default 0, impressions integer not null default 0,
  ctr real not null default 0, position real not null default 0
);
create table if not exists public.seo_page_stats (
  day date not null, page text not null,
  clicks integer not null default 0, impressions integer not null default 0,
  ctr real not null default 0, position real not null default 0,
  primary key (day, page)
);
create index if not exists seo_page_stats_page_idx on public.seo_page_stats (page, day);
-- recherches des 28 derniers jours (remplacées à chaque mise à jour)
create table if not exists public.seo_queries (
  page text not null, query text not null,
  clicks integer not null default 0, impressions integer not null default 0,
  ctr real not null default 0, position real not null default 0,
  primary key (page, query)
);
-- ce que Google sait de chaque page produit (outil « Inspection de l'URL »)
create table if not exists public.seo_index_status (
  page text primary key,
  verdict text, coverage text, indexing text, fetch_state text, last_crawl timestamptz,
  google_canonical text, rich_verdict text, rich_items text,
  checked_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- autorité et concurrents
create table if not exists public.seo_competitors (
  id uuid primary key default gen_random_uuid(),
  domain text not null unique check (domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  label text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create table if not exists public.seo_authority (
  day date not null, domain text not null,
  score real, rank bigint, error text,
  primary key (day, domain)
);

create table if not exists public.seo_sync_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  kind text not null, ok boolean not null, message text not null default ''
);

-- ---------------------------------------------------------------- accès : lecture avec le droit « seo »
do $$
declare t text;
begin
  foreach t in array array['seo_site_stats', 'seo_page_stats', 'seo_queries', 'seo_index_status', 'seo_competitors', 'seo_authority', 'seo_sync_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('drop policy if exists seo_read on public.%I', t);
    execute format('create policy seo_read on public.%I for select to authenticated using (public.has_perm(''seo''))', t);
  end loop;
end $$;
grant select on public.seo_site_stats, public.seo_page_stats, public.seo_queries, public.seo_index_status,
  public.seo_competitors, public.seo_authority, public.seo_sync_log to authenticated;
-- les concurrents se modifient et se suppriment depuis l'onglet SEO
grant insert, update, delete on public.seo_competitors to authenticated;
drop policy if exists seo_competitors_write on public.seo_competitors;
create policy seo_competitors_write on public.seo_competitors for all to authenticated
  using (public.has_perm('seo')) with check (public.has_perm('seo'));

-- ---------------------------------------------------------------- connexion à la fonction « seo »
insert into public.app_secrets (name, value)
values ('seo_config', jsonb_build_object(
  'url', 'https://sieacvqdlrrpbnyjdhfa.supabase.co/functions/v1/seo',
  'secret', encode(extensions.gen_random_bytes(32), 'hex')))
on conflict (name) do nothing;

create or replace function public.seo_post(p_body jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare cfg jsonb;
begin
  select value into cfg from public.app_secrets where name = 'seo_config';
  if cfg is null then return; end if;
  perform net.http_post(url := cfg->>'url',
    headers := jsonb_build_object('content-type', 'application/json', 'x-seo-secret', cfg->>'secret'),
    body := p_body, timeout_milliseconds := 120000);
end $$;
revoke execute on function public.seo_post(jsonb) from public, anon, authenticated;

/** Bouton « Mettre à jour maintenant » de l'onglet SEO (au plus une fois par minute). */
create or replace function public.seo_sync_now() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('seo') then raise exception 'INTERDIT'; end if;
  if exists (select 1 from public.seo_sync_log where kind = 'demande' and at > now() - interval '1 minute') then
    raise exception 'SEO_PATIENCE';
  end if;
  insert into public.seo_sync_log (kind, ok, message) values ('demande', true, 'Mise à jour demandée');
  perform public.seo_post(jsonb_build_object('force', true));
end $$;
revoke execute on function public.seo_sync_now() from public, anon;
grant execute on function public.seo_sync_now() to authenticated;

/** Colle ou retire une clé (Google ou Open PageRank). La clé n'est jamais relue par l'application. */
create or replace function public.seo_save_key(p_kind text, p_value text) returns void
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.has_perm('seo') then raise exception 'INTERDIT'; end if;
  if p_kind not in ('google', 'opr') then raise exception 'SEO_CLE_INVALIDE'; end if;
  if coalesce(trim(p_value), '') = '' then
    delete from public.app_secrets where name = case p_kind when 'google' then 'seo_google' else 'seo_opr' end;
    return;
  end if;
  if p_kind = 'google' then
    begin v := trim(p_value)::jsonb; exception when others then raise exception 'SEO_CLE_INVALIDE'; end;
    if coalesce(v->>'client_email', '') = '' or coalesce(v->>'private_key', '') not like '%PRIVATE KEY%' then
      raise exception 'SEO_CLE_INVALIDE';
    end if;
    insert into public.app_secrets (name, value) values ('seo_google', jsonb_build_object(
      'client_email', v->>'client_email', 'private_key', v->>'private_key', 'token_uri', coalesce(v->>'token_uri', 'https://oauth2.googleapis.com/token')))
    on conflict (name) do update set value = excluded.value, created_at = now();
  else
    if trim(p_value) !~ '^[A-Za-z0-9]{20,80}$' then raise exception 'SEO_CLE_INVALIDE'; end if;
    insert into public.app_secrets (name, value) values ('seo_opr', jsonb_build_object('key', trim(p_value)))
    on conflict (name) do update set value = excluded.value, created_at = now();
  end if;
end $$;
revoke execute on function public.seo_save_key(text, text) from public, anon;
grant execute on function public.seo_save_key(text, text) to authenticated;

/** État des connexions, sans jamais montrer les clés. */
create or replace function public.seo_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g jsonb; o jsonb;
begin
  if not public.has_perm('seo') then raise exception 'INTERDIT'; end if;
  select value into g from public.app_secrets where name = 'seo_google';
  select value into o from public.app_secrets where name = 'seo_opr';
  return jsonb_build_object(
    'google', g is not null, 'google_email', g->>'client_email',
    'opr', o is not null,
    'google_saved_at', (select created_at from public.app_secrets where name = 'seo_google'),
    'opr_saved_at', (select created_at from public.app_secrets where name = 'seo_opr'));
end $$;
revoke execute on function public.seo_status() from public, anon;
grant execute on function public.seo_status() to authenticated;

-- ---------------------------------------------------------------- tâche planifiée : chaque matin à 6 h 15 (heure de Dakar)
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'yeex-seo';
select cron.schedule('yeex-seo', '15 6 * * *', $$select public.seo_post('{"force": false}'::jsonb)$$);
