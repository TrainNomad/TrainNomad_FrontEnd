import { useEffect, useMemo, useState } from "react";
import { EuropeGlobe } from "./ui/EuropeGlobe";
import { decodePolyline } from "../lib/traces";
import { API_BASE_URL } from "../config";
import NETWORK from "../lib/globeNetwork.json";
import TRACES from "../lib/globeTraces.json";
import { isHiddenGlobeCity } from "../lib/masques";

// Villes et liaisons du globe : src/lib/globeNetwork.json (« label » : nom affiché en permanence ; une ville sans
// « label » garde son point, et son « name » apparaît au survol ou au toucher ; « labelSide » place le nom en dessous,
// à droite ou à gauche du point plutôt qu'au-dessus).
//
// « operateurs » (facultatif) : la ville n'apparaît que si l'une de ces compagnies est annoncée par /health de l'API
// (mêmes identifiants que le bandeau des compagnies : IRISH_RAIL, HZPP, SZ, IRISH_FERRIES…). Une liaison n'apparaît
// que si ses deux villes apparaissent. Une ville sans « operateurs » est toujours affichée.
//
// « soonRoutes » (facultatif) : liaisons annoncées, en pointillés orange tant que les compagnies de leurs villes
// manquent dans l'API, puis en vert d'elles-mêmes dès qu'elles y arrivent.
//
// Le parcours de chaque liaison sur les vraies voies
// (src/lib/globeTraces.json) est calculé par traces/globe.py dans le dépôt TrainNomad_GTFS, à relancer après
// avoir ajouté une ville, une liaison ou les tracés d'un pays. Une liaison sans parcours garde une courbe.
type CityKey = keyof typeof NETWORK.cities;
type Route = [CityKey, CityKey];
const paths: Record<string, string | undefined> = TRACES;
const cities = NETWORK.cities as Record<CityKey, (typeof NETWORK.cities)[CityKey] & { operateurs?: string[] }>;
const routes = NETWORK.routes as Route[];
const soonRoutes = ((NETWORK as { soonRoutes?: string[][] }).soonRoutes ?? []) as Route[];

/** La ville a-t-elle ses compagnies dans l'API ? (`null` : réponse pas encore arrivée ou API injoignable) */
const cityReady = (key: CityKey, operators: Set<string> | null) => {
  const needed = cities[key].operateurs;
  if (!needed?.length) return true;
  return !!operators && needed.some((op) => operators.has(op));
};

const toDot = ([a, b]: Route, soon: boolean) => {
  const encoded = paths[`${a}-${b}`];
  return { start: cities[a], end: cities[b], path: encoded ? decodePolyline(encoded) : undefined, soon };
};

/** Identifiants des compagnies annoncées par /health (le bandeau des compagnies lit la même liste). */
function useApiOperators() {
  const [operators, setOperators] = useState<Set<string> | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_BASE_URL}/health`, { signal: controller.signal })
      .then((res) => res.json())
      .then((data) => setOperators(new Set(((data.operators ?? []) as Array<{ id: string }>).map((op) => op.id))))
      .catch(() => {
        // API injoignable : seules les villes sans condition restent sur le globe
      });
    return () => controller.abort();
  }, []);
  return operators;
}

export function EuropeSection() {
  const operators = useApiOperators();

  const dots = useMemo(() => {
    // villes masquées temporairement (src/lib/masques.json)
    const visible = ([a, b]: Route) => !isHiddenGlobeCity(a) && !isHiddenGlobeCity(b);
    const ready = ([a, b]: Route) => cityReady(a, operators) && cityReady(b, operators);
    return [
      ...routes.filter((r) => visible(r) && ready(r)).map((r) => toDot(r, false)),
      ...soonRoutes.filter(visible).map((r) => toDot(r, !ready(r))),
    ];
  }, [operators]);
  const hasSoon = dots.some((d) => d.soon);

  return (
    <section className="w-full bg-slate-950 py-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">

        {/* Texte d'introduction */}
        <div className="max-w-xl space-y-3">
          <h3 className="text-3xl font-bold tracking-tight text-white">
            Les trajets actuellement disponibles
          </h3>
          <p className="text-slate-300 text-sm leading-relaxed">
            Parcourez les lignes intégrées sur TrainNomad, d'un pays à l'autre.
          </p>
          {hasSoon && (
          <ul className="flex flex-wrap gap-x-6 gap-y-2 pt-1 text-xs text-slate-400">
            <li className="flex items-center gap-2">
              <span className="w-6 h-0.5 rounded bg-emerald-500" aria-hidden="true" />
              Disponible
            </li>
            <li className="flex items-center gap-2">
              <span className="w-6 border-t-2 border-dashed border-amber-500" aria-hidden="true" />
              Bientôt
            </li>
          </ul>
          )}
        </div>

        {/* Globe zoomé sur l'Europe, qui se balance doucement */}
        <EuropeGlobe
          dots={dots}
          lineColor="#10b981" // Tu peux ajuster la couleur des lignes ici
          className="w-full aspect-[3/4] md:aspect-[16/9]"
        />


      </div>
    </section>
  );
}
