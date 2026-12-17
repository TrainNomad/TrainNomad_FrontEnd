// Pages par liaison (/train/paris-londres/) : les trains d'une journée type entre deux villes, résumés
// (trajet le plus rapide, trains directs, premier et dernier départ, types de train).
// Module commun au navigateur et aux scripts de build (scripts/seo-pages.mjs, prerender.mjs, lancés avec
// node --experimental-strip-types) : les modules importés le sont avec leur extension .ts, et seulement s'ils
// n'importent rien eux-mêmes.
import type { Journey, SearchResponse } from '../types/api';
import { formatDuration } from './format.ts';

/** Un train d'un trajet, sans la liste de ses arrêts. */
export interface LiaisonTrain {
  type: string;
  number: string;
  operator: string;
  from: string;
  to: string;
  departure: string;
  arrival: string;
}

export interface LiaisonJourney {
  id: string;
  departure: string;
  arrival: string;
  duration_min: number;
  transfers: number;
  trains: LiaisonTrain[];
}

export interface LiaisonSummary {
  /** Durée du trajet le plus rapide de la journée */
  fastest_min: number;
  /** Nombre minimal de correspondances */
  min_transfers: number;
  /** Trajets sans correspondance dans la journée */
  direct: number;
  /** Trajets proposés dans la journée */
  count: number;
  /** Premier et dernier départ ("HH:MM") */
  first: string;
  last: string;
  /** Types de train (« Eurostar », « SNCF TGV INOUI »), des plus présents aux moins présents */
  train_types: string[];
}

/** Fichier public/liaisons/<slug>.json : la journée type d'une liaison. */
export interface LiaisonDay {
  /** Journée relevée ("AAAA-MM-JJ") */
  date: string;
  /** Date du relevé (ISO) */
  built_at: string;
  journeys: LiaisonJourney[];
  /** Trajet le plus rapide, complet (arrêts compris) : estimation du CO₂ */
  fastest: Journey | null;
}

/** Au-delà, la page recalcule la journée type dans le navigateur au lieu d'afficher le relevé du build. */
export const LIAISON_MAX_AGE_DAYS = 7;

/**
 * Journée type : le premier mardi au moins 7 jours après `from` (horaires de semaine, loin des
 * modifications de dernière minute). Format "AAAA-MM-JJ".
 */
export function typicalDay(from: Date): string {
  const d = new Date(Date.UTC(from.getFullYear(), from.getMonth(), from.getDate() + 7));
  d.setUTCDate(d.getUTCDate() + ((2 - d.getUTCDay() + 7) % 7));
  return d.toISOString().slice(0, 10);
}

/** Tous les trajets d'une journée, page après page (l'API en renvoie au plus `limit` à la fois). */
export async function fetchDay(apiUrl: string, from: string, to: string, date: string, signal?: AbortSignal): Promise<Journey[]> {
  const byId = new Map<string, Journey>();
  let time = '00:00';
  // 8 pages suffisent pour une journée (Madrid → Barcelone : 32 trajets en une page de 50)
  for (let page = 0; page < 8; page++) {
    const query = new URLSearchParams({ from, to, date, time, limit: '50' });
    const res = await fetch(`${apiUrl}/search?${query}`, { signal });
    if (!res.ok) throw new Error(`/search ${from} → ${to} : HTTP ${res.status}`);
    const data = (await res.json()) as SearchResponse;
    const before = byId.size;
    for (const j of data.journeys) if (j.departure.slice(0, 10) === date) byId.set(j.id, j);
    if (!data.next || data.next.date !== date || data.next.time <= time || byId.size === before) break;
    time = data.next.time;
  }
  // Une nuit en gare n'est pas un trajet qu'on propose comme référence
  return [...byId.values()].filter((j) => !j.long_wait).sort((a, b) => a.departure.localeCompare(b.departure));
}

