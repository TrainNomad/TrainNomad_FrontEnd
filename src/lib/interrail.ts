// Pass Interrail (Global Pass) : couverture et réservation de chaque train d'un trajet.
// Affiché seulement si le voyageur l'active (« J'ai un pass Interrail » dans les filtres) : sinon, rien ne change.
//
// Règles relevées à la main sur interrail.com le 08/12/2026 (aucune API publique n'existe) ; détail, sources et
// points contradictoires : interrail-regles.md à la racine du dépôt. Les frais sont ceux de la 2de classe, pour
// les porteurs de pass, à titre indicatif. Dans le doute, « maybe » (réservation possiblement obligatoire) ou
// « unknown » : jamais une règle non vérifiée.
import { useEffect, useState } from 'react';
import type { Journey, TrainLeg } from '../types/api';
import { isTrainLeg } from '../types/api';

export const INTERRAIL_CHECKED_ON = '08/12/2026';
export const INTERRAIL_RULES_URL =
  'https://www.interrail.com/en/plan-your-trip/tips-and-tricks/trains-europe/railway-companies';

/**
 * free : couvert, sans réservation · optional : couvert, réservation facultative ou conseillée ·
 * mandatory : couvert, réservation obligatoire · maybe : couvert, réservation possiblement obligatoire ·
 * discount : non couvert, réduction pour les porteurs de pass · excluded : non couvert · unknown : non vérifié
 */
export type PassStatus = 'free' | 'optional' | 'mandatory' | 'maybe' | 'discount' | 'excluded' | 'unknown';

export interface LegPassInfo {
  status: PassStatus;
  /** Frais de réservation indicatifs (euros, 2de classe) : [min, max] */
  fee?: [number, number];
  note?: string;
}

interface Rule extends LegPassInfo {
  /** Identifiant(s) d'opérateur de l'API */
  op: string | string[];
  /** Type de train (TrainLeg.train_type) ; absent : tous les trains de l'opérateur */
  type?: RegExp;
}

const NIGHT = /nuit|night|notte|nattåg|natt|nightjet|euronight|sleeper/i;

