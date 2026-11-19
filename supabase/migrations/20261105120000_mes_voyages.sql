-- ════════════════════════════════════════════════════════════════════════════════════════════════
-- Espace personnel « Mes voyages » : trajets enregistrés, voyages (projets), recherches sauvegardées.
-- (Les billets PDF viendront plus tard : supabase/billets, non déployé.)
--
-- Principes de sécurité
--   • Chaque ligne porte user_id ; la RLS limite lecture et écriture au propriétaire (auth.uid()).
--   • La clé étrangère composite (trip_id, user_id) empêche de rattacher un trajet au voyage d'un autre
--     compte, même en forgeant les identifiants dans la requête.
--   • Aucun accès anonyme ; quotas appliqués par la base.
-- ════════════════════════════════════════════════════════════════════════════════════════════════

create schema if not exists mes_voyages;
revoke all on schema mes_voyages from public, anon, authenticated;

-- ─── Réglages (modifiables sans redéploiement) ──────────────────────────────────────────────────
create table mes_voyages.settings (
  key   text primary key,
  value bigint not null
);
insert into mes_voyages.settings (key, value) values
  ('max_trips_per_user',          500),
  ('max_legs_per_trip',            40),
  ('max_saved_searches_per_user', 200);

create function mes_voyages.setting(p_key text) returns bigint
language sql stable security definer set search_path = '' as $$
  select value from mes_voyages.settings where key = p_key
$$;

create function mes_voyages.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Identifiant de lieu de l'API TrainNomad : "city:Q90", "station:8727100"… (absent pour un trajet saisi à la main)
create domain public.user_place_id as text
  check (value ~ '^(city|station):[A-Za-z0-9_.:-]{1,80}$');

-- ═══ Recherches sauvegardées ════════════════════════════════════════════════════════════════════
-- Une intention de recherche : relancée telle quelle, avec les horaires disponibles au moment où on la rouvre.
create table public.user_saved_searches (
  id                        uuid primary key default gen_random_uuid(),
  user_id                   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  label                     text check (char_length(label) between 1 and 120),
  network                   text not null default 'europe' check (network in ('europe', 'tgvmax')),
  origin_id                 public.user_place_id not null,
  origin_name               text not null check (char_length(origin_name) between 1 and 160),
  destination_id            public.user_place_id not null,
  destination_name          text not null check (char_length(destination_name) between 1 and 160),
  travel_date               date,
  return_date               date,
  departure_time_preference time,
  -- Paramètres de l'API /search : max_transfers, train_types, long_wait (voir JourneyFilters.tsx)
  filters                   jsonb not null default '{}'::jsonb
                              check (jsonb_typeof(filters) = 'object' and pg_column_size(filters) <= 4096),
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  constraint saved_searches_dates check (return_date is null or travel_date is null or return_date >= travel_date)
);
create index saved_searches_user_idx on public.user_saved_searches (user_id, created_at desc);

-- ═══ Voyages ════════════════════════════════════════════════════════════════════════════════════
-- Conteneur des trajets enregistrés ; peut exister sans train (projet dont les horaires ne sont pas publiés).
-- « booked » est déclaratif (aucune confirmation de la compagnie).
create table public.user_trips (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 1 and 120),
  start_date  date not null,
  end_date    date,
  status      text not null default 'planned' check (status in ('planned', 'booked', 'completed', 'cancelled')),
  notes       text check (char_length(notes) <= 5000),
  -- Comparaison avec un pass Interrail (montants saisis par l'utilisateur, en euros) : prix du pass et
  -- total des réservations obligatoires à ajouter avec le pass
  pass_price_amount         numeric(10, 2) check (pass_price_amount >= 0 and pass_price_amount < 100000),
  pass_reservations_amount  numeric(10, 2) check (pass_reservations_amount >= 0 and pass_reservations_amount < 100000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint trips_dates check (end_date is null or end_date >= start_date),
  -- cible des clés étrangères composites (propriété vérifiée par la base)
  constraint trips_id_user_key unique (id, user_id)
);
create index trips_user_start_idx on public.user_trips (user_id, start_date);

-- ═══ Trajets d'un voyage ════════════════════════════════════════════════════════════════════════
-- Issu d'une recherche (photographie datée du résultat) ou saisi à la main. Aucune dépendance aux
-- identifiants de trajet de l'API, qui changent à chaque import des horaires.
create table public.user_trip_legs (
  id                      uuid primary key default gen_random_uuid(),
  trip_id                 uuid not null,
  user_id                 uuid not null default auth.uid(),
  position                integer not null default 0 check (position between 0 and 999),
  network                 text check (network in ('europe', 'tgvmax')),
  origin_id               public.user_place_id,
  origin_name             text not null check (char_length(origin_name) between 1 and 160),
  destination_id          public.user_place_id,
  destination_name        text not null check (char_length(destination_name) between 1 and 160),
  -- instants absolus ; le fuseau de chaque gare sert à les réafficher en heure locale
  scheduled_departure_at  timestamptz,
  scheduled_arrival_at    timestamptz,
  departure_timezone      text check (char_length(departure_timezone) <= 64),
  arrival_timezone        text check (char_length(arrival_timezone) <= 64),
  -- heure locale telle qu'affichée par l'API, avec son décalage ("2026-09-17T09:31:00+01:00")
  departure_local         text check (char_length(departure_local) <= 40),
  arrival_local           text check (char_length(arrival_local) <= 40),
  operator_name           text check (char_length(operator_name) <= 120),
  train_number            text check (char_length(train_number) <= 40),
  notes                   text check (char_length(notes) <= 2000),
  -- Prix du billet saisi par l'utilisateur (TrainNomad ne connaît pas les tarifs), en euros :
  -- « paid » = payé, « estimated » = estimation avant achat
  price_amount            numeric(10, 2) check (price_amount >= 0 and price_amount < 100000),
  price_kind              text check (price_kind in ('paid', 'estimated')),
  source                  text not null default 'manual' check (source in ('search', 'manual')),
  -- moment où les horaires ont été lus dans le moteur (null pour un trajet saisi à la main)
  source_fetched_at       timestamptz,
  -- paramètres pour relancer la recherche de ce trajet (gares, date, heure)
  search_params           jsonb check (search_params is null or (jsonb_typeof(search_params) = 'object' and pg_column_size(search_params) <= 4096)),
  -- photographie du trajet affiché lors de l'enregistrement (format Journey de l'API : trains, arrêts, numéros)
  itinerary_snapshot      jsonb check (itinerary_snapshot is null or (jsonb_typeof(itinerary_snapshot) = 'object' and pg_column_size(itinerary_snapshot) <= 262144)),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint trip_legs_trip_fk foreign key (trip_id, user_id) references public.user_trips (id, user_id) on delete cascade,
  constraint trip_legs_times check (scheduled_arrival_at is null or scheduled_departure_at is null or scheduled_arrival_at >= scheduled_departure_at),
  constraint trip_legs_search_source check (source <> 'search' or (source_fetched_at is not null and itinerary_snapshot is not null)),
  constraint trip_legs_id_trip_user_key unique (id, trip_id, user_id)
);
create index trip_legs_trip_idx on public.user_trip_legs (trip_id, position);
create index trip_legs_user_idx on public.user_trip_legs (user_id);