export function compactJourney(j: Journey): LiaisonJourney {
  return {
    id: j.id,
    departure: j.departure,
    arrival: j.arrival,
    duration_min: j.duration_min,
    transfers: j.transfers,
    trains: j.legs.flatMap((leg) =>
      leg.type === 'train'
        ? [{
            type: leg.train_type,
            number: leg.train_number,
            operator: leg.operator,
            from: leg.from.name,
            to: leg.to.name,
            departure: leg.departure,
            arrival: leg.arrival,
          }]
        : [],
    ),
  };
}

/** La journée type complète, prête à enregistrer ou à afficher. */
export function liaisonDay(journeys: Journey[], date: string, builtAt: string): LiaisonDay {
  const fastest = journeys.reduce<Journey | null>((best, j) => (!best || j.duration_min < best.duration_min ? j : best), null);
  return { date, built_at: builtAt, journeys: journeys.map(compactJourney), fastest };
}

/** Résumé d'une journée, ou null s'il n'y a aucun trajet. */
export function summarize(journeys: LiaisonJourney[]): LiaisonSummary | null {
  if (!journeys.length) return null;
  const count = new Map<string, number>();
  for (const j of journeys) for (const t of new Set(j.trains.map((t) => t.type))) count.set(t, (count.get(t) ?? 0) + 1);
  const hhmm = (iso: string) => iso.slice(11, 16);
  const departures = journeys.map((j) => hhmm(j.departure)).sort();
  return {
    fastest_min: Math.min(...journeys.map((j) => j.duration_min)),
    min_transfers: Math.min(...journeys.map((j) => j.transfers)),
    direct: journeys.filter((j) => j.transfers === 0).length,
    count: journeys.length,
    first: departures[0],
    last: departures[departures.length - 1],
    train_types: [...count.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name),
  };
}

/** « 14 trains directs par jour », « avec une correspondance » */
export function liaisonHow(s: LiaisonSummary): string {
  if (s.direct > 1) return `${s.direct} trains directs par jour`;
  if (s.direct === 1) return '1 train direct par jour';
  return s.min_transfers === 1 ? 'avec une correspondance' : `avec ${s.min_transfers} correspondances`;
}

/**
 * Le bateau fait partie du trajet : au moins un trajet passe par un ferry et aucun train direct ne fait la liaison
 * (Paris – Dublin). Paris – Londres a aussi des trajets par Cherbourg ou Caen, mais l'Eurostar direct : pas de
 * « train et ferry » dans son titre.
 */
export function liaisonHasFerry(s: LiaisonSummary): boolean {
  return s.direct === 0 && s.train_types.some((t) => /ferr|fähre|traghetto|ferry/i.test(t));
}

/**
 * Noms de trains que les voyageurs tapent dans les recherches (« tgv paris bordeaux », « ouigo paris bordeaux ») :
 * les produits grandes lignes reconnaissables, sans le nom de la compagnie. Les trains régionaux et les types
 * peu parlants (« DB SNCF en coopération », « NS IC15 ») ne sont pas repris.
 */
const PRODUCTS: [RegExp, string][] = [
  [/TGV INOUI$/, 'TGV INOUI'],
  [/OUIGO/, 'OUIGO'],
  [/TGV Lyria$/, 'TGV Lyria'],
  [/Intercités de nuit$/i, 'Intercités de nuit'],
  [/Intercités$/, 'Intercités'],
  [/^Eurostar$/, 'Eurostar'],
  [/(^| )ICE$/, 'ICE'],
  [/Frecciarossa$/, 'Frecciarossa'],
  [/^Italo/, 'Italo'],
  [/ AVE$/, 'AVE'],
  [/ Avlo$/, 'Avlo'],
  [/Railjet( Xpress)?$/, 'Railjet'],
  [/Nightjet$/, 'Nightjet'],
  [/^European Sleeper$/, 'European Sleeper'],
  [/Alfa Pendular$/, 'Alfa Pendular'],
  [/^Lumo$/, 'Lumo'],
  [/^LNER$/, 'LNER'],
  [/^Avanti West Coast$/, 'Avanti West Coast'],
  [/^SJ Snabbtåg$/, 'SJ Snabbtåg'],
  [/^FlixTrain$/, 'FlixTrain'],
  [/^RegioJet$/, 'RegioJet'],
  [/ EuroCity$/, 'EuroCity'],
];

