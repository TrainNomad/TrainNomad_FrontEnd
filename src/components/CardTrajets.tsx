import { lazy, Suspense, useEffect, useState } from 'react';
import type { Journey } from '../types/api';
import { isSeatChange, isTrainLeg } from '../types/api';
import { useNetwork } from '../network/NetworkContext';
import { dayOffset, formatDate, formatDuration } from '../lib/format';
import { JourneySteps } from './JourneySteps';
import { journeyRealtime, RealtimeBadge, RealTimeValue } from './Realtime';
import { estimateCarbon, estimateCarbonOnTracks, formatKg } from '../lib/carbon';
import { TRACED_COUNTRIES } from '../lib/traces';
import { omioLink } from '../lib/omio';
import { track } from '../lib/analytics';

// Carte du trajet : chargée au premier clic (Leaflet et MapTiler restent hors de la page de résultats)
const JourneyMap = lazy(() => import('./JourneyMap'));

/**
 * Bulle « Voir le trajet sur la carte » : au-dessus du bouton « Carte » du premier trajet qui en a un (dessous, elle
 * cachait l'heure d'arrivée), jusqu'à ce que le visiteur la ferme ou ouvre une carte (retenu dans le navigateur,
 * clé astuce_carte).
 */
const HINT_KEY = 'astuce_carte';
let hintShown = false; // une seule bulle par page de résultats

function hintSeen(): boolean {
  try {
    return localStorage.getItem(HINT_KEY) === '1';
  } catch {
    return true; // stockage indisponible : pas de bulle qui reviendrait à chaque page
  }
}

/** Bouton « Voir les prix » vers Omio (lien partenaire, src/lib/omio.ts) : désactivé pour le moment. */
const SHOW_OMIO = false;

interface CardTrajetProps {
  journey: Journey;
  /** Choix de ce trajet (aller, retour…) : affiche les trains et le bouton « Choisir » */
  onChoose?: () => void;
  /** Texte du bouton, « Choisir » par défaut */
  chooseLabel?: string;
}

