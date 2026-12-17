// Simulateur TGVmax (/tgvmax/simulateur) : calendrier des places MAX sur les prochains jours, pour un trajet ou,
// sans gare d'arrivée, pour toutes les destinations directes d'une gare.
// Module commun à la page de l'application et à la page générée pour les moteurs de recherche
// (scripts/prerender.mjs, exécuté par node --experimental-strip-types) : aucune importation de valeur.
// Les données SNCF ne donnent que « place MAX disponible : oui / non » par train : le calendrier compte des trains
// (ou des destinations), jamais des places.
import type { ExplorerResponse, SearchResponse } from '../types/api';

export const SIM_DAYS = 30;

export interface SimDay {
  date: string;
  /** ok : compté ; out : au-delà des horaires publiés ; error : jour non chargé */
  status: 'ok' | 'out' | 'error';
  /** Trajet : trains sans correspondance avec une place MAX (directs + changements de siège) ;
   *  toutes destinations : destinations directes ouvertes */
  count: number;
  /** Trajet : trajets directs */
  direct: number;
  /** Trajet : trajets en deux billets MAX dans le même train (changement de siège) */
  seat: number;
}

/** "2026-10-29" + 3 -> "2026-11-01" */
export function simAddDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Trajets MAX d'un jour entre deux lieux : pages successives de /search tant qu'elles restent sur ce jour. */
async function dayTrips(apiUrl: string, from: string, to: string, date: string, signal?: AbortSignal): Promise<SimDay> {
  const seen = new Map<string, SearchResponse['journeys'][number]>();
  let time = '00:00';
  for (let page = 0; page < 8; page++) {
    const res = await fetch(`${apiUrl}/search?${new URLSearchParams({ from, to, date, time, limit: '20' })}`, { signal });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      return { date, status: body?.error === 'date_out_of_range' ? 'out' : 'error', count: 0, direct: 0, seat: 0 };
    }
    const data = (await res.json()) as SearchResponse;
    for (const j of data.journeys ?? []) if (j.departure.slice(0, 10) === date) seen.set(j.id, j);
    const next = data.next;
    if (!next || next.date !== date || next.time <= time) break;
    time = next.time;
  }
  // Sans correspondance : le train direct, ou deux billets MAX dans le même train (changement de siège).
  // Les trajets avec un vrai changement de train ne sont pas comptés.
  const sameTrain = (j: SearchResponse['journeys'][number]) => j.transfers === 0 || (j.seat_changes ?? 0) === j.transfers;
  const journeys = [...seen.values()].filter(sameTrain);
  return {
    date,
    status: 'ok',
    count: journeys.length,
    direct: journeys.filter((j) => j.transfers === 0).length,
    seat: journeys.filter((j) => j.transfers > 0 && (j.seat_changes ?? 0) === j.transfers).length,
  };
}

/** Destinations directes avec une place MAX, un jour donné, depuis un lieu. */
async function dayDestinations(apiUrl: string, from: string, date: string, signal?: AbortSignal): Promise<SimDay> {
  const res = await fetch(`${apiUrl}/explorer?${new URLSearchParams({ from, date, max_transfers: '0' })}`, { signal });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    return { date, status: body?.error === 'date_out_of_range' ? 'out' : 'error', count: 0, direct: 0, seat: 0 };
  }
  const data = (await res.json()) as ExplorerResponse;
  return { date, status: 'ok', count: data.destinations.length, direct: data.destinations.length, seat: 0 };
}

/**
 * Calendrier des `days` jours à partir de `start` (6 requêtes à la fois). `to` absent : toutes les destinations.
 * `onDay` reçoit chaque jour dès qu'il est calculé.
 */