/**
 * Produits grandes lignes de la liaison, du plus présent au moins présent, sans doublon. Avec les trajets de la
 * journée : seulement ceux des trajets les plus simples (Paris – Londres : l'Eurostar, pas le TGV INOUI des
 * trajets par Cherbourg et le ferry).
 */
export function liaisonProducts(s: LiaisonSummary, journeys: LiaisonJourney[] = []): string[] {
  const out: string[] = [];
  const minTransfers = Math.min(...journeys.map((j) => j.transfers));
  const types = journeys.length
    ? byFrequency(journeys.filter((j) => j.transfers === minTransfers).flatMap((j) => j.trains.map((t) => t.type)))
    : s.train_types;
  for (const type of types) {
    const label = PRODUCTS.find(([re]) => re.test(type))?.[1];
    if (label && !out.includes(label)) out.push(label);
  }
  return out;
}

/** Au-delà, Google coupe le titre (le suffixe « · TrainNomad.eu » s'ajoute encore derrière). */
const TITLE_MAX = 70;

/**
 * Titre de la page d'une liaison, avec les mots des recherches : « train paris bordeaux », « temps de trajet »,
 * « horaires » et les noms de trains (« tgv », « ouigo »). Trop long : un nom de train en moins, puis aucun.
 * Avec une traversée en ferry : « … en train et ferry » (« paris dublin en train », « … train bateau »).
 */
export function liaisonTitle(from: string, to: string, s: LiaisonSummary, journeys?: LiaisonJourney[]): string {
  if (liaisonHasFerry(s)) return `${from} ${to} en train et ferry : temps de trajet, horaires`;
  const base = `Train ${from} ${to} : temps de trajet, horaires`;
  const products = liaisonProducts(s, journeys);
  for (const n of [2, 1]) {
    if (products.length < 1) break;
    const title = `${base}, ${listFr(products.slice(0, n))}`;
    if (title.length <= TITLE_MAX) return title;
  }
  return `${base}, ${s.direct > 0 ? 'trains directs' : 'correspondances'}`;
}

/** Description de la page d'une liaison (balise meta et page générée pour les moteurs de recherche). */
export function liaisonDescription(from: string, to: string, s: LiaisonSummary, journeys?: LiaisonJourney[]): string {
  const products = liaisonProducts(s, journeys).slice(0, 3);
  return (
    `${from} – ${to} en train${liaisonHasFerry(s) ? ' (avec une traversée en ferry)' : ''} : ` +
    `${formatDuration(s.fastest_min)} au plus rapide, ${liaisonHow(s)}, ` +
    `premier départ à ${s.first.replace(':', 'h')}. ` +
    (products.length ? `${listFr(products)}. ` : '') +
    'Horaires, gares et où acheter son billet.'
  );
}

/** "Saint-Malo" -> "saint-malo", "Édimbourg" -> "edimbourg" */
export function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export interface LiaisonQA {
  q: string;
  a: string;
}