-- ─── updated_at ─────────────────────────────────────────────────────────────────────────────────
create trigger saved_searches_touch before update on public.user_saved_searches
  for each row execute function mes_voyages.touch_updated_at();
create trigger trips_touch before update on public.user_trips
  for each row execute function mes_voyages.touch_updated_at();
create trigger trip_legs_touch before update on public.user_trip_legs
  for each row execute function mes_voyages.touch_updated_at();

-- ─── Quotas (défense en profondeur : appliqués même si l'interface est contournée) ───────────────
create function mes_voyages.enforce_quota() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  n bigint;
begin
  if tg_table_name = 'user_trips' then
    select count(*) into n from public.user_trips where user_id = new.user_id;
    if n >= mes_voyages.setting('max_trips_per_user') then
      raise exception 'quota_exceeded: user_trips' using errcode = 'P0001';
    end if;
  elsif tg_table_name = 'user_saved_searches' then
    select count(*) into n from public.user_saved_searches where user_id = new.user_id;
    if n >= mes_voyages.setting('max_saved_searches_per_user') then
      raise exception 'quota_exceeded: user_saved_searches' using errcode = 'P0001';
    end if;
  elsif tg_table_name = 'user_trip_legs' then
    select count(*) into n from public.user_trip_legs where trip_id = new.trip_id;
    if n >= mes_voyages.setting('max_legs_per_trip') then
      raise exception 'quota_exceeded: user_trip_legs' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

create trigger trips_quota before insert on public.user_trips
  for each row execute function mes_voyages.enforce_quota();
create trigger saved_searches_quota before insert on public.user_saved_searches
  for each row execute function mes_voyages.enforce_quota();
create trigger trip_legs_quota before insert on public.user_trip_legs
  for each row execute function mes_voyages.enforce_quota();

-- Un trajet ne change pas de voyage ni de propriétaire
create function mes_voyages.trip_legs_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.user_id is distinct from old.user_id or new.trip_id is distinct from old.trip_id then
    raise exception 'user_trip_legs: voyage non modifiable' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trip_legs_immutable before update on public.user_trip_legs
  for each row execute function mes_voyages.trip_legs_immutable();

-- ═══ Droits et RLS ══════════════════════════════════════════════════════════════════════════════
alter table public.user_saved_searches enable row level security;
alter table public.user_trips          enable row level security;
alter table public.user_trip_legs      enable row level security;
alter table mes_voyages.settings      enable row level security;

revoke all on public.user_saved_searches, public.user_trips, public.user_trip_legs from anon;
revoke all on public.user_saved_searches, public.user_trips, public.user_trip_legs from authenticated;
grant select, insert, update, delete on public.user_saved_searches, public.user_trips, public.user_trip_legs to authenticated;

-- (select auth.uid()) : évalué une fois par requête et non par ligne (recommandation Supabase)
create policy "user_saved_searches: propriétaire" on public.user_saved_searches
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "user_trips: propriétaire" on public.user_trips
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "user_trip_legs: propriétaire" on public.user_trip_legs
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ═══ Suppression du compte ══════════════════════════════════════════════════════════════════════
-- Le compte connecté se supprime lui-même ; la cascade efface recherches, voyages et trajets.
-- (Avec les billets, la file d'effacement des fichiers sera alimentée par la cascade : supabase/billets.)
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  delete from auth.users where id = me;
end $$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

revoke all on all functions in schema mes_voyages from public, anon, authenticated;
