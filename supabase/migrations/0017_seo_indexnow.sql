-- Yéex Ñàkk — 0017 : référencement automatique des produits (IndexNow)
-- Dès qu'un produit est publié, modifié (nom, prix, texte, photos…) ou retiré, la base prévient
-- immédiatement les moteurs de recherche compatibles IndexNow (Bing, Yahoo, DuckDuckGo, Yandex, Seznam, Naver).
-- Google, lui, lit le plan du site https://yeexnakk.com/sitemap.xml, mis à jour en direct.
-- La clé IndexNow est publique par nature : elle est aussi publiée dans https://yeexnakk.com/46ec87989e366419b25cbda3a428452b.txt
-- Les mouvements de stock (commandes) ne déclenchent rien, pour ne pas envoyer d'appel à chaque vente.

create or replace function public.seo_indexnow_ping()
returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  was_public boolean := tg_op = 'UPDATE' and old.active and old.archived_at is null;
  is_public  boolean := new.active and new.archived_at is null;
  urls text[] := array[]::text[];
begin
  if not (was_public or is_public) then return new; end if;
  if tg_op = 'UPDATE' and was_public = is_public
     and new.slug is not distinct from old.slug and new.name is not distinct from old.name
     and new.price is not distinct from old.price and new.old_price is not distinct from old.old_price
     and new.description is not distinct from old.description and new.usage_notes is not distinct from old.usage_notes
     and new.photos is not distinct from old.photos and new.category is not distinct from old.category
     and new.availability is not distinct from old.availability and new.flash_ends_at is not distinct from old.flash_ends_at then
    return new;
  end if;
  urls := array['https://yeexnakk.com/p/' || new.slug, 'https://yeexnakk.com/'];
  if tg_op = 'UPDATE' and old.slug is distinct from new.slug then urls := urls || ('https://yeexnakk.com/p/' || old.slug); end if;
  begin
    perform net.http_post(
      url := 'https://api.indexnow.org/indexnow',
      body := jsonb_build_object('host', 'yeexnakk.com', 'key', '46ec87989e366419b25cbda3a428452b',
        'keyLocation', 'https://yeexnakk.com/46ec87989e366419b25cbda3a428452b.txt', 'urlList', to_jsonb(urls)),
      headers := '{"Content-Type": "application/json; charset=utf-8"}'::jsonb
    );
  exception when others then
    raise warning 'IndexNow : %', sqlerrm; -- un souci de réseau ne doit jamais bloquer l'enregistrement du produit
  end;
  return new;
end $$;
revoke execute on function public.seo_indexnow_ping() from public;

drop trigger if exists trg_seo_indexnow on public.products;
create trigger trg_seo_indexnow
  after insert or update on public.products
  for each row execute function public.seo_indexnow_ping();
