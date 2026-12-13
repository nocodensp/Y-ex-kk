-- Yéex Ñàkk — v1.5 : blocs du tableau de bord pour le livreur et le téléconseiller.
--   Livreur        : tb_mes_livraisons, tb_mon_argent, tb_mes_gains (uniquement SES commandes)
--   Téléconseiller : tb_file_appels, tb_mes_appels, tb_mes_ventes
-- La lecture des commandes ne dépend plus de « tableau_de_bord » : seuls les blocs qui
-- montrent toute la boutique (ou les droits Commandes / Appels) ouvrent toutes les commandes.
-- Un livreur avec son tableau de bord ne voit donc que ses propres colis.

create or replace function public.all_permissions() returns text[]
language sql immutable as $$
  select array['tableau_de_bord',
               'tb_activite', 'tb_argent', 'tb_ventes', 'tb_audience', 'tb_paiements', 'tb_sources', 'tb_stock',
               'tb_mes_livraisons', 'tb_mon_argent', 'tb_mes_gains',
               'tb_file_appels', 'tb_mes_appels', 'tb_mes_ventes',
               'commandes', 'appels', 'livraison', 'produits', 'zones', 'equipe']
$$;

create or replace function public.role_default_permissions(p_role public.user_role) returns text[]
language sql immutable as $$
  select case p_role
    when 'admin' then array['tableau_de_bord', 'tb_activite', 'tb_argent', 'tb_ventes', 'tb_audience',
                            'tb_paiements', 'tb_sources', 'tb_stock', 'commandes', 'appels', 'produits', 'zones']
    when 'agent' then array['appels', 'tableau_de_bord', 'tb_file_appels', 'tb_mes_appels', 'tb_mes_ventes']
    when 'livreur' then array['livraison', 'tableau_de_bord', 'tb_mes_livraisons', 'tb_mon_argent', 'tb_mes_gains']
  end
$$;

create or replace function public.has_any_perm(p text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                  where id = auth.uid() and active
                    and (is_owner or (approved_at is not null and permissions && p)))
$$;

drop policy if exists orders_lecture on public.orders;
create policy orders_lecture on public.orders for select
  using (
    public.has_any_perm(array['commandes', 'appels', 'tb_activite', 'tb_argent', 'tb_ventes', 'tb_paiements', 'tb_sources'])
    or (driver_id = auth.uid() and public.has_any_perm(array['livraison']))
    or (agent_id = auth.uid() and public.has_any_perm(array['tableau_de_bord']))
  );

-- Les membres déjà en place reçoivent les blocs de leur métier (leurs propres chiffres seulement)
update public.profiles
   set permissions = array(select distinct x from unnest(permissions ||
         array['tableau_de_bord', 'tb_mes_livraisons', 'tb_mon_argent', 'tb_mes_gains']) x)
 where not is_owner and role = 'livreur' and 'livraison' = any (permissions);
update public.profiles
   set permissions = array(select distinct x from unnest(permissions ||
         array['tableau_de_bord', 'tb_file_appels', 'tb_mes_appels', 'tb_mes_ventes']) x)
 where not is_owner and role = 'agent' and 'appels' = any (permissions);
