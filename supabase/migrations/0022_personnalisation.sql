-- Yéex Ñàkk — personnalisation de la plateforme (Réglages › Boutique) :
-- slogan, logo, icône et couleurs, appliqués à tout le site et aux 3 thèmes.
alter table public.settings
  add column if not exists tagline text not null default 'Ventes flash à Dakar',
  add column if not exists logo_url text,
  add column if not exists icon_url text,
  add column if not exists brand jsonb not null default '{}';

alter table public.settings drop constraint if exists settings_tagline_longueur;
alter table public.settings add constraint settings_tagline_longueur check (length(tagline) between 2 and 80);
alter table public.settings drop constraint if exists settings_brand_couleurs;
alter table public.settings add constraint settings_brand_couleurs check (
  jsonb_typeof(brand) = 'object'
  and coalesce(brand->>'primary', '#000000') ~ '^#[0-9A-Fa-f]{6}$'
  and coalesce(brand->>'accent', '#000000') ~ '^#[0-9A-Fa-f]{6}$'
  and coalesce(brand->>'accent2', '#000000') ~ '^#[0-9A-Fa-f]{6}$'
  and coalesce(brand->>'flash', '#000000') ~ '^#[0-9A-Fa-f]{6}$'
);
alter table public.settings drop constraint if exists settings_images_adresse;
alter table public.settings add constraint settings_images_adresse check (
  (logo_url is null or logo_url ~ '^https://') and (icon_url is null or icon_url ~ '^https://')
);

-- dossier public des logos et icônes : lecture pour tous, écriture par qui gère les réglages de la boutique
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('marque', 'marque', true, 2097152, array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists marque_lecture on storage.objects;
create policy marque_lecture on storage.objects for select using (bucket_id = 'marque');
drop policy if exists marque_ajout on storage.objects;
create policy marque_ajout on storage.objects for insert to authenticated with check (bucket_id = 'marque' and public.has_perm('equipe'));
drop policy if exists marque_modif on storage.objects;
create policy marque_modif on storage.objects for update to authenticated using (bucket_id = 'marque' and public.has_perm('equipe'));
drop policy if exists marque_suppr on storage.objects;
create policy marque_suppr on storage.objects for delete to authenticated using (bucket_id = 'marque' and public.has_perm('equipe'));

-- textes du pied de page
alter table public.settings
  add column if not exists slogan text not null default 'Qui tarde, perd.',
  add column if not exists about text not null default 'Ventes flash chaque jour, livrées chez toi.';
alter table public.settings drop constraint if exists settings_textes_longueur;
alter table public.settings add constraint settings_textes_longueur check (length(slogan) between 2 and 60 and length(about) <= 160);