// Première règle qui correspond. Un opérateur absent : « unknown ».
const RULES: Rule[] = [
  // France
  { op: 'SNCF', type: /Intercités de nuit/, status: 'mandatory', fee: [10, 25], note: 'Siège 10 €, couchette 19 à 25 € selon la saison' },
  { op: 'SNCF', type: /OUIGO Train Classique/, status: 'mandatory', fee: [5, 10] },
  { op: 'SNCF', type: /TGV INOUI|OUIGO/, status: 'mandatory', fee: [10, 20], note: 'Places pass en nombre limité' },
  { op: 'SNCF', type: /Lyria/, status: 'mandatory', fee: [25, 39], note: 'Interrail indique 25 € ou 29 € selon ses pages' },
  { op: 'SNCF', type: /DB SNCF en coopération/, status: 'mandatory', note: 'ICE Paris–Francfort : réservation obligatoire' },
  { op: 'SNCF', type: /Intercités/, status: 'maybe', fee: [1.6, 20], note: 'Obligatoire sur certaines lignes' },
  { op: 'SNCF', type: /SNCF TER$/, status: 'free', note: 'Réservation obligatoire sur certains TER Nomad (Normandie) et TER Fluo vers Paris' },
  { op: 'ZOU', status: 'free' },
  { op: 'EUROSTAR', status: 'mandatory', fee: [35, 40], note: 'Places pass en nombre limité, Premier non accessible' },
  { op: 'TRAVELSKI', status: 'excluded' },
  { op: 'EUROPEAN_SLEEPER', status: 'mandatory', fee: [11, 74], note: 'Siège 11 à 21 €, place en compartiment 64 à 74 €' },
  // Espagne, Portugal
  { op: 'RENFE', type: /Avlo/, status: 'excluded' },
  { op: 'RENFE', type: /AVE International/, status: 'mandatory', fee: [25, 25] },
  { op: 'RENFE', type: /AVE|Euromed/, status: 'mandatory', fee: [10, 10] },
  { op: 'RENFE', type: /Alvia/, status: 'mandatory', fee: [6.5, 6.5] },
  { op: 'RENFE', type: /Avant/, status: 'mandatory', fee: [4, 4] },
  { op: 'RENFE', type: /Intercity|Tren Celta/, status: 'mandatory' },
  { op: 'RENFE', type: /Media Distancia|Regional/, status: 'maybe', fee: [4, 4], note: 'Selon le train : les pages Interrail se contredisent' },
  { op: 'RENFE', type: /Proximidad|Cercan/, status: 'free' },
  { op: 'OUIGO_ES', status: 'excluded' },
  { op: 'CP', type: /Alfa Pendular|Intercidades/, status: 'mandatory', fee: [5, 5], note: 'Réservation en gare' },
  { op: 'CP', status: 'free' },
  // Italie
  { op: 'ITALO', status: 'excluded' },
  { op: 'TRENITALIA', type: /Frecciarossa/, status: 'mandatory', fee: [13, 13] },
  { op: 'TRENITALIA', type: /Frecciargento|Frecciabianca/, status: 'mandatory' },
  { op: 'TRENITALIA', type: /Notte/i, status: 'mandatory', fee: [3, 41], note: 'Siège 3 €, couchette 41 €' },
  { op: 'TRENITALIA', type: /Intercity/, status: 'mandatory', fee: [3, 3] },
  { op: 'TRENITALIA', type: /Euronight/i, status: 'mandatory' },
  { op: 'TRENITALIA', type: /Eurocity/i, status: 'maybe', note: 'Obligatoire vers la Suisse' },
  { op: 'TRENITALIA', type: /Regionale|Metropolitano|SFM/, status: 'free' },
  { op: 'TRENORD', status: 'free', note: 'Trains de et vers Milan-Malpensa non couverts' },
  // Suisse, Benelux
  { op: 'SWISS', type: /TGV/, status: 'mandatory', fee: [25, 39] },
  { op: 'SWISS', type: /Night Jet/i, status: 'mandatory' },
  { op: 'SWISS', type: /EuroCity/, status: 'maybe', note: 'Obligatoire vers l’Italie' },
  { op: 'SWISS', type: /InterCity|ICE|RailJet/, status: 'optional', fee: [4.4, 4.4] },
  { op: 'SWISS', type: /S-Bahn|Regional|RegioExpress|TER/, status: 'free' },
  { op: 'SNCB', type: /Nightjet/, status: 'mandatory' },
  { op: 'SNCB', type: /ICE/, status: 'optional' },
  { op: 'SNCB', status: 'free' },
  { op: 'NS', type: /GoVolta/, status: 'excluded' },
  { op: 'NS', type: /ICD/, status: 'optional', fee: [3, 3.2], note: 'Supplément Intercity Direct entre Schiphol et Rotterdam' },
  { op: 'NS', type: /ICE/, status: 'optional' },
  { op: 'NS', type: /Eurocity Direct/, status: 'unknown' },
  { op: 'NS', status: 'free' },
  { op: 'CFL', status: 'free', note: 'Trains gratuits en 2de classe au Luxembourg' },
  // Royaume-Uni, Irlande, ferries
  { op: 'NATIONAL_RAIL', type: /Heathrow Express/, status: 'excluded' },
  { op: 'NATIONAL_RAIL', type: /LNER|Caledonian/, status: 'mandatory', fee: [0, 0] },
  { op: 'NATIONAL_RAIL', type: /Avanti|CrossCountry|Great Western|Lumo/, status: 'optional', fee: [0, 0] },
  { op: 'NATIONAL_RAIL', type: /Ferry/, status: 'unknown' },
  { op: 'NATIONAL_RAIL', status: 'free' },
  { op: 'IRISH_RAIL', type: /InterCity|Enterprise/, status: 'optional', fee: [0, 2.5] },
  { op: 'IRISH_RAIL', status: 'free' },
  { op: 'NI_RAILWAYS', status: 'free' },
  { op: 'IRISH_FERRIES', status: 'discount', note: '−30 % sur le tarif piéton, remboursé sur demande à Irish Ferries' },
  { op: 'BRITTANY_FERRIES', status: 'excluded' },
  // Allemagne, Autriche
  { op: 'FLIXTRAIN', status: 'excluded' },
  { op: ['DB', 'DB_REGIO', 'OBB'], type: /Nightjet/, status: 'mandatory', fee: [4.9, 24.9], note: 'Siège ; couchette et lit plus chers' },
  { op: ['DB', 'DB_REGIO', 'OBB'], type: /EuroNight/, status: 'mandatory' },
  { op: 'DB_REGIO', type: /GoVolta|FlixTrain/, status: 'excluded' },
  { op: 'DB_REGIO', type: /WESTbahn|trilex/i, status: 'unknown' },
  { op: ['DB', 'DB_REGIO'], type: /ICE|Intercity|EuroCity|Railjet/, status: 'optional', fee: [5.5, 5.5] },
  { op: 'DB_REGIO', status: 'free' },
  { op: 'OBB', type: /Railjet|ICE|Intercity|InterRegio|EuroCity/, status: 'optional', fee: [3, 3] },
  { op: 'OBB', status: 'free' },
  // Europe centrale
  { op: 'CD', type: /SuperCity/, status: 'mandatory', fee: [2.9, 2.9] },
  { op: 'CD', type: /EuroNight|Nightjet|European Sleeper/, status: 'mandatory' },
  { op: 'CD', type: /InterCity|EuroCity|Railjet/, status: 'optional', fee: [3.6, 3.6] },
  { op: 'CD', status: 'optional' },
  { op: 'REGIOJET', type: /Rychlík/, status: 'optional' },
  { op: 'REGIOJET', status: 'mandatory', fee: [1.3, 2.8] },
  { op: 'LEO_EXPRESS', status: 'mandatory', fee: [0, 0], note: 'Réservation gratuite' },
  { op: ['ARRIVA_CZ', 'GW_TRAIN'], status: 'excluded' },
  { op: 'TRILEX', status: 'unknown' },
  { op: 'ZSSK', type: /SuperCity/, status: 'mandatory', fee: [1, 1] },
  { op: 'ZSSK', type: /InterCity|EuroCity/, status: 'mandatory', fee: [5, 10] },
  { op: 'ZSSK', type: /EuroNight/, status: 'mandatory' },
  { op: 'ZSSK', status: 'optional', fee: [1, 1] },
  { op: 'PKP', type: /Premium/, status: 'mandatory', fee: [10, 10] },
  { op: 'PKP', type: /EuroNight/, status: 'mandatory' },
  { op: 'PKP', status: 'maybe', fee: [0.7, 0.7], note: 'Réservation conseillée, obligatoire sur certains trains' },
  {
    op: ['POLREGIO', 'ARRIVA_PL', 'KOLEJE_DOLNOSLASKIE', 'KOLEJE_MALOPOLSKIE', 'KOLEJE_MAZOWIECKIE', 'KOLEJE_SLASKIE', 'KOLEJE_WIELKOPOLSKIE', 'LKA'],
    status: 'free',
  },
  { op: ['MAV', 'GYSEV'], type: /InterCity/, status: 'mandatory', fee: [1.7, 2.6] },
  { op: 'MAV', type: /EuroNight/, status: 'mandatory' },
  { op: 'MAV', type: /Gyorsvonat|Railjet/, status: 'optional', fee: [1.7, 2.6] },
  { op: 'MAV', type: /EuroCity/, status: 'maybe' },
  { op: ['MAV', 'GYSEV'], type: /Bus/, status: 'unknown' },
  { op: ['MAV', 'GYSEV'], status: 'free' },
  { op: 'HZPP', type: NIGHT, status: 'mandatory', fee: [7, 25] },
  { op: 'HZPP', status: 'optional', fee: [1, 3.6] },
  { op: 'SZ', type: /ICS/, status: 'maybe', fee: [2, 4] },
  { op: 'SZ', type: /InterCity|EuroCity|\bIC\b/, status: 'optional', fee: [2, 4] },
  { op: 'SZ', status: 'free' },
  // Scandinavie
  { op: 'DSB', type: /InterCity/, status: 'optional', fee: [4, 4] },
  { op: 'DSB', type: /EuroCity|Railjet/, status: 'maybe', note: 'Obligatoire l’été entre l’Allemagne et le Danemark' },
  { op: 'DSB', status: 'free' },
  { op: 'SKANETRAFIKEN', status: 'free' },
  { op: 'SJ', type: NIGHT, status: 'mandatory', fee: [3.5, 36], note: 'Siège 3,50 €, couchette 22 €, lit 36 €' },
  { op: 'SJ', type: /^SJ Snabbtåg/, status: 'mandatory', fee: [6.5, 6.5] },
  { op: 'SJ', type: /^SJ InterCity/, status: 'optional', fee: [3.5, 3.5] },
  { op: 'SNALLTAGET', type: NIGHT, status: 'mandatory', fee: [5, 45] },
  { op: 'SNALLTAGET', status: 'mandatory', fee: [4.5, 4.5] },
  { op: 'VY', type: /Fjerntog/, status: 'mandatory', fee: [6, 6], note: 'Oslo–Bergen : réservation obligatoire' },
  { op: 'VY', type: /Regiontog/, status: 'maybe', fee: [6, 6] },
  { op: 'VY', type: /Lokaltog|Regionekspress/, status: 'free' },
  { op: ['SJ_NORD', 'GO_AHEAD_NORGE'], type: /Buss/, status: 'unknown' },
  { op: ['SJ_NORD', 'GO_AHEAD_NORGE'], type: /Fjerntog|Regiontog/, status: 'maybe', fee: [4.3, 4.3] },
  { op: ['SJ_NORD', 'GO_AHEAD_NORGE'], status: 'free' },
  { op: 'FLYTOGET', status: 'excluded' },
];