/** Gares rangées de la plus fréquente à la moins fréquente. */
function byFrequency(names: string[]): string[] {
  const count = new Map<string, number>();
  for (const n of names) count.set(n, (count.get(n) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
}

const listFr = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`);
const hFr = (iso: string) => iso.slice(11, 16).replace(':', 'h');

/**
 * Questions fréquentes d'une liaison, rédigées à partir de la journée type (page de l'application, page générée
 * pour les moteurs de recherche et données structurées FAQPage). Sans relevé, seulement les questions du résumé.
 */
export function liaisonFaq(from: string, to: string, s: LiaisonSummary, journeys: LiaisonJourney[] = []): LiaisonQA[] {
  const faq: LiaisonQA[] = [];
  faq.push({
    q: `Combien de temps dure le trajet en train de ${from} à ${to} ?`,
    a: `Le trajet le plus rapide dure ${formatDuration(s.fastest_min)}. Sur une journée de semaine type, ${s.count} trajet${s.count > 1 ? 's sont proposés' : ' est proposé'} entre ${from} et ${to}.`,
  });

  const transfers = byFrequency(journeys.filter((j) => j.transfers > 0).flatMap((j) => j.trains.slice(0, -1).map((t) => t.to)));
  faq.push({
    q: `Y a-t-il un train direct entre ${from} et ${to} ?`,
    a:
      s.direct > 0
        ? `Oui, ${s.direct === 1 ? 'un train direct circule' : `${s.direct} trains directs circulent`} chaque jour de semaine, sans changement.`
        : `Non, il faut au moins ${s.min_transfers === 1 ? 'une correspondance' : `${s.min_transfers} correspondances`}` +
          (transfers.length ? `, le plus souvent à ${listFr(transfers.slice(0, 2))}.` : '.'),
  });

  // Traversée en bateau : ports et compagnies tirés des trajets relevés (« paris dublin train bateau »)
  const ferryLegs = journeys.flatMap((j) => j.trains.filter((t) => /ferr|fähre|traghetto/i.test(t.type)));
  if (ferryLegs.length) {
    const crossings = byFrequency(ferryLegs.map((t) => `${t.from} → ${t.to}`));
    const companies = byFrequency(ferryLegs.map((t) => t.type).filter((t) => !/^ferry$/i.test(t)));
    faq.push({
      q: `Peut-on aller de ${from} à ${to} en train et bateau ?`,
      a:
        `Oui, le trajet combine le train et une traversée en ferry : ${listFr(crossings.slice(0, 3))}` +
        (companies.length ? ` (${listFr(companies.slice(0, 3))})` : '') +
        '.',
    });
  }

  faq.push({
    q: `À quelle heure part le premier train de ${from} pour ${to} ?`,
    a: `Le premier départ est à ${s.first.replace(':', 'h')} et le dernier à ${s.last.replace(':', 'h')}, d'après les horaires d'une journée de semaine type.`,
  });

  if (journeys.length) {
    const departures = byFrequency(journeys.map((j) => j.trains[0]?.from).filter(Boolean));
    const arrivals = byFrequency(journeys.map((j) => j.trains[j.trains.length - 1]?.to).filter(Boolean));
    faq.push({
      q: `De quelle gare partent les trains pour ${to} ?`,
      a: `Les trains partent de ${listFr(departures.slice(0, 3))} et arrivent à ${listFr(arrivals.slice(0, 3))}.`,
    });
  }

  faq.push({
    q: `Quels trains relient ${from} et ${to} ?`,
    a: `${listFr(s.train_types.slice(0, 5))}.`,
  });

  // Recherches « billet de train paris londres », « prix », « pas cher » : TrainNomad ne vend pas de billets et
  // n'a pas les prix. Réponses sans chiffre, avec ce qu'on sait (les trains les plus fréquents de la liaison).
  const sellers = s.train_types.filter((t) => !/ferr|fähre|traghetto|bus|car\b/i.test(t)).slice(0, 3);
  faq.push({
    q: `Où acheter un billet de train ${from} ${to} ?`,
    a:
      `TrainNomad ne vend pas de billets. Le billet s'achète auprès des compagnies qui font circuler les trains` +
      (sellers.length ? ` (${listFr(sellers)})` : '') +
      ` ou sur une plateforme de réservation. « Voir les trajets et réserver » ouvre la recherche à la date de votre choix, avec les liens de réservation de chaque trajet.`,
  });
  faq.push({
    q: `Combien coûte le train de ${from} à ${to} ?`,
    a:
      `TrainNomad n'affiche pas les prix : ils dépendent de la date, de l'heure de départ et du train, et c'est le vendeur ` +
      `qui les donne au moment de réserver. Pour trouver un billet moins cher, comparez plusieurs départs de la journée` +
      (s.direct > 0 && s.count > s.direct ? ', directs et avec correspondance.' : '.'),
  });

  // Train de nuit : un train de nuit (couchettes, voitures-lits) qui part le soir et arrive le lendemain matin,
  // pas une attente en gare la nuit ni un car. Réponse avec les horaires du train de nuit lui-même.
  const sleeper = (t: LiaisonTrain) =>
    /nuit|night|notte|sleeper|euronight|lunea/i.test(t.type) &&
    t.arrival.slice(0, 10) > t.departure.slice(0, 10) && t.departure.slice(11, 13) >= '17' && t.arrival.slice(11, 13) >= '05';
  const minutes = (t: LiaisonTrain) => (Date.parse(t.arrival) - Date.parse(t.departure)) / 60_000;
  // Le train de nuit fait l'essentiel du voyage (au moins 6 h et la moitié de la durée totale)
  const mainSleeper = (j: LiaisonJourney) => j.trains.some((t) => sleeper(t) && minutes(t) >= 360 && minutes(t) >= j.duration_min / 2);
  const nightJourney = journeys
    .filter(mainSleeper)
    .sort((x, y) => x.transfers - y.transfers || x.duration_min - y.duration_min)[0];
  const night = nightJourney?.trains.find((t) => sleeper(t) && minutes(t) >= 360);
  if (nightJourney && night) {
    faq.push({
      q: `Peut-on faire ${from} → ${to} en train de nuit ?`,
      a:
        `Oui : le ${night.type} part de ${night.from} à ${hFr(night.departure)} et arrive à ${night.to} le lendemain à ${hFr(night.arrival)}` +
        (nightJourney.transfers > 0 ? `, avec ${nightJourney.transfers === 1 ? 'une correspondance' : `${nightJourney.transfers} correspondances`} sur l'ensemble du trajet.` : ', sans changement.'),
    });
  }
  return faq;
}

