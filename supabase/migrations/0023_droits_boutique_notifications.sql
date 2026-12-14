-- Yéex Ñàkk — deux droits séparés de « Gestion de l'équipe » :
--   boutique       : personnaliser la boutique (nom, phrases, logo, icône, couleurs, contact, livraison)
--   notifs_clients : écrire et programmer les notifications envoyées aux clients
-- + « Analyses et rapports » peut lire les prix d'achat (sinon les marges du rapport sont fausses)

create or replace function public.all_permissions() returns text[]
language sql immutable as $$
  select array['tableau_de_bord',
               'tb_activite', 'tb_argent', 'tb_ventes', 'tb_audience', 'tb_paiements', 'tb_sources', 'tb_stock',
               'tb_installations',
               'tb_mes_livraisons', 'tb_mon_argent', 'tb_mes_gains',
               'tb_file_appels', 'tb_mes_appels', 'tb_mes_ventes',
               'commandes', 'appels', 'livraison', 'produits', 'seo', 'zones', 'equipe',
               'tendances', 'fournisseurs', 'analyses', 'abonnement',
               'boutique', 'notifs_clients']
$$;

update public.profiles set permissions = public.all_permissions() where is_owner;

-- personne ne perd d'accès : qui gérait l'équipe garde la boutique et les notifications
update public.profiles
   set permissions = array(select distinct x from unnest(permissions || array['boutique', 'notifs_clients']) x)
 where not is_owner and 'equipe' = any (permissions);
update public.invitations
   set permissions = array(select distinct x from unnest(permissions || array['boutique', 'notifs_clients']) x)
 where 'equipe' = any (permissions);

-- ---------------------------------------------------------------- réglages de la boutique
drop policy if exists settings_gestion on public.settings;
create policy settings_gestion on public.settings for update
  using (public.has_any_perm(array['boutique', 'notifs_clients']))
  with check (public.has_any_perm(array['boutique', 'notifs_clients']));

/** chaque droit ne modifie que sa partie des réglages */
create or replace function public.settings_droits() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (to_jsonb(new) - 'customer_notif' - 'updated_at') is distinct from (to_jsonb(old) - 'customer_notif' - 'updated_at')
     and not public.has_perm('boutique') then
    raise exception 'ACCES_REFUSE';
  end if;
  if new.customer_notif is distinct from old.customer_notif and not public.has_perm('notifs_clients') then
    raise exception 'ACCES_REFUSE';
  end if;
  return new;
end $$;
drop trigger if exists settings_droits on public.settings;
create trigger settings_droits before update on public.settings
  for each row execute function public.settings_droits();

-- ---------------------------------------------------------------- logo et icône
drop policy if exists marque_ajout on storage.objects;
create policy marque_ajout on storage.objects for insert to authenticated with check (bucket_id = 'marque' and public.has_perm('boutique'));
drop policy if exists marque_modif on storage.objects;
create policy marque_modif on storage.objects for update to authenticated using (bucket_id = 'marque' and public.has_perm('boutique'));
drop policy if exists marque_suppr on storage.objects;
create policy marque_suppr on storage.objects for delete to authenticated using (bucket_id = 'marque' and public.has_perm('boutique'));

-- ---------------------------------------------------------------- notifications clients
drop policy if exists cn_lecture on public.customer_notifications;
create policy cn_lecture on public.customer_notifications for select using (public.has_perm('notifs_clients'));
drop policy if exists cn_modif on public.customer_notifications;
create policy cn_modif on public.customer_notifications for update
  using (public.has_perm('notifs_clients') and status = 'en_attente')
  with check (public.has_perm('notifs_clients') and status in ('en_attente', 'annule'));
drop policy if exists cn_suppr on public.customer_notifications;
create policy cn_suppr on public.customer_notifications for delete using (public.has_perm('notifs_clients') and status <> 'envoi');

-- même contenu, seul le droit demandé change
do $$
declare d text;
begin
  d := pg_get_functiondef('public.send_customer_notification(text, text, text, uuid, boolean)'::regprocedure);
  if position('has_perm(''equipe'')' in d) > 0 then
    execute replace(d, 'has_perm(''equipe'')', 'has_perm(''notifs_clients'')');
  end if;
  -- la page des notifications affiche le nombre d'appareils qui acceptent les alertes
  d := pg_get_functiondef('public.device_stats()'::regprocedure);
  if position('has_perm(''tb_installations'')' in d) > 0 then
    execute replace(d, 'has_perm(''tb_installations'')', 'has_any_perm(array[''tb_installations'', ''notifs_clients''])');
  end if;
end $$;

-- ---------------------------------------------------------------- rapports : lecture des prix d'achat
drop policy if exists couts_lecture_analyses on public.product_costs;
create policy couts_lecture_analyses on public.product_costs for select to authenticated using (public.has_perm('analyses'));
