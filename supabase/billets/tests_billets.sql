-- Tests des billets (migration principale + migration_billets.sql). Voir README.md de ce dossier.
-- Lancer : supabase test db   (base locale : supabase start)
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(38);

-- ─── Données : deux comptes A et B ──────────────────────────────────────────────────────────────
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

-- ─── A : voyage dans deux mois, sans horaire ni billet ──────────────────────────────────────────
select pg_temp.as_user('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

select lives_ok(
  $$ insert into user_trips (id, title, start_date, end_date)
     values ('11111111-1111-4111-8111-111111111111', 'Week-end à Milan', current_date + 60, current_date + 63) $$,
  'un voyage futur se crée sans étape ni billet');
select is((select status from user_trips where id = '11111111-1111-4111-8111-111111111111'), 'planned', 'statut initial : planned');
select is((select user_id from user_trips where id = '11111111-1111-4111-8111-111111111111'),
          'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'user_id renseigné par défaut avec auth.uid()');

select lives_ok(
  $$ insert into user_trip_legs (id, trip_id, origin_name, destination_name)
     values ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111', 'Paris', 'Milan') $$,
  'étape manuelle sans identifiant de gare ni train');

select throws_ok(
  $$ insert into user_trip_legs (trip_id, origin_name, destination_name, source)
     values ('11111111-1111-4111-8111-111111111111', 'Paris', 'Milan', 'search') $$,
  '23514', null, 'une étape issue d''une recherche exige sa date de capture et sa photographie');

select lives_ok(
  $$ insert into user_saved_searches (id, origin_id, origin_name, destination_id, destination_name, travel_date,
                                 departure_time_preference, filters)
     values ('33333333-3333-4333-8333-333333333333', 'city:Q90', 'Paris', 'city:Q490', 'Milan', '2027-01-15',
             '08:00', '{"max_transfers": 1, "train_types": ["TGV INOUI", "Frecciarossa"], "long_wait": "0"}') $$,
  'recherche sauvegardée');
select is(
  (select filters from user_saved_searches where id = '33333333-3333-4333-8333-333333333333'),
  '{"max_transfers": 1, "train_types": ["TGV INOUI", "Frecciarossa"], "long_wait": "0"}'::jsonb,
  'les paramètres de la recherche sont conservés à l''identique');
select throws_ok(
  $$ insert into user_saved_searches (origin_id, origin_name, destination_id, destination_name)
     values ('javascript:alert(1)', 'x', 'city:Q1', 'y') $$,
  '23514', null, 'identifiant de lieu invalide refusé');

select throws_ok(
  $$ insert into user_documents (user_id, trip_id, storage_path, original_filename, size_bytes, sha256)
     values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111',
             'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/44444444-4444-4444-8444-444444444444.pdf',
             'billet.pdf', 100, repeat('a', 64)) $$,
  '42501', null, 'le navigateur ne peut pas créer de document directement');

-- ─── B : sa propre étape, et tentatives sur les données de A ────────────────────────────────────
select pg_temp.as_user('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
insert into user_trips (id, title, start_date) values ('55555555-5555-4555-8555-555555555555', 'Voyage de B', current_date + 10);
insert into user_trip_legs (id, trip_id, origin_name, destination_name)
  values ('66666666-6666-4666-8666-666666666666', '55555555-5555-4555-8555-555555555555', 'Lyon', 'Turin');

select is((select count(*) from user_trips)::int, 1, 'B ne voit que son voyage');
select is((select count(*) from user_trips where id = '11111111-1111-4111-8111-111111111111')::int, 0, 'B ne lit pas le voyage de A, même par son identifiant');
select is((select count(*) from user_trip_legs where trip_id = '11111111-1111-4111-8111-111111111111')::int, 0, 'B ne lit pas les étapes de A');
select is((select count(*) from user_saved_searches)::int, 0, 'B ne lit pas les recherches de A');

update user_trips set title = 'piraté' where id = '11111111-1111-4111-8111-111111111111';
delete from user_trips where id = '11111111-1111-4111-8111-111111111111';
delete from user_saved_searches where id = '33333333-3333-4333-8333-333333333333';

select throws_ok(
  $$ insert into user_trip_legs (trip_id, origin_name, destination_name)
     values ('11111111-1111-4111-8111-111111111111', 'Paris', 'Milan') $$,
  '23503', null, 'B ne peut pas ajouter une étape au voyage de A (clé composite)');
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

-- ─── Documents créés par le serveur (fonction tickets-upload) ───────────────────────────────────
select pg_temp.as_admin();
select is((select title from user_trips where id = '11111111-1111-4111-8111-111111111111'), 'Week-end à Milan', 'le voyage de A n''a pas été modifié par B');
select is((select count(*) from user_saved_searches where id = '33333333-3333-4333-8333-333333333333')::int, 1, 'la recherche de A n''a pas été supprimée par B');

insert into storage.objects (bucket_id, name) values
  ('tickets', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/77777777-7777-4777-8777-777777777777.pdf'),
  ('tickets', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/88888888-8888-4888-8888-888888888888.pdf');
insert into user_documents (id, user_id, trip_id, trip_leg_id, storage_path, original_filename, size_bytes, sha256, upload_status) values
  ('77777777-7777-4777-8777-777777777777', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111',
   '22222222-2222-4222-8222-222222222222',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/77777777-7777-4777-8777-777777777777.pdf',
   'billet-aller.pdf', 52000, repeat('a', 64), 'ready'),
  ('88888888-8888-4888-8888-888888888888', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111',
   null,
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/88888888-8888-4888-8888-888888888888.pdf',
   'billet-retour.pdf', 48000, repeat('b', 64), 'pending');

select throws_ok(
  $$ insert into user_documents (user_id, trip_id, storage_path, original_filename, size_bytes, sha256)
     values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111',
             'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/11111111-1111-4111-8111-111111111111/99999999-9999-4999-8999-999999999999.pdf',
             'x.pdf', 1, repeat('c', 64)) $$,
  '23514', null, 'le chemin du fichier doit commencer par le propriétaire et le voyage');
select throws_ok(
  $$ insert into user_documents (user_id, trip_id, storage_path, original_filename, size_bytes, sha256)
     values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111',
             'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/99999999-9999-4999-8999-999999999999.pdf',
             'copie.pdf', 52000, repeat('a', 64)) $$,
  '23505', null, 'le même billet ne peut pas être joint deux fois au même voyage');

-- ─── A : lecture de ses billets ; B : aucun accès ───────────────────────────────────────────────
select pg_temp.as_user('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select is((select count(*) from user_documents)::int, 2, 'A voit ses deux user_documents');
select is((select count(*) from storage.objects where bucket_id = 'tickets')::int, 1,
          'A ne peut télécharger que le fichier contrôlé (ready), pas celui en cours d''envoi');

select lives_ok(
  $$ update user_documents set label = 'Billet de Marie' where id = '77777777-7777-4777-8777-777777777777' $$,
  'A peut renommer son document');
select throws_ok(
  $$ update user_documents set storage_path = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/00000000-0000-4000-8000-000000000000.pdf'
     where id = '77777777-7777-4777-8777-777777777777' $$,
  '42501', null, 'A ne peut pas changer le fichier d''un document');
select throws_ok(
  $$ update user_documents set upload_status = 'ready' where id = '88888888-8888-4888-8888-888888888888' $$,
  '42501', null, 'A ne peut pas marquer lui-même un document comme contrôlé');
select throws_ok(
  $$ update user_documents set trip_leg_id = '66666666-6666-4666-8666-666666666666' where id = '77777777-7777-4777-8777-777777777777' $$,
  '23503', null, 'A ne peut pas rattacher son billet à une étape de B');

select pg_temp.as_user('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
select is((select count(*) from user_documents)::int, 0, 'B ne voit aucun document de A');
select is((select count(*) from storage.objects where bucket_id = 'tickets')::int, 0, 'B ne peut télécharger aucun fichier de A');
delete from user_documents where id = '77777777-7777-4777-8777-777777777777';

select throws_ok(
  $$ select * from claim_storage_deletions(null, 10) $$,
  '42501', null, 'les fonctions de purge sont réservées au serveur');

-- ─── Anonyme : aucun accès ──────────────────────────────────────────────────────────────────────
select pg_temp.as_admin();
set local role anon;
select throws_ok($$ select * from user_trips $$, '42501', null, 'un visiteur sans compte ne lit pas les voyages');
select pg_temp.as_admin();
select is((select count(*) from user_documents where id = '77777777-7777-4777-8777-777777777777')::int, 1, 'B n''a pas pu supprimer le document de A');

-- ─── Suppression d'une étape : le document reste, détaché ───────────────────────────────────────
select pg_temp.as_user('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
delete from user_trip_legs where id = '22222222-2222-4222-8222-222222222222';
select is((select trip_leg_id from user_documents where id = '77777777-7777-4777-8777-777777777777'), null::uuid,
          'supprimer une étape détache ses billets sans les supprimer');

-- ─── Suppression du voyage : user_documents supprimés, fichiers mis en file d'effacement ─────────────
delete from user_trips where id = '11111111-1111-4111-8111-111111111111';
select pg_temp.as_admin();
select is((select count(*) from user_documents where trip_id = '11111111-1111-4111-8111-111111111111')::int, 0,
          'supprimer un voyage supprime ses user_documents');
select is((select count(*) from mes_voyages.storage_deletion_queue where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')::int, 2,
          'les deux fichiers sont en file d''effacement');
select is((select count(*) from claim_storage_deletions('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 10))::int, 2,
          'la purge récupère les fichiers à effacer');

-- ─── Quotas ─────────────────────────────────────────────────────────────────────────────────────
update mes_voyages.settings set value = 1 where key = 'max_trips_per_user';
select pg_temp.as_user('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
select throws_ok($$ insert into user_trips (title, start_date) values ('Deuxième', current_date) $$,
                 'P0001', 'quota_exceeded: user_trips', 'quota de voyages appliqué par la base');

-- ─── Suppression du compte : toutes les données suivent ─────────────────────────────────────────
select pg_temp.as_admin();
delete from auth.users where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
select is((select count(*) from user_trips where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')::int
        + (select count(*) from user_trip_legs where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')::int, 0,
          'supprimer un compte supprime ses voyages et étapes');

select * from finish();
rollback;
