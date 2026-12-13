-- Yéex Ñàkk — 0019 : mises à jour en direct sur plus d'écrans.
-- Zones, annonces de la boutique et invitations rejoignent les commandes, produits, profils et
-- notifications de l'équipe : un changement apparaît en une seconde sur les écrans ouverts,
-- sans recharger la page. Les droits d'accès (RLS) s'appliquent aussi au temps réel.
do $$
declare t text;
begin
  foreach t in array array['zones', 'banners', 'invitations'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
