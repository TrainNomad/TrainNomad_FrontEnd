// Test de bout en bout de l'espace « Mes voyages » sur le projet Supabase en ligne :
//   connexion → enregistrement d'un trajet → consultation sur un autre appareil → actualisation → suppression,
//   et isolation entre deux comptes.
//
// Deux comptes de test sont créés (clé secrète, côté administrateur) puis supprimés à la fin, même en cas d'échec.
// Toutes les opérations des utilisateurs passent par la clé publique et leur session, comme dans le navigateur.
//
// Lancer :  node --env-file=.env --env-file=.env.e2e.local scripts/e2e-mes-voyages.mjs
//   .env            VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY
//   .env.e2e.local  SUPABASE_SECRET_KEY=sb_secret_…   (ignoré par git ; ne jamais le committer)
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const URL = process.env.VITE_SUPABASE_URL;
const PUBLISHABLE = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const SECRET = process.env.SUPABASE_SECRET_KEY;
const API = (process.env.VITE_API_URL || 'https://api.trainnomad.eu').replace(/\/+$/, '');
if (!URL || !PUBLISHABLE || !SECRET) {
  console.error('Variables manquantes : VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY (.env), SUPABASE_SECRET_KEY (.env.e2e.local)');
  process.exit(2);
}

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL, SECRET, opts);
let failures = 0;
const ok = (cond, label, detail = '') => {
  console.log(`${cond ? '✓' : '✗'} ${label}${!cond && detail ? `\n    ${detail}` : ''}`);
  if (!cond) failures++;
};

/** Même sélection que la liste « Mes voyages » du front (src/mes-voyages/lib/api.ts) */
const LEG_SUMMARY =
  'id, position, origin_name, destination_name, departure_local, arrival_local, scheduled_departure_at, scheduled_arrival_at, source, source_fetched_at, transfers:itinerary_snapshot->transfers';

async function newUser(tag) {
  const email = `e2e-mes-voyages-${tag}-${randomBytes(4).toString('hex')}@example.com`;
  const password = randomBytes(18).toString('base64url');
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(`création du compte ${tag} : ${error.message}`);
  return { id: data.user.id, email, password };
}

/** Un « appareil » : client avec la clé publique et sa propre session */
async function device(user) {
  const client = createClient(URL, PUBLISHABLE, opts);
  const { error } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
  if (error) throw new Error(`connexion ${user.email} : ${error.message}`);
  return client;
}

async function search(from, to, date) {
  const q = new URLSearchParams({ from, to, date, time: '02:00', limit: '10' });
  const res = await fetch(`${API}/search?${q}`);
  if (!res.ok) throw new Error(`API ${res.status}`);
  return res.json();
}

const signature = (j) => j.legs.filter((l) => l.type === 'train').map((t) => `${t.train_type} ${t.train_number}`.trim()).join(' / ');

function legFields(journey, fetchedAt) {
  const trains = journey.legs.filter((l) => l.type === 'train');
  return {
    origin_name: journey.from.name,
    destination_name: journey.to.name,
    scheduled_departure_at: journey.departure,
    scheduled_arrival_at: journey.arrival,
    departure_local: journey.departure,
    arrival_local: journey.arrival,
    operator_name: [...new Set(trains.map((t) => t.operator_name))].join(' + ').slice(0, 120) || null,
    train_number: signature(journey).slice(0, 40) || null,
    source: 'search',
    source_fetched_at: fetchedAt,
    itinerary_snapshot: journey,
  };
}

