-- Tri des recherches Google par Claude : seules les recherches liées à un produit à vendre sont gardées.
--   filtre = 'claude' (trié), 'aucun' (clé IA non reliée : tout est affiché), 'erreur' (tri impossible : tout est affiché)
--   total  = nombre de recherches reçues de Google avant le tri
alter table public.trend_feeds add column if not exists filtre text not null default 'aucun';
alter table public.trend_feeds add column if not exists total integer not null default 0;
-- les flux déjà enregistrés ne sont pas triés : on les fait recharger à la prochaine visite
update public.trend_feeds set fetched_at = now() - interval '1 day' where filtre = 'aucun';
