-- ════════════════════════════════════════════════════════════════════════════════════════════════
-- Billets PDF de l'espace « Mes voyages » — ÉTAPE ULTÉRIEURE, NON DÉPLOYÉE.
-- Pour l'activer : copier ce fichier dans supabase/migrations/ avec un horodatage postérieur à la migration
-- principale, déployer les fonctions de supabase/billets/functions, puis brancher l'interface
-- (src/mes-voyages/billets). Voir supabase/billets/README.md.
-- ════════════════════════════════════════════════════════════════════════════════════════════════

insert into mes_voyages.settings (key, value) values
  ('max_documents_per_trip',       30),
  ('max_documents_per_user',      300),
  ('max_storage_bytes_per_user',  262144000),   -- 250 Mo
  ('max_pdf_bytes',               10485760),    -- 10 Mo (doit rester ≤ file_size_limit du bucket)
  ('max_uploads_per_hour',         40);

-- ═══ Documents (billets PDF) ════════════════════════════════════════════════════════════════════
create table public.user_documents (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null,
  trip_id            uuid not null,
  trip_leg_id        uuid,
  -- chemin interne généré : <user_id>/<trip_id>/<uuid>.pdf (jamais le nom fourni par l'utilisateur)
  storage_path       text not null unique check (storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.pdf$'),
  original_filename  text not null check (char_length(original_filename) between 1 and 200),
  label              text check (char_length(label) <= 120),
  mime_type          text not null default 'application/pdf' check (mime_type = 'application/pdf'),
  size_bytes         bigint not null check (size_bytes > 0),
  sha256             text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  -- pending : ligne réservée, fichier en cours d'envoi · ready : consultable · quarantined : refusé par
  -- un contrôle ultérieur (antivirus), jamais servi
  upload_status      text not null default 'pending' check (upload_status in ('pending', 'ready', 'quarantined')),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint documents_trip_fk foreign key (trip_id, user_id) references public.user_trips (id, user_id) on delete cascade,
  -- l'étape doit appartenir au même voyage et au même compte ; sa suppression détache le document
  constraint documents_leg_fk foreign key (trip_leg_id, trip_id, user_id)
    references public.user_trip_legs (id, trip_id, user_id) on delete set null (trip_leg_id),
  constraint documents_path_owner check (split_part(storage_path, '/', 1) = user_id::text
                                         and split_part(storage_path, '/', 2) = trip_id::text),
  constraint documents_trip_sha_key unique (trip_id, sha256)
);
create index documents_trip_idx on public.user_documents (trip_id, created_at);
create index documents_user_idx on public.user_documents (user_id, created_at);

-- ═══ File de suppression des fichiers ═══════════════════════════════════════════════════════════
-- Le stockage ne se supprime pas en SQL : la base note les fichiers à effacer, tickets-purge les efface.
create table mes_voyages.storage_deletion_queue (
  id            bigint generated always as identity primary key,
  bucket_id     text not null default 'tickets',
  storage_path  text not null,
  user_id       uuid,
  queued_at     timestamptz not null default now(),
  attempts      integer not null default 0,
  last_error    text,
  unique (bucket_id, storage_path)
);

create function mes_voyages.queue_document_file_deletion() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into mes_voyages.storage_deletion_queue (storage_path, user_id)
  values (old.storage_path, old.user_id)
  on conflict (bucket_id, storage_path) do nothing;
  return old;
end $$;

create trigger documents_queue_file_deletion
  after delete on public.user_documents
  for each row execute function mes_voyages.queue_document_file_deletion();


create trigger documents_touch before update on public.user_documents
  for each row execute function mes_voyages.touch_updated_at();

-- ─── Quotas des documents ───────────────────────────────────────────────────────────────────────
create function mes_voyages.enforce_document_quota() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  n bigint;
begin
  select count(*) into n from public.user_documents where trip_id = new.trip_id;
  if n >= mes_voyages.setting('max_documents_per_trip') then
    raise exception 'quota_exceeded: documents_per_trip' using errcode = 'P0001';
  end if;
  select count(*) into n from public.user_documents where user_id = new.user_id;
  if n >= mes_voyages.setting('max_documents_per_user') then
    raise exception 'quota_exceeded: documents_per_user' using errcode = 'P0001';
  end if;
  select coalesce(sum(size_bytes), 0) + new.size_bytes into n from public.user_documents where user_id = new.user_id;
  if n > mes_voyages.setting('max_storage_bytes_per_user') then
    raise exception 'quota_exceeded: storage' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger documents_quota before insert on public.user_documents
  for each row execute function mes_voyages.enforce_document_quota();

-- Un document ne change jamais de propriétaire, de voyage, de fichier ni d'empreinte
create function mes_voyages.documents_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.user_id is distinct from old.user_id
     or new.trip_id is distinct from old.trip_id
     or new.storage_path is distinct from old.storage_path
     or new.sha256 is distinct from old.sha256
     or new.size_bytes is distinct from old.size_bytes then
    raise exception 'documents: champs non modifiables' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger documents_immutable before update on public.user_documents
  for each row execute function mes_voyages.documents_immutable();


-- ─── Droits et RLS ──────────────────────────────────────────────────────────────────────────────
alter table public.user_documents enable row level security;
alter table mes_voyages.storage_deletion_queue enable row level security;

revoke all on public.user_documents from anon, authenticated;
-- documents : lecture et suppression ; seules l'étiquette et le trajet de rattachement sont modifiables
grant select, delete on public.user_documents to authenticated;
grant update (label, trip_leg_id) on public.user_documents to authenticated;

create policy "documents: lecture propriétaire" on public.user_documents
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy "documents: modification propriétaire" on public.user_documents
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "documents: suppression propriétaire" on public.user_documents
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- ═══ Stockage privé des billets ═════════════════════════════════════════════════════════════════
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tickets', 'tickets', false, 10485760, array['application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Lecture : le propriétaire seulement, et seulement un document contrôlé (ready).
-- Aucune politique d'écriture : l'envoi passe par tickets-upload, la suppression par tickets-purge.
create policy "tickets: lecture du propriétaire" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'tickets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.user_documents d
      where d.storage_path = storage.objects.name
        and d.user_id = (select auth.uid())
        and d.upload_status = 'ready'
    )
  );

