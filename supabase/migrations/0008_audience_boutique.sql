-- Mesures d'audience anonymes par session, sans adresse IP ni données de commande.
create table if not exists public.store_analytics_daily (
  event_date date not null,
  event_type text not null check (event_type in ('page_view', 'product_click')),
  product_slug text not null default '',
  event_count bigint not null default 0 check (event_count >= 0),
  primary key (event_date, event_type, product_slug)
);

create table if not exists public.store_analytics_session_events (
  event_date date not null,
  session_id uuid not null,
  event_type text not null check (event_type in ('page_view', 'product_click')),
  product_slug text not null default '',
  primary key (event_date, session_id, event_type, product_slug)
);

alter table public.store_analytics_daily enable row level security;
alter table public.store_analytics_session_events enable row level security;
revoke all on public.store_analytics_daily from anon, authenticated;
revoke all on public.store_analytics_session_events from anon, authenticated;
grant select on public.store_analytics_daily to authenticated;
drop policy if exists store_analytics_dashboard_read on public.store_analytics_daily;
create policy store_analytics_dashboard_read on public.store_analytics_daily
  for select to authenticated using (public.has_perm('tableau_de_bord'));

create or replace function public.record_store_analytics(
  p_event_type text,
  p_product_slug text default '',
  p_session_id uuid default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_day date := (now() at time zone 'Africa/Dakar')::date;
  v_slug text := coalesce(p_product_slug, '');
begin
  if p_event_type is null or p_event_type not in ('page_view', 'product_click') or p_session_id is null then return; end if;
  if p_event_type = 'product_click' and v_slug = '' then return; end if;
  if v_slug <> '' and not exists (select 1 from public.products where slug = v_slug and active) then return; end if;

  insert into public.store_analytics_session_events(event_date, session_id, event_type, product_slug)
  values (v_day, p_session_id, p_event_type, v_slug)
  on conflict do nothing;
  if not found then return; end if;

  insert into public.store_analytics_daily(event_date, event_type, product_slug, event_count)
  values (v_day, p_event_type, v_slug, 1)
  on conflict (event_date, event_type, product_slug)
  do update set event_count = public.store_analytics_daily.event_count + 1;
end $$;

revoke all on function public.record_store_analytics(text, text, uuid) from public;
grant execute on function public.record_store_analytics(text, text, uuid) to anon, authenticated;

create or replace function public.get_store_analytics() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Africa/Dakar')::date;
  v_month_start date := date_trunc('month', (now() at time zone 'Africa/Dakar'))::date;
  v_result jsonb;
begin
  if not public.has_perm('tableau_de_bord') then raise exception 'ACCES_REFUSE'; end if;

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

revoke all on function public.get_store_analytics() from public, anon;
grant execute on function public.get_store_analytics() to authenticated;