/** Été : réservation obligatoire sur les ICE et EuroCity-Express internationaux (NS International, 2027). */
const SUMMER = { from: '06-25', to: '09-05' };

function crossesBorder(leg: TrainLeg): boolean {
  return new Set(leg.stops.map((s) => s.country).filter(Boolean)).size > 1;
}

export function legPassInfo(leg: TrainLeg): LegPassInfo {
  const rule = RULES.find(
    (r) => (Array.isArray(r.op) ? r.op.includes(leg.operator) : r.op === leg.operator) && (!r.type || r.type.test(leg.train_type)),
  );
  if (!rule) return { status: 'unknown' };
  const info: LegPassInfo = { status: rule.status, fee: rule.fee, note: rule.note };
  const monthDay = leg.departure.slice(5, 10);
  if (
    info.status === 'optional' &&
    /ICE|EuroCity-Express/.test(leg.train_type) &&
    monthDay >= SUMMER.from &&
    monthDay <= SUMMER.to &&
    crossesBorder(leg)
  ) {
    return { ...info, status: 'maybe', note: 'Réservation obligatoire l’été sur les ICE internationaux' };
  }
  return info;
}

export interface JourneyPassSummary {
  /** covered : tous les trains couverts · partial : au moins un train ou ferry non couvert · check : à vérifier */
  kind: 'covered' | 'partial' | 'check';
  /** Compagnies ou trains non couverts */
  excluded: string[];
  mandatory: number;
  maybe: number;
  /** Total indicatif des réservations obligatoires, si chaque frais est connu */
  fee?: [number, number];
}

