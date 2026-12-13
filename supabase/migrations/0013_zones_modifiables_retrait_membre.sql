-- Yéex Ñàkk — v1.7
--  1. Zones : modifiables (et supprimables si jamais utilisées) par toute personne ayant le droit « Zones »,
--     plus seulement par le rôle administrateur.
--  2. Équipe : « Supprimer ce membre » retire tout accès d'un coup :
--     droits vidés, compte bloqué, déconnecté de tous ses appareils, notifications coupées.
--     Son nom reste sur l'historique des commandes. Le propriétaire ne peut jamais être retiré.
--     « Réintégrer » le remet en attente de validation.

drop policy if exists zones_admin on public.zones;
create policy zones_admin on public.zones for all
  using (public.has_perm('zones')) with check (public.has_perm('zones'));

alter table public.profiles add column if not exists removed_at timestamptz;

create or replace function public.remove_member(p_member uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
declare m public.profiles;
begin
  if not public.has_perm('equipe') then raise exception 'ACCES_REFUSE'; end if;
  if p_member = auth.uid() then raise exception 'ACCES_REFUSE'; end if;
  select * into m from public.profiles where id = p_member for update;
  if not found then raise exception 'MEMBRE_INTROUVABLE'; end if;
  if m.is_owner then raise exception 'PROPRIETAIRE_PROTEGE'; end if;
  -- seul le propriétaire peut retirer quelqu'un qui gère lui-même l'équipe
  if 'equipe' = any (m.permissions) and not exists (select 1 from public.profiles where id = auth.uid() and is_owner) then
    raise exception 'ACCES_REFUSE';
  end if;

  update public.profiles set active = false, permissions = '{}', zone_ids = '{}', removed_at = now() where id = p_member;
  -- les livraisons pas encore faites reviennent à l'attribution
  update public.orders set driver_id = null where driver_id = p_member and status in ('confirmee', 'en_route');
  delete from public.push_subscriptions where user_id = p_member;
  -- compte bloqué et déconnecté partout, tout de suite
  update auth.users set banned_until = now() + interval '100 years' where id = p_member;
  delete from auth.sessions where user_id = p_member;
  delete from auth.refresh_tokens where user_id = p_member::text;
end $$;
revoke execute on function public.remove_member(uuid) from public, anon;
grant execute on function public.remove_member(uuid) to authenticated;

create or replace function public.restore_member(p_member uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.has_perm('equipe') then raise exception 'ACCES_REFUSE'; end if;
  update public.profiles set removed_at = null, active = true, approved_at = null
   where id = p_member and not is_owner and removed_at is not null;
  if not found then raise exception 'MEMBRE_INTROUVABLE'; end if;
  update auth.users set banned_until = null where id = p_member;
end $$;
revoke execute on function public.restore_member(uuid) from public, anon;
grant execute on function public.restore_member(uuid) to authenticated;