-- ═══ Fonctions réservées aux fonctions serveur (clé service) ════════════════════════════════════
-- Prend un lot de fichiers à effacer (verrou pour éviter deux purges concurrentes sur les mêmes lignes)
create function public.claim_storage_deletions(p_user_id uuid default null, p_limit integer default 100)
returns table (id bigint, bucket_id text, storage_path text)
language sql security definer set search_path = '' as $$
  update mes_voyages.storage_deletion_queue q
     set attempts = q.attempts + 1
   where q.id in (
     select q2.id from mes_voyages.storage_deletion_queue q2
      where (p_user_id is null or q2.user_id = p_user_id)
        and q2.attempts < 20
      order by q2.queued_at
      limit least(greatest(p_limit, 1), 1000)
      for update skip locked
   )
  returning q.id, q.bucket_id, q.storage_path
$$;

create function public.complete_storage_deletions(p_ids bigint[])
returns void language sql security definer set search_path = '' as $$
  delete from mes_voyages.storage_deletion_queue where id = any (p_ids)
$$;

create function public.fail_storage_deletion(p_id bigint, p_error text)
returns void language sql security definer set search_path = '' as $$
  update mes_voyages.storage_deletion_queue set last_error = left(p_error, 500) where id = p_id
$$;

-- Fichiers du bucket sans document correspondant (envoi interrompu), plus vieux que p_min_age
create function public.find_orphan_ticket_objects(p_min_age interval default interval '1 hour', p_limit integer default 500)
returns table (storage_path text)
language sql stable security definer set search_path = '' as $$
  select o.name
    from storage.objects o
   where o.bucket_id = 'tickets'
     and o.created_at < now() - p_min_age
     and not exists (select 1 from public.user_documents d where d.storage_path = o.name)
     and not exists (select 1 from mes_voyages.storage_deletion_queue q where q.storage_path = o.name)
   limit least(greatest(p_limit, 1), 5000)
$$;

-- Lignes restées « pending » (fonction interrompue) : supprimées, ce qui met leur fichier en file
create function public.expire_pending_documents(p_min_age interval default interval '1 hour')
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  delete from public.user_documents where upload_status = 'pending' and created_at < now() - p_min_age;
  get diagnostics n = row_count;
  return n;
end $$;

-- Nombre d'envois de ce compte sur la dernière heure (limitation du débit)
create function public.recent_upload_count(p_user_id uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from public.user_documents where user_id = p_user_id and created_at > now() - interval '1 hour'
$$;

create function public.upload_limits()
returns table (max_pdf_bytes bigint, max_uploads_per_hour bigint)
language sql stable security definer set search_path = '' as $$
  select mes_voyages.setting('max_pdf_bytes'), mes_voyages.setting('max_uploads_per_hour')
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.claim_storage_deletions(uuid, integer)',
    'public.complete_storage_deletions(bigint[])',
    'public.fail_storage_deletion(bigint, text)',
    'public.find_orphan_ticket_objects(interval, integer)',
    'public.expire_pending_documents(interval)',
    'public.recent_upload_count(uuid)',
    'public.upload_limits()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

revoke all on all functions in schema mes_voyages from public, anon, authenticated;
