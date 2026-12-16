-- Adresse e-mail de contact de la boutique, affichée en bas du site et modifiable dans « Boutique ».
-- La valeur par défaut remplit la ligne existante sans passer par le contrôle des droits.
alter table public.settings add column if not exists contact_email text default 'contact@yeexnakk.com'
  check (contact_email is null or contact_email ~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$');
