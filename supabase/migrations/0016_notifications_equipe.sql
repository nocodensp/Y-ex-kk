-- Yéex Ñàkk — v1.10 : centre de notifications de l'équipe (icône cloche).
-- Chaque alerte envoyée à un membre (nouvelle commande, livraison, argent, demande d'accès…)
-- est aussi gardée ici, même s'il n'a pas reçu ou pas vu la notification sur son téléphone.
-- Chacun ne voit, ne marque comme lues et ne supprime que les siennes.

create table if not exists public.staff_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  body text not null default '',
  url text not null default '/',
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists staff_notifications_user_idx on public.staff_notifications (user_id, created_at desc);
create index if not exists staff_notifications_unread_idx on public.staff_notifications (user_id) where read_at is null;

alter table public.staff_notifications enable row level security;
revoke all on public.staff_notifications from anon;
grant select, update, delete on public.staff_notifications to authenticated;

drop policy if exists sn_lecture on public.staff_notifications;
create policy sn_lecture on public.staff_notifications for select using (user_id = auth.uid());
drop policy if exists sn_lu on public.staff_notifications;
create policy sn_lu on public.staff_notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists sn_suppr on public.staff_notifications;
create policy sn_suppr on public.staff_notifications for delete using (user_id = auth.uid());

-- seule la colonne read_at peut être changée par le membre
revoke update on public.staff_notifications from authenticated;
grant update (read_at) on public.staff_notifications to authenticated;

-- ménage : on garde 60 jours d'historique (ajouté à la tâche des 10 minutes)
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
      if public.notif_send_time(now()) < p.flash_ends_at then
        perform public.enqueue_product_notif('fin_flash', p, 'fin_flash:' || p.id || ':' || extract(epoch from p.flash_ends_at)::bigint, v_hours);
      end if;
    end loop;
  end if;
  update public.customer_notifications c set status = 'annule'
   where c.status = 'en_attente' and c.kind = 'fin_flash'
     and exists (select 1 from public.products p where p.id = c.product_id and (p.flash_ends_at is null or p.flash_ends_at <= now()));
  if exists (select 1 from public.customer_notifications where status = 'en_attente' and scheduled_for <= now()) then
    perform public.post_notify(jsonb_build_object('event', 'customer_queue'));
  end if;
  delete from public.staff_notifications where created_at < now() - interval '60 days';
end $$;
revoke execute on function public.customer_notif_tick() from public, anon, authenticated;

-- la cloche se met à jour en direct
do $$ begin
  alter publication supabase_realtime add table public.staff_notifications;
exception when duplicate_object then null; end $$;