export async function fetchSimCalendar(
  apiUrl: string,
  from: string,
  to: string | null,
  start: string,
  days = SIM_DAYS,
  options: { signal?: AbortSignal; onDay?: (day: SimDay) => void } = {},
): Promise<SimDay[]> {
  const dates = Array.from({ length: days }, (_, i) => simAddDays(start, i));
  const result: SimDay[] = [];
  const run = async (date: string) => {
    let day: SimDay;
    try {
      day = to ? await dayTrips(apiUrl, from, to, date, options.signal) : await dayDestinations(apiUrl, from, date, options.signal);
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      day = { date, status: 'error', count: 0, direct: 0, seat: 0 };
    }
    result.push(day);
    options.onDay?.(day);
  };
  const queue = [...dates];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (queue.length) await run(queue.shift()!);
    }),
  );
  return result.sort((a, b) => a.date.localeCompare(b.date));
}

// ---------------------------------------------------------------------------------------------------------------
// Textes de la page (application et page générée)

export const SIM_INTRO = [
  "Choisissez une gare de départ et, si vous le souhaitez, une gare d'arrivée : le calendrier montre, pour chacun des prochains jours, le nombre de trains directs TGV INOUI et Intercités où il reste des places MAX JEUNE ou MAX SENIOR.",
  "Sans gare d'arrivée, il compte les destinations directes ouvertes depuis votre gare. Cliquez sur un jour pour voir les trains et réserver sur SNCF Connect.",
];

export interface SimSection {
  title: string;
  text: string;
}

export const SIM_SECTIONS: SimSection[] = [
  {
    title: 'Comment lire le calendrier',
    text: "Plus la case est foncée, plus il y a de trains directs avec des places MAX ce jour-là. Les trajets avec correspondance ne sont pas comptés. Une case grise : aucune place MAX dans les données du matin. Une case barrée : les horaires de ce jour ne sont pas encore publiés.",
  },
  {
    title: 'Le changement de siège',
    text: "Quand le trajet direct affiche complet, il reste parfois des places MAX sur ses deux moitiés dans le même train. Le simulateur les compte : vous réservez deux billets MAX et changez simplement de siège à l'arrêt intermédiaire.",
  },
  {
    title: 'Ce que le simulateur ne sait pas',
    text: "SNCF Voyageurs publie, pour chaque train, seulement si une place MAX est disponible ou non : le nombre de places restantes n'est pas connu. Les données sont mises à jour une fois par jour, le matin : une place affichée a pu être réservée depuis. Les trains OUIGO ne figurent pas dans ces données.",
  },
];

export interface SimQuestion {
  question: string;
  answer: string;
}

export const SIM_FAQ: SimQuestion[] = [
  {
    question: 'Existe-t-il un simulateur TGVmax ?',
    answer:
      "SNCF propose son propre outil, MAX Planner, sur le site de l'abonnement MAX JEUNE. TrainNomad est un site indépendant : son simulateur utilise les données ouvertes de disponibilités MAX publiées par SNCF Voyageurs et les présente sous forme de calendrier, pour un trajet ou pour toutes les destinations d'une gare, avec les trajets en changement de siège.",
  },
  {
    question: 'Combien de places MAX reste-t-il dans un train ?',
    answer:
      "Ce chiffre n'est pas publié : les données ouvertes indiquent seulement, train par train, si une place MAX est disponible. Le calendrier compte donc des trajets, pas des places.",
  },
  {
    question: 'Sur combien de jours le simulateur voit-il les places ?',
    answer:
      "Sur les jours couverts par les données SNCF, qui portent sur les 30 prochains jours. Les jours dont les horaires ne sont pas encore publiés apparaissent barrés.",
  },
  {
    question: 'Faut-il être abonné pour utiliser le simulateur ?',
    answer:
      "Non : le simulateur est gratuit et sans compte. Pour réserver une place à 0 €, il faut un abonnement MAX JEUNE ou MAX SENIOR, souscrit auprès de SNCF Voyageurs.",
  },
];

/** Page de l'abonnement MAX JEUNE sur SNCF Connect (lien simple : pas de programme d'affiliation actif). */
export const MAX_JEUNE_URL = 'https://www.sncf-connect.com/catalogue/description/max-jeune';