export function journeyPassSummary(journey: Journey): JourneyPassSummary {
  const legs = journey.legs.filter(isTrainLeg).map((leg) => ({ leg, info: legPassInfo(leg) }));
  const excluded = [
    ...new Set(
      legs
        .filter(({ info }) => info.status === 'excluded' || info.status === 'discount')
        // le type plutôt que la compagnie : « Renfe Avlo » et non « Renfe » (l'AVE, lui, est couvert)
        .map(({ leg }) => leg.train_type || leg.operator_name),
    ),
  ];
  const mandatoryLegs = legs.filter(({ info }) => info.status === 'mandatory');
  const fee = mandatoryLegs.every(({ info }) => info.fee)
    ? mandatoryLegs.reduce<[number, number]>((sum, { info }) => [sum[0] + info.fee![0], sum[1] + info.fee![1]], [0, 0])
    : undefined;
  return {
    kind: excluded.length > 0 ? 'partial' : legs.some(({ info }) => info.status === 'unknown') ? 'check' : 'covered',
    excluded,
    mandatory: mandatoryLegs.length,
    maybe: legs.filter(({ info }) => info.status === 'maybe').length,
    fee: mandatoryLegs.length > 0 ? fee : undefined,
  };
}

/** Aucun train ni ferry explicitement hors pass (les trains « à vérifier » restent affichés). */
export const isPassCompatible = (journey: Journey) => journeyPassSummary(journey).kind !== 'partial';

export function formatFee([min, max]: [number, number]): string {
  const euros = (n: number) => `${n.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €`;
  if (max === 0) return 'gratuite';
  return min === max ? euros(min) : `${euros(min)} à ${euros(max)}`;
}

// Préférence « J'ai un pass Interrail », gardée sur l'appareil (aucune donnée envoyée).
const PASS_KEY = 'tn_pass_interrail';
const PASS_EVENT = 'tn-pass-interrail';

function readPass(): boolean {
  try {
    return localStorage.getItem(PASS_KEY) === '1';
  } catch {
    return false;
  }
}

export function setInterrailPass(on: boolean) {
  try {
    if (on) localStorage.setItem(PASS_KEY, '1');
    else localStorage.removeItem(PASS_KEY);
  } catch {
    // stockage indisponible (navigation privée stricte) : la préférence vaut pour la page seulement
  }
  window.dispatchEvent(new CustomEvent(PASS_EVENT, { detail: on }));
}

export function useInterrailPass(): boolean {
  const [on, setOn] = useState(readPass);
  useEffect(() => {
    const onChange = (e: Event) => setOn((e as CustomEvent<boolean>).detail);
    const onStorage = (e: StorageEvent) => e.key === PASS_KEY && setOn(readPass());
    window.addEventListener(PASS_EVENT, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(PASS_EVENT, onChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  return on;
}