const users = [];
try {
  const a = await newUser('a');
  const b = await newUser('b');
  users.push(a, b);
  ok(true, 'deux comptes de test créés');

  // ─── Connexion ────────────────────────────────────────────────────────────────────────────────
  const phone = await device(a);
  ok(true, 'connexion du compte A (appareil 1)');

  // ─── Trajet trouvé dans le moteur ─────────────────────────────────────────────────────────────
  const date = new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10);
  let found;
  try {
    found = await search('city:Q90', 'city:Q456', date); // Paris → Lyon
  } catch (err) {
    console.log(`  (API de recherche indisponible : ${err.message} ; trajet de démonstration utilisé)`);
  }
  const journey =
    found?.journeys?.find((j) => j.departure.slice(0, 10) === date) ??
    {
      id: 'demo', departure: `${date}T07:00:00+01:00`, arrival: `${date}T09:00:00+01:00`, duration_min: 120, transfers: 0,
      from: { id: 'station:demo1', name: 'Paris Gare de Lyon' }, to: { id: 'station:demo2', name: 'Lyon Part-Dieu' },
      operators: ['SNCF'], train_types: ['TGV INOUI'],
      legs: [{ type: 'train', train_type: 'TGV INOUI', train_number: '6601', operator_name: 'SNCF Voyageurs',
               departure: `${date}T07:00:00+01:00`, arrival: `${date}T09:00:00+01:00`, from: {}, to: {}, stops: [] }],
    };
  const capturedAt = new Date(Date.now() - 3600_000).toISOString();

  // ─── Enregistrement (comme « Enregistrer ce trajet ») ─────────────────────────────────────────
  const { data: trip, error: tripErr } = await phone
    .from('user_trips')
    .insert({ title: `${journey.from.name} → ${journey.to.name}`, start_date: date })
    .select()
    .single();
  ok(!tripErr && trip?.user_id === a.id, 'enregistrement : voyage créé pour A', tripErr?.message);
  const { data: leg, error: legErr } = await phone
    .from('user_trip_legs')
    .insert({
      trip_id: trip.id, position: 0, network: 'europe', origin_id: 'city:Q90', destination_id: 'city:Q456',
      ...legFields(journey, capturedAt),
      search_params: { departure: 'city:Q90', departure_name: 'Paris', arrival: 'city:Q456', arrival_name: 'Lyon', date, departure_time: '02:00' },
    })
    .select()
    .single();
  ok(!legErr && leg, 'enregistrement : trajet, horaires, identifiants et photographie', legErr?.message);

  const { data: search1, error: searchErr } = await phone
    .from('user_saved_searches')
    .insert({ origin_id: 'city:Q90', origin_name: 'Paris', destination_id: 'city:Q456', destination_name: 'Lyon', travel_date: date, filters: { max_transfers: '0' } })
    .select()
    .single();
  ok(!searchErr && search1?.filters?.max_transfers === '0', 'recherche sauvegardée avec ses filtres', searchErr?.message);

  // ─── Consultation sur un autre appareil ───────────────────────────────────────────────────────
  const laptop = await device(a);
  const { data: list, error: listErr } = await laptop
    .from('user_trips')
    .select(`*, user_trip_legs!trip_legs_trip_fk(${LEG_SUMMARY})`)
    .order('start_date');
  const seen = list?.find((t) => t.id === trip.id);
  ok(!listErr && seen?.user_trip_legs?.length === 1, 'autre appareil : le trajet enregistré est retrouvé', listErr?.message);
  ok(seen && Date.parse(seen.user_trip_legs[0].source_fetched_at) === Date.parse(capturedAt), 'autre appareil : date de capture conservée');
  ok(seen?.user_trip_legs[0].departure_local === journey.departure, 'autre appareil : heure locale de départ conservée telle quelle');
  ok(seen?.user_trip_legs[0].transfers === journey.transfers, 'autre appareil : nombre de correspondances lu dans la photographie');
  const { data: full } = await laptop.from('user_trips').select('*, user_trip_legs!trip_legs_trip_fk(*)').eq('id', trip.id).single();
  ok(signature(full.user_trip_legs[0].itinerary_snapshot) === signature(journey), 'autre appareil : trains et numéros identiques (« Voir les détails »)');
  const { data: searches } = await laptop.from('user_saved_searches').select('*');
  ok(searches?.length === 1, 'autre appareil : la recherche sauvegardée est retrouvée');

  // ─── Actualisation ────────────────────────────────────────────────────────────────────────────
  let fresh = null;
  try {
    const again = await search('city:Q90', 'city:Q456', date);
    fresh = again.journeys.filter((j) => j.departure.slice(0, 10) === date);
  } catch {
    // API indisponible : seul le remplacement confirmé est testé
  }
  if (fresh) {
    const same = fresh.find((j) => signature(j) === signature(journey));
    ok(fresh.length > 0, `actualisation : ${fresh.length} résultat(s) actuels, train enregistré ${same ? 'toujours proposé' : 'absent'}`);
  }
  const { data: untouched } = await laptop.from('user_trip_legs').select('source_fetched_at').eq('id', leg.id).single();
  ok(Date.parse(untouched.source_fetched_at) === Date.parse(capturedAt), 'actualisation : rien n\'est remplacé sans confirmation');
  const replacement = fresh?.find((j) => signature(j) !== signature(journey)) ?? journey;
  const newCapture = new Date().toISOString();
  const { data: replaced, error: replErr } = await laptop
    .from('user_trip_legs')
    .update(legFields(replacement, newCapture))
    .eq('id', leg.id)
    .select()
    .single();
  ok(!replErr && Date.parse(replaced.source_fetched_at) === Date.parse(newCapture), 'actualisation confirmée : itinéraire remplacé, nouvelle date de capture', replErr?.message);

  // ─── Isolation entre deux comptes ─────────────────────────────────────────────────────────────
  const intruder = await device(b);
  const { data: bTrips } = await intruder.from('user_trips').select('id').eq('id', trip.id);
  ok(bTrips?.length === 0, 'isolation : B ne lit pas le voyage de A, même par son identifiant');
  const { data: bLegs } = await intruder.from('user_trip_legs').select('id');
  ok(bLegs?.length === 0, 'isolation : B ne lit aucun trajet de A');
  const { data: bSearches } = await intruder.from('user_saved_searches').select('id');
  ok(bSearches?.length === 0, 'isolation : B ne lit pas les recherches de A');
  await intruder.from('user_trips').update({ title: 'piraté' }).eq('id', trip.id);
  await intruder.from('user_trip_legs').delete().eq('id', leg.id);
  await intruder.from('user_saved_searches').delete().eq('id', search1.id);
  const { error: injectErr } = await intruder.from('user_trip_legs').insert({ trip_id: trip.id, origin_name: 'x', destination_name: 'y' });
  ok(injectErr?.code === '23503', 'isolation : B ne peut pas ajouter de trajet au voyage de A', injectErr?.message);
  const { error: impersonErr } = await intruder.from('user_trips').insert({ title: 'x', start_date: date, user_id: a.id });
  ok(impersonErr?.code === '42501', 'isolation : B ne peut pas écrire au nom de A', impersonErr?.message);
  const { data: check } = await phone.from('user_trips').select('title, user_trip_legs!trip_legs_trip_fk(id)').eq('id', trip.id).single();
  const { data: checkSearch } = await phone.from('user_saved_searches').select('id').eq('id', search1.id);
  ok(check?.title !== 'piraté' && check?.user_trip_legs.length === 1 && checkSearch?.length === 1, 'isolation : les données de A sont intactes');

  const anon = createClient(URL, PUBLISHABLE, opts);
  const { data: anonRows, error: anonErr } = await anon.from('user_trips').select('id');
  ok(!!anonErr || anonRows?.length === 0, 'visiteur sans compte : aucun voyage lisible');

  // ─── Suppression ──────────────────────────────────────────────────────────────────────────────
  const { error: delLegErr } = await phone.from('user_trip_legs').delete().eq('id', leg.id);
  const { data: afterLeg } = await laptop.from('user_trip_legs').select('id').eq('id', leg.id);
  ok(!delLegErr && afterLeg?.length === 0, 'suppression du trajet, constatée sur l\'autre appareil');
  await phone.from('user_trips').delete().eq('id', trip.id);
  await phone.from('user_saved_searches').delete().eq('id', search1.id);
  const { data: afterAll } = await laptop.from('user_trips').select('id');
  ok(afterAll?.length === 0, 'suppression du voyage et de la recherche');

  // ─── Suppression du compte par l'utilisateur ──────────────────────────────────────────────────
  await intruder.from('user_trips').insert({ title: 'Voyage de B', start_date: date });
  const { error: delAccErr } = await intruder.rpc('delete_my_account');
  const { data: gone } = await admin.auth.admin.getUserById(b.id);
  const { data: stillA } = await admin.auth.admin.getUserById(a.id);
  ok(!delAccErr && !gone?.user && !!stillA?.user, 'B supprime son compte ; A n\'est pas touché', delAccErr?.message);
} catch (err) {
  failures++;
  console.error(`✗ arrêt : ${err.message}`);
} finally {
  for (const u of users) await admin.auth.admin.deleteUser(u.id).catch(() => {});
  console.log(`comptes de test supprimés (${users.length})`);
}

console.log(failures === 0 ? '\nTout est passé.' : `\n${failures} échec(s).`);
process.exit(failures === 0 ? 0 : 1);
