-- Yéex Ñàkk — réglages de la boutique, modifiables depuis l'Espace de travail
create table if not exists public.settings (
  id integer primary key default 1 check (id = 1),
  shop_name text not null default 'Yéex Ñàkk' check (length(shop_name) between 2 and 60),
  whatsapp text check (whatsapp is null or whatsapp ~ '^7[05678][0-9]{7}$'),
  call_hours text not null default 'Lun–Sam, 9 h–21 h',
  delivery_promise text not null default 'Livraison en 24 h à Dakar',
  updated_at timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict (id) do nothing;

drop trigger if exists settings_touch on public.settings;
create trigger settings_touch before update on public.settings
  for each row execute function public.touch_updated_at();

alter table public.settings enable row level security;
drop policy if exists settings_lecture on public.settings;
create policy settings_lecture on public.settings for select using (true);
drop policy if exists settings_gestion on public.settings;
create policy settings_gestion on public.settings for update
  using (public.has_perm('equipe')) with check (public.has_perm('equipe'));
