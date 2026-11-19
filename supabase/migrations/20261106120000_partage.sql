-- Partage d'un voyage en lecture seule, par lien secret.
-- À exécuter une fois dans l'éditeur SQL de Supabase, après les migrations précédentes.
--
--   • Le propriétaire active le partage en posant un jeton aléatoire (32 à 64 caractères, généré par le navigateur
--     avec un générateur cryptographique) ; il le retire ou le renouvelle quand il veut (le lien précédent cesse
--     alors de fonctionner). La RLS existante garantit que seul le propriétaire peut le modifier.
--   • Toute personne qui a le lien lit le voyage par la fonction get_shared_trip : titre, dates et trajets
--     uniquement. Ni les notes, ni les prix, ni le pass, ni l'identité du propriétaire ne sont exposés, et la table
--     elle-même reste fermée aux visiteurs.
--   • Côté site, le jeton est placé après « # » dans l'adresse : il n'est envoyé ni au serveur du site ni à la mesure
--     d'audience.

alter table public.user_trips
  add column share_token text unique check (share_token ~ '^[A-Za-z0-9_-]{32,64}$');

create function public.get_shared_trip(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'title', t.title,
    'start_date', t.start_date,
    'end_date', t.end_date,
    'legs', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', l.id,
               'position', l.position,
               'network', l.network,
               'origin_id', l.origin_id,
               'origin_name', l.origin_name,
               'destination_id', l.destination_id,
               'destination_name', l.destination_name,
               'scheduled_departure_at', l.scheduled_departure_at,
               'scheduled_arrival_at', l.scheduled_arrival_at,
               'departure_local', l.departure_local,
               'arrival_local', l.arrival_local,
               'operator_name', l.operator_name,
               'train_number', l.train_number,
               'source', l.source,
               'source_fetched_at', l.source_fetched_at,
               'search_params', l.search_params,
               'itinerary_snapshot', l.itinerary_snapshot
             ) order by l.position, l.scheduled_departure_at)
      from public.user_trip_legs l
      where l.trip_id = t.id), '[]'::jsonb)
  )
  from public.user_trips t
  where p_token ~ '^[A-Za-z0-9_-]{32,64}$'
    and t.share_token = p_token
$$;

revoke all on function public.get_shared_trip(text) from public;
grant execute on function public.get_shared_trip(text) to anon, authenticated;