export interface LiaisonTip {
  title: string;
  text: string;
}

/** Décalage UTC d'une heure ISO (« +01:00 » → 60), en minutes. */
const utcOffset = (iso: string) => {
  const m = iso.match(/([+-])(\d{2}):(\d{2})$/);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
};
const minutesBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 60_000);

/**
 * « Bon à savoir » d'une liaison : gares, correspondances, changement de gare, décalage horaire, choix du train.
 * Tout est calculé à partir des trajets relevés (aucun texte inventé) ; une rubrique sans donnée est omise.
 * Utilisé par la page de l'application et par la page générée pour les moteurs de recherche.
 */
export function liaisonTips(from: string, to: string, journeys: LiaisonJourney[] = []): LiaisonTip[] {
  if (!journeys.length) return [];
  const tips: LiaisonTip[] = [];

  // Gares de départ et d'arrivée
  const departures = byFrequency(journeys.map((j) => j.trains[0]?.from).filter(Boolean));
  const arrivals = byFrequency(journeys.map((j) => j.trains[j.trains.length - 1]?.to).filter(Boolean));
  if (departures.length && arrivals.length) {
    tips.push({
      title: 'Gares de départ et d\'arrivée',
      text:
        `À ${from}, ${departures.length > 1 ? `les trains partent de ${departures.length} gares : ${listFr(departures.slice(0, 4))}` : `les trains partent de ${departures[0]}`}. ` +
        `À ${to}, ${arrivals.length > 1 ? `ils arrivent à ${listFr(arrivals.slice(0, 4))}` : `ils arrivent à ${arrivals[0]}`}. ` +
        'Vérifiez la gare indiquée sur votre billet.',
    });
  }

  // Correspondances : où, combien de temps, et changements de gare dans une même ville
  const waits: number[] = [];
  const stationChanges = new Map<string, string>();
  for (const j of journeys) {
    for (let i = 1; i < j.trains.length; i++) {
      const prev = j.trains[i - 1];
      const next = j.trains[i];
      waits.push(minutesBetween(prev.arrival, next.departure));
      if (prev.to !== next.from) stationChanges.set(`${prev.to} → ${next.from}`, prev.to);
    }
  }
  const hubs = byFrequency(journeys.flatMap((j) => j.trains.slice(0, -1).map((t) => t.to)));
  if (waits.length) {
    const min = Math.min(...waits);
    const max = Math.max(...waits);
    tips.push({
      title: 'Correspondances',
      text:
        `Les changements de train se font le plus souvent à ${listFr(hubs.slice(0, 3))}. ` +
        `Sur la journée relevée, l'attente en correspondance va de ${formatDuration(min)} à ${formatDuration(max)}` +
        (min < 20 ? ' : avec moins de 20 minutes, un retard du premier train peut faire manquer le suivant.' : '.'),
    });
  }
  if (stationChanges.size) {
    tips.push({
      title: 'Changement de gare',
      text:
        `Certains trajets imposent de changer de gare pendant la correspondance (${listFr([...stationChanges.keys()].slice(0, 3))}). ` +
        'Le trajet entre les deux gares se fait à pied ou en transports en commun : prévoyez une marge.',
    });
  }

  // Décalage horaire entre le départ et l'arrivée
  const sample = journeys[0];
  const shift = utcOffset(sample.arrival) - utcOffset(sample.departure);
  if (shift !== 0) {
    const hours = Math.abs(shift) / 60;
    const label = hours === 1 ? 'une heure' : `${hours} heures`;
    tips.push({
      title: 'Décalage horaire',
      text:
        `${to} a ${label} ${shift < 0 ? 'de retard' : "d'avance"} sur ${from}. Les horaires sont donnés en heure locale : ` +
        `le train de ${hFr(sample.departure)} arrive à ${hFr(sample.arrival)}, après ${formatDuration(sample.duration_min)} de trajet.`,
    });
  }

  // Quel trajet choisir : le plus rapide, et celui avec le moins de changements s'il est différent et pas beaucoup plus long
  const fastest = [...journeys].sort((a, b) => a.duration_min - b.duration_min)[0];
  const simplest = [...journeys].sort((a, b) => a.transfers - b.transfers || a.duration_min - b.duration_min)[0];
  const describe = (j: LiaisonJourney) =>
    `départ à ${hFr(j.departure)}, ${formatDuration(j.duration_min)}, ` +
    (j.transfers === 0 ? 'sans changement' : `${j.transfers} correspondance${j.transfers > 1 ? 's' : ''} (${listFr(j.trains.slice(0, -1).map((t) => t.to))})`);
  tips.push({
    title: 'Quel trajet choisir',
    text:
      simplest.id !== fastest.id && simplest.transfers < fastest.transfers && simplest.duration_min <= fastest.duration_min * 1.4
        ? `Le plus rapide : ${describe(fastest)}. Le plus simple : ${describe(simplest)}.`
        : `Le meilleur compromis de la journée : ${describe(fastest)}.`,
  });

  return tips;
}

/**
 * Trajets d'une journée séparés en deux : ceux comparables au plus rapide, et les itinéraires beaucoup plus
 * longs (plus du double du plus rapide et au moins 2 h de plus : TER Paris – Bordeaux de 7 h contre 2 h en TGV,
 * ferry pour Londres), présentés à part comme alternatives.
 */
export function splitJourneys(journeys: LiaisonJourney[]): { main: LiaisonJourney[]; slow: LiaisonJourney[] } {
  if (!journeys.length) return { main: [], slow: [] };
  const fastest = Math.min(...journeys.map((j) => j.duration_min));
  const limit = Math.max(fastest * 2, fastest + 120);
  return {
    main: journeys.filter((j) => j.duration_min <= limit),
    slow: journeys.filter((j) => j.duration_min > limit),
  };
}

/** "2026-12-15T04:12:00Z" -> "15 décembre 2026" (date du relevé des horaires) */
export function surveyDateFr(iso: string): string {
  return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
}
