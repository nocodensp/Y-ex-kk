-- Yéex Ñàkk — v1.6 : le livreur déclare l'envoi de l'argent, la boutique confirme la réception.
--   1. Le livreur livre et encaisse (driver_action 'livree').
--   2. Il envoie l'argent (main propre, Wave, Orange Money) et le DÉCLARE : declare_cash_sent.
--      → notification aux administrateurs « argent envoyé, à confirmer ».
--   3. L'administrateur confirme la réception (mark_driver_cash_remitted, déjà en place).
--      → notification au livreur « argent bien reçu ».
-- Tant que la boutique n'a pas confirmé, la livraison reste « argent à remettre ».

alter table public.orders
  add column if not exists cash_declared_at timestamptz,
  add column if not exists cash_declared_method text,
  add column if not exists cash_declared_note text;

create or replace function public.post_notify(p_body jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare cfg jsonb;
begin
  select value into cfg from public.app_secrets where name = 'notify_config';
  if cfg is null then return; end if;
  perform net.http_post(url := cfg->>'url',
    headers := jsonb_build_object('content-type', 'application/json', 'x-notify-secret', cfg->>'secret'),
    body := p_body);
end $$;
revoke execute on function public.post_notify(jsonb) from public, anon, authenticated;

create or replace function public.declare_cash_sent(p_orders uuid[], p_method text, p_note text default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare v_count integer; v_total integer;
begin
  if not public.has_perm('livraison') then raise exception 'ACCES_REFUSE'; end if;
  if p_method not in ('especes', 'wave', 'orange_money', 'autre') then raise exception 'PAIEMENT_REQUIS'; end if;
  with upd as (
    update public.orders set cash_declared_at = now(), cash_declared_method = p_method,
           cash_declared_note = nullif(left(trim(coalesce(p_note, '')), 300), '')
     where id = any (p_orders) and driver_id = auth.uid() and status = 'livree'
       and cash_remitted_at is null and cash_declared_at is null
    returning id, total)
  select count(*), coalesce(sum(total), 0) into v_count, v_total from upd;
  if v_count = 0 then raise exception 'RIEN_A_DECLARER'; end if;
  perform public.post_notify(jsonb_build_object('event', 'cash_declared', 'driver_id', auth.uid(),
    'count', v_count, 'total', v_total, 'method', p_method));
  return v_count;
end $$;
revoke execute on function public.declare_cash_sent(uuid[], text, text) from public;
grant execute on function public.declare_cash_sent(uuid[], text, text) to authenticated;

-- réception confirmée par la boutique → le livreur est prévenu
create or replace function public.notify_cash_received() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.cash_remitted_at is not null and old.cash_remitted_at is null and new.driver_id is not null then
    perform public.post_notify(jsonb_build_object('event', 'cash_received', 'order_id', new.id));
  end if;
  return null;
end $$;
revoke execute on function public.notify_cash_received() from public;
drop trigger if exists orders_notify_cash on public.orders;
create trigger orders_notify_cash after update of cash_remitted_at on public.orders
  for each row execute function public.notify_cash_received();
