-- Suivi du règlement des frais de livraison dus à chaque livreur.
-- Les frais sont déjà figés sur la commande au moment où le client commande.
alter table public.orders
  add column if not exists driver_fee_paid_at timestamptz,
  add column if not exists driver_fee_paid_by uuid references public.profiles (id);

create index if not exists orders_driver_fee_due_idx
  on public.orders (delivered_at desc, driver_id, driver_fee_paid_at)
  where status = 'livree' and driver_id is not null;

create or replace function public.mark_driver_fee_paid(p_order uuid)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  if not public.has_perm('commandes') then raise exception 'ACCES_REFUSE'; end if;

  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'COMMANDE_INTROUVABLE'; end if;
  if o.status <> 'livree' or o.driver_id is null then raise exception 'LIVRAISON_NON_REGLEE'; end if;

  if o.driver_fee_paid_at is null then
    update public.orders
       set driver_fee_paid_at = now(), driver_fee_paid_by = auth.uid()
     where id = o.id
     returning * into o;
  end if;
  return o;
end $$;

revoke execute on function public.mark_driver_fee_paid(uuid) from public;
grant execute on function public.mark_driver_fee_paid(uuid) to authenticated;
