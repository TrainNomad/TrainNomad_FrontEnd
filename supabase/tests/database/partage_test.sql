-- Tests du partage d'un voyage en lecture seule.  Lancer : supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(11);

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

select pg_temp.as_user('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
insert into user_trips (id, title, start_date, notes, pass_price_amount)
  values ('11111111-1111-4111-8111-111111111111', 'Paris → Milan', '2027-01-15', 'Code de la porte : 1234', 335);
insert into user_trip_legs (trip_id, origin_name, destination_name, departure_local, price_amount, price_kind, notes)
  values ('11111111-1111-4111-8111-111111111111', 'Paris', 'Milan', '2027-01-15T06:27', 89.5, 'paid', 'Voiture 12');

select is(get_shared_trip('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef'), null, 'sans partage activé, aucun voyage n''est lisible');
select throws_ok(
  $$ update user_trips set share_token = 'court' where id = '11111111-1111-4111-8111-111111111111' $$,
  '23514', null, 'un jeton trop court est refusé');
select lives_ok(
  $$ update user_trips set share_token = 'Tok3n_partage-0123456789abcdefghij' where id = '11111111-1111-4111-8111-111111111111' $$,
  'le propriétaire active le partage');

-- B ne peut ni lire la table ni poser de jeton sur le voyage de A
select pg_temp.as_user('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
update user_trips set share_token = 'Jeton_de_B-0123456789abcdefghijklm' where id = '11111111-1111-4111-8111-111111111111';
select is((select count(*) from user_trips)::int, 0, 'B ne lit toujours pas le voyage de A dans la table');

-- Visiteur sans compte, avec le lien
select pg_temp.as_admin();
select is((select share_token from user_trips where id = '11111111-1111-4111-8111-111111111111'),
          'Tok3n_partage-0123456789abcdefghij', 'B n''a pas pu remplacer le jeton de A');
set local role anon;
select is(get_shared_trip('Tok3n_partage-0123456789abcdefghij')->>'title', 'Paris → Milan', 'avec le lien, le voyage est lisible sans compte');
select is(jsonb_array_length(get_shared_trip('Tok3n_partage-0123456789abcdefghij')->'legs'), 1, 'avec le lien, les trajets sont lisibles');
select ok(
  (get_shared_trip('Tok3n_partage-0123456789abcdefghij')::text !~ '(1234|Voiture 12|89\.5|335|aaaaaaaa)'),
  'ni notes, ni prix, ni pass, ni identifiant du propriétaire dans le partage');
select is(get_shared_trip('Tok3n_partage-0123456789abcdefghijX'), null, 'un autre jeton ne donne rien');
select throws_ok($$ select * from user_trips $$, '42501', null, 'la table reste fermée aux visiteurs');

-- Désactivation
select pg_temp.as_user('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
update user_trips set share_token = null where id = '11111111-1111-4111-8111-111111111111';
select pg_temp.as_admin();
set local role anon;
select is(get_shared_trip('Tok3n_partage-0123456789abcdefghij'), null, 'lien désactivé : plus rien n''est lisible');

select * from finish();
rollback;
