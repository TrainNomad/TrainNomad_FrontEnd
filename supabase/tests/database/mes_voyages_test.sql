-- Tests de la base « Mes voyages » : trajets enregistrés, projets, recherches, isolation des comptes,
-- suppression, quotas.  Lancer : supabase test db   (base locale : supabase start)
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(38);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a@example.test'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'b@example.test');

create function pg_temp.as_user(p_id uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.as_admin() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

-- ─── A : trajet enregistré depuis une recherche ─────────────────────────────────────────────────
select pg_temp.as_user('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

select lives_ok(
  $$ insert into user_trips (id, title, start_date) values ('11111111-1111-4111-8111-111111111111', 'Paris → Milan', '2027-01-15') $$,
  'enregistrer un trajet crée son voyage');
select lives_ok(
  $$ insert into user_trip_legs (id, trip_id, network, origin_id, origin_name, destination_id, destination_name,
                            scheduled_departure_at, scheduled_arrival_at, departure_local, arrival_local,
                            operator_name, train_number, source, source_fetched_at, search_params, itinerary_snapshot)
     values ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111', 'europe',
             'city:Q90', 'Paris Gare de Lyon', 'city:Q490', 'Milano Centrale',
             '2027-01-15T06:27:00+01:00', '2027-01-15T13:40:00+01:00',
             '2027-01-15T06:27:00+01:00', '2027-01-15T13:40:00+01:00',
             'SNCF Voyageurs', 'TGV INOUI 9241', 'search', '2026-11-05T10:00:00Z',
             '{"departure":"city:Q90","departure_name":"Paris","arrival":"city:Q490","arrival_name":"Milan","date":"2027-01-15"}',
             '{"id":"j1","departure":"2027-01-15T06:27:00+01:00","arrival":"2027-01-15T13:40:00+01:00","duration_min":433,"transfers":0,"legs":[]}') $$,
  'trajet enregistré avec horaires, identifiants, photographie et date de capture');
select is((select source_fetched_at from user_trip_legs where id = '22222222-2222-4222-8222-222222222222'),
          '2026-11-05T10:00:00Z'::timestamptz, 'la date de capture est conservée');
select is((select scheduled_departure_at from user_trip_legs where id = '22222222-2222-4222-8222-222222222222'),
          '2027-01-15T05:27:00Z'::timestamptz, 'l''heure de départ est un instant absolu (décalage local pris en compte)');
select is((select departure_local from user_trip_legs where id = '22222222-2222-4222-8222-222222222222'),
          '2027-01-15T06:27:00+01:00', 'l''heure locale affichée par l''API est conservée telle quelle');
select is((select itinerary_snapshot->>'duration_min' from user_trip_legs where id = '22222222-2222-4222-8222-222222222222'),
          '433', 'la photographie du trajet est conservée');
select throws_ok(
  $$ insert into user_trip_legs (trip_id, origin_name, destination_name, source)
     values ('11111111-1111-4111-8111-111111111111', 'Paris', 'Milan', 'search') $$,
  '23514', null, 'un trajet issu d''une recherche exige sa date de capture et sa photographie');

-- ─── Prix et budget ─────────────────────────────────────────────────────────────────────────────
select lives_ok(
  $$ update user_trip_legs set price_amount = 89.50, price_kind = 'paid' where id = '22222222-2222-4222-8222-222222222222' $$,
  'prix du billet enregistré');
select throws_ok(
  $$ update user_trip_legs set price_amount = -1 where id = '22222222-2222-4222-8222-222222222222' $$,
  '23514', null, 'prix négatif refusé');
select lives_ok(
  $$ update user_trips set pass_price_amount = 335, pass_reservations_amount = 23 where id = '11111111-1111-4111-8111-111111111111' $$,
  'prix du pass Interrail et des réservations enregistrés');

select lives_ok(
  $$ update user_trip_legs set price_amount = 74, price_currency = 'GBP' where id = '22222222-2222-4222-8222-222222222222' $$,
  'prix dans une autre devise (livres sterling)');
select throws_ok(
  $$ update user_trip_legs set price_currency = 'XYZ' where id = '22222222-2222-4222-8222-222222222222' $$,
  '23514', null, 'devise inconnue refusée');

-- ─── Projet futur sans horaire ──────────────────────────────────────────────────────────────────
select lives_ok(
  $$ insert into user_trips (id, title, start_date, end_date)
     values ('33333333-3333-4333-8333-333333333333', 'Lisbonne cet été', current_date + 60, current_date + 70) $$,
  'un voyage dans deux mois se crée sans trajet');
select lives_ok(
  $$ insert into user_trip_legs (trip_id, origin_name, destination_name, departure_local)
     values ('33333333-3333-4333-8333-333333333333', 'Paris', 'Lisbonne', (current_date + 60)::text) $$,
  'trajet saisi à la main, sans heure ni identifiant de gare');
select is((select status from user_trips where id = '33333333-3333-4333-8333-333333333333'), 'planned', 'statut initial : planned');

-- ─── Recherche sauvegardée ──────────────────────────────────────────────────────────────────────
select lives_ok(
  $$ insert into user_saved_searches (id, origin_id, origin_name, destination_id, destination_name, travel_date,
                                 departure_time_preference, filters)
     values ('44444444-4444-4444-8444-444444444444', 'city:Q90', 'Paris', 'city:Q490', 'Milan', '2027-01-15',
             '08:00', '{"max_transfers": "1", "train_types": "TGV INOUI,Frecciarossa", "long_wait": "0"}') $$,
  'recherche sauvegardée');
select is(
  (select filters from user_saved_searches where id = '44444444-4444-4444-8444-444444444444'),
  '{"max_transfers": "1", "train_types": "TGV INOUI,Frecciarossa", "long_wait": "0"}'::jsonb,
  'les paramètres de la recherche sont conservés à l''identique');
select throws_ok(
  $$ insert into user_saved_searches (origin_id, origin_name, destination_id, destination_name)
     values ('javascript:alert(1)', 'x', 'city:Q1', 'y') $$,
  '23514', null, 'identifiant de lieu invalide refusé');

-- ─── Actualisation : le trajet n'est remplacé que par une mise à jour explicite ─────────────────
select lives_ok(
  $$ update user_trip_legs set departure_local = '2027-01-15T06:31:00+01:00', scheduled_departure_at = '2027-01-15T06:31:00+01:00',
                          source_fetched_at = now()
     where id = '22222222-2222-4222-8222-222222222222' $$,
  'A peut remplacer son trajet par le résultat actualisé');

-- ─── B : isolation ──────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
insert into user_trips (id, title, start_date) values ('55555555-5555-4555-8555-555555555555', 'Voyage de B', current_date + 10);

select is((select count(*) from user_trips)::int, 1, 'B ne voit que son voyage');
select is((select count(*) from user_trips where id = '11111111-1111-4111-8111-111111111111')::int, 0, 'B ne lit pas le voyage de A, même par son identifiant');
select is((select count(*) from user_trip_legs)::int, 0, 'B ne lit aucun trajet de A');
select is((select count(*) from user_saved_searches)::int, 0, 'B ne lit pas les recherches de A');

update user_trips set title = 'piraté' where id = '11111111-1111-4111-8111-111111111111';
update user_trip_legs set origin_name = 'piraté' where id = '22222222-2222-4222-8222-222222222222';
delete from user_trip_legs where id = '22222222-2222-4222-8222-222222222222';
delete from user_trips where id = '11111111-1111-4111-8111-111111111111';
delete from user_saved_searches where id = '44444444-4444-4444-8444-444444444444';

select throws_ok(
  $$ insert into user_trip_legs (trip_id, origin_name, destination_name)
     values ('11111111-1111-4111-8111-111111111111', 'Paris', 'Milan') $$,
  '23503', null, 'B ne peut pas ajouter un trajet au voyage de A (clé composite)');
select throws_ok(
  $$ insert into user_trip_legs (trip_id, user_id, origin_name, destination_name)
     values ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Paris', 'Milan') $$,
  '42501', null, 'B ne peut pas écrire au nom de A (RLS)');
select throws_ok(
  $$ insert into user_trips (title, start_date, user_id) values ('x', current_date, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') $$,
  '42501', null, 'B ne peut pas créer un voyage au nom de A');
select throws_ok(
  $$ update user_trips set user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' where id = '55555555-5555-4555-8555-555555555555' $$,
  '42501', null, 'B ne peut pas céder son voyage à A');

select pg_temp.as_admin();
select is((select title from user_trips where id = '11111111-1111-4111-8111-111111111111'), 'Paris → Milan', 'le voyage de A est intact');
select is((select origin_name from user_trip_legs where id = '22222222-2222-4222-8222-222222222222'), 'Paris Gare de Lyon', 'le trajet de A est intact');
select is((select count(*) from user_saved_searches where id = '44444444-4444-4444-8444-444444444444')::int, 1, 'la recherche de A est intacte');

-- ─── Anonyme ────────────────────────────────────────────────────────────────────────────────────
set local role anon;
select throws_ok($$ select * from user_trips $$, '42501', null, 'un visiteur sans compte ne lit pas les voyages');
select throws_ok($$ select delete_my_account() $$, '42501', null, 'un visiteur sans compte ne peut rien supprimer');
select pg_temp.as_admin();

-- ─── Suppression d'un trajet, puis du voyage ────────────────────────────────────────────────────
select pg_temp.as_user('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
delete from user_trip_legs where id = '22222222-2222-4222-8222-222222222222';
select is((select count(*) from user_trip_legs where id = '22222222-2222-4222-8222-222222222222')::int, 0, 'A supprime son trajet');
delete from user_trips where id = '33333333-3333-4333-8333-333333333333';
select is((select count(*) from user_trip_legs where trip_id = '33333333-3333-4333-8333-333333333333')::int, 0,
          'supprimer un voyage supprime ses trajets');

-- ─── Quotas ─────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_admin();
update mes_voyages.settings set value = 1 where key = 'max_trips_per_user';
select pg_temp.as_user('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
select throws_ok($$ insert into user_trips (title, start_date) values ('Deuxième', current_date) $$,
                 'P0001', 'quota_exceeded: user_trips', 'quota de voyages appliqué par la base');

-- ─── Suppression du compte par l'utilisateur lui-même ───────────────────────────────────────────
select lives_ok($$ select delete_my_account() $$, 'B supprime son compte');
select pg_temp.as_admin();
select is((select count(*) from auth.users where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')::int
        + (select count(*) from user_trips where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')::int, 0,
          'le compte de B et ses voyages sont supprimés');
select is((select count(*) from auth.users where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')::int
        + (select count(*) from user_trips where id = '11111111-1111-4111-8111-111111111111')::int, 2,
          'le compte de A et son voyage ne sont pas touchés');

select * from finish();
rollback;