export default function CardTrajet({ journey, onChoose, chooseLabel = 'Choisir' }: CardTrajetProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const { network } = useNetwork();

  const trains = journey.legs.filter(isTrainLeg);
  const isDirect = journey.transfers === 0;
  const seatChanges = journey.seat_changes ?? 0;
  // Gares intermédiaires : correspondance classique ou changement de siège (TGVmax, même train)
  const via = journey.legs
    .filter((l) => l.type === 'transfer')
    .map((l) => ({ name: l.from.name, seat: isSeatChange(l) }));
  const viaLabel = via.map((v) => (v.seat ? `${v.name} (changement de siège)` : v.name)).join(', ');
  const arrivalOffset = dayOffset(journey.departure, journey.arrival);
  // Temps réel : état précis du trajet ; supprimé ou gare non desservie = trajet impossible tel quel
  const live = journeyRealtime(journey);
  const impossible = live?.status === 'cancelled' || live?.status === 'stop_skipped';
  // Empreinte carbone : estimation immédiate, puis recalculée avec la longueur sur les voies une fois les tracés chargés
  const [carbon, setCarbon] = useState(() => estimateCarbon(journey));
  useEffect(() => {
    let current = true;
    estimateCarbonOnTracks(journey).then((onTracks) => current && onTracks && setCarbon(onTracks));
    return () => {
      current = false;
    };
  }, [journey]);
  // Bouton « Carte » : seulement sur les trajets passant par un pays dont les tracés sur les voies existent
  const hasMap = trains.some((t) => t.stops.some((s) => TRACED_COUNTRIES.has(s.country)));
  // Pas de lien pour TGVmax : les places se réservent avec l'abonnement, pas sur Omio
  const omioUrl = SHOW_OMIO && network.id === 'europe' ? omioLink(journey) : null;

  const [showHint, setShowHint] = useState(false);
  useEffect(() => {
    if (!hasMap || hintShown || hintSeen()) return;
    hintShown = true;
    setShowHint(true);
    return () => {
      hintShown = false;
    };
  }, [hasMap]);
  const closeHint = () => {
    setShowHint(false);
    try {
      localStorage.setItem(HINT_KEY, '1');
    } catch {
      // stockage indisponible : la bulle reviendra à la prochaine recherche
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm transition-all w-full max-w-[80rem] mx-auto">

      {/* En-tête de la carte */}
      {/* Téléphone : les pastilles et les boutons passent sur deux lignes plutôt que de déborder */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {network.badge && (
            <span className="bg-brand text-white px-2.5 py-1 rounded-full text-[10px] font-extrabold tracking-wider uppercase">
              {network.badge}
            </span>
          )}
          {isDirect ? (
            <span className="bg-tone-50 text-tone-600 px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-tone-500"></span> Direct
            </span>
          ) : (
            <span className="bg-amber-50 text-amber-600 px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
              {journey.transfers} correspondance{journey.transfers > 1 ? 's' : ''}
              {/* « 1 correspondance · changement de siège » / « 2 correspondances · dont 1 changement de siège » */}
              {seatChanges > 0 &&
                (seatChanges === journey.transfers
                  ? ` · changement${seatChanges > 1 ? 's' : ''} de siège`
                  : ` · dont ${seatChanges} changement${seatChanges > 1 ? 's' : ''} de siège`)}
            </span>
          )}
          <span className="text-xs font-medium text-slate-400 first-letter:uppercase">{formatDate(journey.departure)}</span>
          {/* Horaire pas encore publié par la compagnie : déduit des semaines précédentes */}
          {journey.estimated && (
            <span
              className="bg-slate-100 text-slate-600 px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1.5"
              title="La compagnie n'a pas encore publié les horaires de ce jour : estimés d'après les semaines précédentes, à confirmer avant de réserver"
            >
              <span className="material-symbols-outlined text-sm">event_upcoming</span> Horaire estimé
            </span>
          )}
          {/* Temps réel : à l'heure, retard, train supprimé, gare non desservie, correspondance compromise */}
          {live && (
            <RealtimeBadge
              status={live.status}
              delayMin={Math.max(journey.realtime!.delay_departure_min, journey.realtime!.delay_arrival_min)}
            />
          )}
        </div>

        <div className="flex items-center gap-4 ml-auto">
          {hasMap && (
            <div className="relative">
              <button
                onClick={() => {
                  closeHint();
                  setShowMap(true);
                }}
                className="text-xs font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1 py-1.5 cursor-pointer transition-colors"
              >
                <span className="material-symbols-outlined text-sm">map</span>
                Carte
              </button>
              {showHint && (
                <div
                  role="status"
                  className="absolute right-0 bottom-full mb-2 z-20 w-56 bg-slate-900 text-white rounded-xl shadow-lg pl-3 pr-1.5 py-2 flex items-start gap-1.5"
                >
                  <span className="absolute -bottom-1 right-5 w-2.5 h-2.5 bg-slate-900 rotate-45"></span>
                  <span className="text-xs leading-snug">
                    <strong className="font-bold">Nouveau :</strong> voyez le parcours du train sur la carte.
                  </span>
                  <button
                    onClick={closeHint}
                    aria-label="Fermer"
                    className="shrink-0 w-6 h-6 flex items-center justify-center rounded-full text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer transition-colors"
                  >
                    <span className="material-symbols-outlined text-sm">close</span>
                  </button>
                </div>
              )}
            </div>
          )}
          <button
            onClick={() => setIsExpanded(!isExpanded)}
            className="text-xs font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1 py-1.5 cursor-pointer transition-colors"
          >
            {isExpanded ? 'Réduire' : 'Détailler'}
            <span className={`material-symbols-outlined text-sm transition-transform ${isExpanded ? 'rotate-180' : ''}`}>
              expand_more
            </span>
          </button>
        </div>
      </div>

      {/* Temps réel : ce qui empêche ou compromet ce trajet, en une phrase */}
      {live?.problem && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          <span className="material-symbols-outlined text-base leading-5 text-red-600">error</span>
          <span>
            {live.problem}
            {impossible && ' Ce trajet n’est pas possible : choisissez-en un autre.'}
          </span>
        </div>
      )}

      {/* Corps principal (version réduite) ; grisé quand le trajet n'est plus possible */}
      <div className={`flex flex-col lg:flex-row items-center justify-between gap-6 ${impossible ? 'opacity-50' : ''}`}>

        {/* Départ */}
        <div className="text-left min-w-[140px]">
          <div className="text-3xl font-extrabold text-slate-900">
            <RealTimeValue theo={journey.departure} real={journey.realtime?.departure} stack />
          </div>
          <div className="text-sm font-semibold text-slate-800">{journey.from.name}</div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mt-0.5">Départ</div>
        </div>

        {/* Ligne visuelle du trajet : un point par gare de correspondance */}
        <div className="flex-1 flex flex-col items-center px-4 w-full max-w-md">
          <span className="text-xs font-medium text-slate-500 mb-1.5">{formatDuration(journey.duration_min)}</span>
          <div className="w-full flex items-center relative">
            <div className="w-2.5 h-2.5 rounded-full border-2 border-tone-500 bg-white z-10"></div>
            {via.map((v, i) => (
              <div key={i} className="flex-1 flex items-center">
                <div className="flex-1 h-0.5 bg-tone-300"></div>
                <div
                  title={v.seat ? `${v.name} : changement de siège` : v.name}
                  className="w-2.5 h-2.5 rounded-full border-2 border-amber-500 bg-white z-10"
                ></div>
              </div>
            ))}
            <div className="flex-1 h-0.5 bg-tone-300"></div>
            <div className="w-2.5 h-2.5 rounded-full border-2 border-tone-500 bg-tone-500 z-10"></div>
          </div>
          <span className="text-[11px] font-bold text-tone-600 uppercase tracking-wider mt-1.5 text-center">
            {isDirect ? 'Sans changement' : `Via ${viaLabel}`}
          </span>
        </div>

        {/* Arrivée */}
        <div className="text-right min-w-[140px]">
          <div className="text-3xl font-extrabold text-slate-900">
            <RealTimeValue theo={journey.arrival} real={journey.realtime?.arrival} stack />
            {arrivalOffset > 0 && (
              <sup className="ml-1 text-xs font-bold text-amber-600" title="Arrivée un jour suivant">
                +{arrivalOffset}j
              </sup>
            )}
          </div>
          <div className="text-sm font-semibold text-slate-800">{journey.to.name}</div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mt-0.5">Arrivée</div>
        </div>

        {/* Empreinte carbone estimée (src/lib/carbon.ts) */}
        {carbon && (
          <div
            className="w-full lg:w-auto lg:min-w-[150px] lg:text-right pt-4 lg:pt-0 border-t lg:border-t-0 border-slate-100"
            title={[
              `Estimation par voyageur, selon la compagnie et le pays de chaque train, ${
                carbon.onTracks >= 0.99 ? 'distance mesurée sur les voies' : carbon.onTracks > 0 ? 'distance en partie mesurée sur les voies' : 'distance estimée'
              }.`,
              // une ligne par train : chaque compagnie avec ses émissions et la source de son facteur
              ...carbon.trains.map((t) => `• ${t.name} : ${formatKg(t.kg)} (${t.sources.join(', ')})`),
              carbon.other === 'plane'
                ? `Comparaison avec l'avion au-delà de 700 km (${carbon.comparisonSource}).`
                : `Voiture thermique avec une seule personne à bord (${carbon.comparisonSource}).`,
            ].join('\n')}
          >
            <div className="text-xs font-semibold text-tone-600 flex items-center lg:justify-end gap-1">
              <span className="material-symbols-outlined text-sm">eco</span>
              {formatKg(carbon.trainKg)} CO₂e
            </div>
            <div className="text-[11px] text-slate-400">contre {formatKg(carbon.otherKg)} {carbon.other === 'plane' ? 'en avion' : 'en voiture'}</div>
          </div>
        )}

        {/* Prix et réservation : lien partenaire vers la page Omio de la liaison (src/lib/omio.ts) */}
        {omioUrl && (
          <div className="w-full lg:w-auto flex flex-col items-stretch lg:items-end gap-1 pt-4 lg:pt-0 border-t lg:border-t-0 border-slate-100">
            <a
              href={omioUrl}
              target="_blank"
              rel="sponsored noopener"
              onClick={() => track('clic-omio', { from: journey.from.city, to: journey.to.city })}
              className="bg-slate-900 hover:bg-slate-800 text-white px-5 py-3 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-2 shadow-sm whitespace-nowrap"
            >
              Voir les prix <span className="material-symbols-outlined text-sm">arrow_forward</span>
            </a>
            <span className="text-[10px] text-slate-400 text-center lg:text-right">sur Omio · lien partenaire</span>
          </div>
        )}

        {/* Bouton Choisir : seulement quand la page propose de choisir ce trajet */}
        {onChoose && <div className="flex w-full lg:w-auto justify-end pt-4 lg:pt-0 border-t lg:border-t-0 border-slate-100">
          <button
            onClick={onChoose}
            className="bg-brand hover:bg-brand-dark text-white px-6 py-3 rounded-xl font-bold text-sm transition-all flex items-center gap-2 shadow-sm cursor-pointer whitespace-nowrap"
          >
            {chooseLabel} <span className="material-symbols-outlined text-sm">arrow_forward</span>
          </button>
        </div>}
      </div>

      {/* Déroulé détaillé */}
      {isExpanded && <JourneySteps journey={journey} />}

      {showMap && (
        <Suspense fallback={null}>
          <JourneyMap journey={journey} onClose={() => setShowMap(false)} />
        </Suspense>
      )}
    </div>
  );
}
