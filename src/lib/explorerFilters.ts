// Filtres de la carte Explorer (/explorer et /tgvmax/explorer). Les correspondances sont demandées à l'API
// (max_transfers) ; « grandes villes » et « arriver avant » trient les destinations déjà reçues.
import type { Destination } from '../types/explorer';
import GRANDES_VILLES from './grandesVilles.json';

export interface ExplorerFilterValue {
  /** 0 : trains directs seulement */
  transfers: 0 | 1 | 2;
  /** Seulement les villes de src/lib/grandesVilles.json (pas les petites gares) */
  bigCities: boolean;
  /** "HH:MM" : arrivée avant cette heure, le jour du départ ; null : peu importe */
  arriveBefore: string | null;
}

export const DEFAULT_EXPLORER_FILTERS: ExplorerFilterValue = { transfers: 2, bigCities: false, arriveBefore: null };

export const ARRIVE_BEFORE_OPTIONS = ['10:00', '12:00', '14:00', '18:00', '22:00'];

const BIG = new Set(GRANDES_VILLES.villes);
const cityKey = (d: Destination) => `${d.place.city || d.place.name}|${d.place.country}`;

/** Nombre de critères actifs (pastille du bouton « Filtres ») ; les correspondances par défaut ne comptent pas. */
export const explorerFilterCount = (f: ExplorerFilterValue) =>
  Number(f.transfers !== DEFAULT_EXPLORER_FILTERS.transfers) + Number(f.bigCities) + Number(f.arriveBefore !== null);

/** Adresse de la page : ?max_transfers=0 (ou ?direct=1, lien du simulateur TGVmax), ?grandes_villes=1, ?arrivee_avant=12:00 */
export function explorerFiltersFromParams(params: URLSearchParams): ExplorerFilterValue {
  const max = Number.parseInt(params.get('max_transfers') ?? '', 10);
  const transfers = params.get('direct') === '1' ? 0 : max === 0 || max === 1 ? max : 2;
  const before = params.get('arrivee_avant');
  return {
    transfers,
    bigCities: params.get('grandes_villes') === '1',
    arriveBefore: before && /^\d{2}:\d{2}$/.test(before) ? before : null,
  };
}

export function writeExplorerFilters(params: URLSearchParams, f: ExplorerFilterValue) {
  params.delete('direct');
  if (f.transfers !== DEFAULT_EXPLORER_FILTERS.transfers) params.set('max_transfers', String(f.transfers));
  else params.delete('max_transfers');
  if (f.bigCities) params.set('grandes_villes', '1');
  else params.delete('grandes_villes');
  if (f.arriveBefore) params.set('arrivee_avant', f.arriveBefore);
  else params.delete('arrivee_avant');
}

/** Filtres locaux : grandes villes et heure d'arrivée (les correspondances sont déjà filtrées par l'API). */
export function applyExplorerFilters(destinations: Destination[], f: ExplorerFilterValue, date: string): Destination[] {
  if (!f.bigCities && !f.arriveBefore) return destinations;
  // Une gare compte pour sa ville seulement si la ville elle-même n'est pas dans les résultats :
  // sinon « Valence d'Agen » (ville : Valence) ou « Vleuten » (ville : Utrecht) passeraient pour Valence ou Utrecht.
  const cities = new Set(destinations.filter((d) => d.place.type === 'city').map(cityKey));
  return destinations.filter((d) => {
    if (f.bigCities) {
      const key = cityKey(d);
      if (!BIG.has(key) || (d.place.type !== 'city' && cities.has(key))) return false;
    }
    if (f.arriveBefore) {
      const day = d.arrival.slice(0, 10);
      if ((date && day > date) || d.arrival.slice(11, 16) > f.arriveBefore) return false;
    }
    return true;
  });
}
