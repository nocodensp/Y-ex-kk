-- Rapprochement quotidien des montants remis par les livreurs, réservation des appels
-- entre téléconseillers et configuration privée des notifications push.

alter table public.orders
  add column if not exists cash_remitted_amount integer,
  add column if not exists cash_remitted_at timestamptz,
  add column if not exists cash_remitted_by uuid references public.profiles (id),
  add column if not exists cash_remittance_note text,
  add column if not exists call_claimed_by uuid references public.profiles (id),
  add column if not exists call_claimed_at timestamptz;

create index if not exists orders_cash_remittance_idx
  on public.orders (delivered_at desc, driver_id, cash_remitted_at)
  where status = 'livree' and driver_id is not null;
create index if not exists orders_call_claim_idx
  on public.orders (status, call_claimed_at)
  where status in ('nouvelle', 'a_rappeler', 'echec');

-- La prise d'appel expire après 15 minutes si le membre ferme l'application ou oublie la commande.
create or replace function public.claim_order_call(p_order uuid) returns public.orders
language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  if not public.has_perm('appels') then raise exception 'ACCES_REFUSE'; end if;
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'COMMANDE_INTROUVABLE'; end if;
  if o.status not in ('nouvelle', 'a_rappeler', 'echec') then raise exception 'STATUT_INCOMPATIBLE'; end if;

  if o.call_claimed_by is not null
     and o.call_claimed_by <> auth.uid()
     and o.call_claimed_at > now() - interval '15 minutes' then
    raise exception 'APPEL_DEJA_PRIS';
  end if;

  if o.call_claimed_by is distinct from auth.uid()
     or o.call_claimed_at is null
     or o.call_claimed_at <= now() - interval '15 minutes' then
    update public.orders set call_claimed_by = auth.uid(), call_claimed_at = now()
      where id = o.id returning * into o;
    perform public.log_order_event(o.id, o.status, o.status, 'Appel pris en charge');
  end if;
  return o;
end $$;
revoke execute on function public.claim_order_call(uuid) from public;
grant execute on function public.claim_order_call(uuid) to authenticated;

create or replace function public.guard_call_claim() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status in ('nouvelle', 'a_rappeler', 'echec')
     and (new.status is distinct from old.status or new.call_attempts > old.call_attempts) then
    if old.call_claimed_by is null and not public.has_perm('commandes') then
      raise exception 'APPEL_NON_RESERVE';
    end if;
    if old.call_claimed_by is not null
       and old.call_claimed_by is distinct from auth.uid()
       and old.call_claimed_at > now() - interval '15 minutes' then
      raise exception 'APPEL_DEJA_PRIS';
    end if;
    new.call_claimed_by := null;
    new.call_claimed_at := null;
  end if;
  return new;
end $$;
drop trigger if exists orders_guard_call_claim on public.orders;
create trigger orders_guard_call_claim before update of status, call_attempts on public.orders
  for each row execute function public.guard_call_claim();

-- Marque la remise réelle à la boutique, distincte des frais payés au livreur.
create or replace function public.mark_driver_cash_remitted(
  p_order uuid, p_amount integer default null, p_note text default null
) returns public.orders
language plpgsql security definer set search_path = public as $$
declare o public.orders; v_amount integer;
begin
  if not public.has_perm('commandes') then raise exception 'ACCES_REFUSE'; end if;
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'COMMANDE_INTROUVABLE'; end if;
  if o.status <> 'livree' or o.driver_id is null then raise exception 'LIVRAISON_NON_REGLEE'; end if;
  if o.cash_remitted_at is not null then raise exception 'CAISSE_DEJA_VERSEE'; end if;

  v_amount := coalesce(p_amount, o.total);
  if v_amount < 0 or v_amount > 100000000 then raise exception 'MONTANT_CAISSE_INVALIDE'; end if;
  if v_amount <> o.total and coalesce(length(trim(p_note)), 0) < 3 then
    raise exception 'ECART_CAISSE_JUSTIFICATION';
  end if;

  update public.orders set cash_remitted_amount = v_amount, cash_remitted_at = now(),
    cash_remitted_by = auth.uid(), cash_remittance_note = nullif(left(trim(coalesce(p_note, '')), 300), '')
    where id = o.id returning * into o;
  perform public.log_order_event(o.id, 'livree', 'livree',
    'Remise boutique : ' || v_amount || ' F CFA' ||
    case when v_amount <> o.total then ' (attendu ' || o.total || ' F CFA) — ' || p_note else '' end);
  return o;
end $$;
revoke execute on function public.mark_driver_cash_remitted(uuid, integer, text) from public;
grant execute on function public.mark_driver_cash_remitted(uuid, integer, text) to authenticated;

-- L'URL et le secret du webhook restent dans app_secrets (inaccessible aux comptes clients).
-- À renseigner une fois par projet dans Supabase ; voir README.md.
create or replace function public.notify_order_change() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare cfg jsonb; endpoint text; secret text;
begin
  if tg_op <> 'INSERT' and new.status is not distinct from old.status
     and new.driver_id is not distinct from old.driver_id then return new; end if;

  select value into cfg from public.app_secrets where name = 'notify_config';
  endpoint := cfg->>'url';
  secret := cfg->>'secret';
  if coalesce(endpoint, '') = '' or coalesce(secret, '') = '' then
    raise warning 'Notification push non configurée : app_secrets.notify_config est absente.';
    return new;
  end if;

  perform net.http_post(
    url := endpoint,
    body := jsonb_build_object('order_id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', secret)
  );
  return new;
end $$;
revoke execute on function public.notify_order_change() from public;
