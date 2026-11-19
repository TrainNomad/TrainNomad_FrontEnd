import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { CARTES, type CarteCity, type CarteLayer } from '../lib/cartes';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { CityRailMapMobile } from './CityRailMapMobile';
import { RailLegend, RailSvg, layerFrame, useRailMap } from './RailMapParts';

interface Tip {
  x: number;
  y: number;
  text: string;
}

/** Vue de la carte : centre (unités de la carte) et zoom (1 : tout le cadre W x H) */
interface View {
  cx: number;
  cy: number;
  z: number;
}

const ZOOM_DEFAUT = 1.1; // à peine plus grand que toute l'Europe du site : on fait glisser la carte pour les bords
const ZOOM_MAX = 4; // avec les boutons + et −
const ZOOM_VILLE_MAX = 1.4; // cadrage automatique sur les lignes d'une ville qui en a peu (Inverness) : léger
const DRAG_PX = 4; // au-delà, le geste fait glisser la carte au lieu de cliquer

/** Plus petit zoom : la vue ne dépasse pas le fond dessiné autour du cadre */
const zoomMin = () => {
  const m = CARTES.margin ?? 0;
  return Math.max(CARTES.width / (CARTES.width + 2 * m), CARTES.height / (CARTES.height + 2 * m));
};

/** Vue gardée sur le fond : zoom borné, centre tel que la vue reste dans le fond (cadre + marge) */
function clampView(v: View): View {
  const { width: W, height: H } = CARTES;
  const m = CARTES.margin ?? 0;
  const z = Math.min(ZOOM_MAX, Math.max(zoomMin(), v.z));
  const hw = W / (2 * z);
  const hh = H / (2 * z);
  const cx = Math.min(W + m - hw, Math.max(-m + hw, v.cx));
  const cy = Math.min(H + m - hh, Math.max(-m + hh, v.cy));
  return { cx, cy, z };
}

/** Vue de départ : toute l'Europe du site un peu grossie ; ville choisie : cadrée sur ses lignes */
function initialView(layer: CarteLayer | null): View {
  const { width: W, height: H } = CARTES;
  if (!layer) return clampView({ cx: W / 2, cy: H / 2, z: ZOOM_DEFAUT });
  const b = layerFrame(layer);
  const z = Math.min(ZOOM_VILLE_MAX, W / (b.x1 - b.x0), H / (b.y1 - b.y0));
  return clampView({ cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, z });
}

/**
 * Carte des trains de la page /train/ : les villes du site sur l'Europe en points ; un clic sur une ville
 * affiche ses lignes (direct et une correspondance, directs, moins de 3 h, trains de nuit), sur les voies.
 * Survol d'une ligne : durée et compagnie ; clic : la page de la liaison, ou la recherche s'il n'y en a pas.
 * Téléphone : carte plein écran qu'on déplace et zoome au doigt, liste des trajets dans une feuille (CityRailMapMobile).
 */
export default function CityRailMap() {
  const isMobile = useMediaQuery('(max-width: 767px)');
  return isMobile ? <CityRailMapMobile /> : <CityRailMapDesktop />;
}

function CityRailMapDesktop() {
  const { cities, selected, select, mode: activeMode, setMode, layer, stale, withMaps, available, open } = useRailMap();
  const [hover, setHover] = useState<string | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>(() => initialView(null));
  // glissement en cours : point de départ (écran) et vue de départ ; moved : le geste n'est plus un clic
  const drag = useRef<{ id: number; x: number; y: number; view: View; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);

  // ville choisie (ou filtre changé) : la carte se cadre sur ses lignes ; aucune ville : toute l'Europe du site
  useEffect(() => setView(initialView(layer)), [layer]);

  if (!cities.length) return null;

  const { width: W, height: H } = CARTES;
  const viewBox = `${view.cx - W / (2 * view.z)} ${view.cy - H / (2 * view.z)} ${W / view.z} ${H / view.z}`;
  const unitsPerPx = () => W / view.z / (box.current?.getBoundingClientRect().width || W);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, view, moved: false };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < DRAG_PX) return;
      d.moved = true;
      setDragging(true);
      clearTip();
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const u = unitsPerPx();
    setView(clampView({ ...d.view, cx: d.view.cx - dx * u, cy: d.view.cy - dy * u }));
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== e.pointerId) return;
    if (!drag.current.moved) drag.current = null;
    setDragging(false);
  };
  // après un glissement, le relâchement n'ouvre pas la ville ou la ligne sous la souris
  const onClickCapture = (e: MouseEvent) => {
    if (drag.current?.moved) {
      e.stopPropagation();
      e.preventDefault();
    }
    drag.current = null;
  };
  const zoomBy = (factor: number) => setView((v) => clampView({ ...v, z: v.z * factor }));

  const clearTip = () => {
    setHover(null);
    setTip(null);
  };
  const onHover = (name: string | null, e?: MouseEvent, text?: string) => {
    if (!e || !text) return clearTip();
    setHover(name);
    const rect = box.current?.getBoundingClientRect();
    if (rect) setTip({ x: e.clientX - rect.left, y: e.clientY - rect.top, text });
  };
  const choose = (city: CarteCity | null) => {
    clearTip();
    select(city);
  };

  return (
    <section className="bg-[#0e1a2b] rounded-2xl overflow-hidden shadow-sm">
      <div className="px-5 pt-5 flex flex-wrap items-center gap-3 min-h-[3.25rem]">
        {selected ? (
          <>
            <button
              type="button"
              onClick={() => choose(null)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#34d399] text-[#0e1a2b] pl-4 pr-2.5 py-1.5 text-sm font-extrabold"
              aria-label={`Revenir à toutes les villes (départ de ${selected.name})`}
            >
              Depuis {selected.name}
              <span className="material-symbols-outlined text-base">close</span>
            </button>
            {available.map(({ mode: m, label }) => {
              const info = selected.maps.find((x) => x.mode === m)!;
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={m === activeMode}
                  onClick={() => { setMode(m); clearTip(); }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold border transition-colors ${
                    m === activeMode ? 'border-[#34d399] text-[#34d399] bg-[#34d399]/10' : 'border-white/15 text-white/70 hover:text-white'
                  }`}
                >
                  {label} <span className="opacity-60">· {info.direct + info.other}</span>
                </button>
              );
            })}
          </>
        ) : (
          <>
            <p className="text-sm font-semibold text-white/80">Cliquez sur une ville pour voir ses trains.</p>
            <select
              className="ml-auto rounded-lg bg-white/10 text-white text-sm font-semibold px-3 py-1.5 border border-white/15"
              value=""
              onChange={(e) => choose(withMaps.find((c) => c.name === e.target.value) ?? null)}
              aria-label="Choisir une ville de départ"
            >
              <option value="" disabled>Choisir une ville</option>
              {[...withMaps].sort((a, b) => a.name.localeCompare(b.name)).map((c) => (
                <option key={c.name} value={c.name} className="text-slate-900">{c.name}</option>
              ))}
            </select>
          </>
        )}
      </div>

      <div
        ref={box}
        className={`relative mt-3 aspect-[4/3] select-none touch-none ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClickCapture={onClickCapture}
      >
        <RailSvg
          viewBox={viewBox}
          className="absolute inset-0 w-full h-full"
          selected={selected}
          layer={layer}
          hover={hover}
          onHover={onHover}
          onSelect={choose}
          onOpen={open}
        />

        {tip && (
          <div
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-lg"
            style={{ left: tip.x, top: tip.y - 12 }}
          >
            {tip.text}
          </div>
        )}

        {/* zoom ; la carte se fait glisser à la souris */}
        <div className="absolute right-3 top-3 z-10 flex flex-col gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
          <button type="button" onClick={() => zoomBy(1.4)} aria-label="Zoomer"
            className="w-9 h-9 rounded-full bg-white/90 text-slate-700 shadow-lg flex items-center justify-center hover:bg-white">
            <span className="material-symbols-outlined text-xl">add</span>
          </button>
          <button type="button" onClick={() => zoomBy(1 / 1.4)} aria-label="Dézoomer"
            className="w-9 h-9 rounded-full bg-white/90 text-slate-700 shadow-lg flex items-center justify-center hover:bg-white">
            <span className="material-symbols-outlined text-xl">remove</span>
          </button>
          <button type="button" onClick={() => setView(initialView(layer))} aria-label="Recadrer la carte"
            className="w-9 h-9 rounded-full bg-white/90 text-slate-700 shadow-lg flex items-center justify-center hover:bg-white">
            <span className="material-symbols-outlined text-xl">center_focus_strong</span>
          </button>
        </div>
      </div>

      <div className="px-5 pb-4 pt-2 text-xs text-white/60">
        {stale ? (
          <span>La carte de {selected!.name} est en cours de mise à jour : ses lignes reviennent au prochain calcul.</span>
        ) : layer ? (
          <RailLegend layer={layer} className="flex flex-wrap items-center gap-x-5 gap-y-2" />
        ) : (
          <span>Tracés sur les voies, horaires d'une semaine type. Cliquez sur une ligne pour les horaires de la liaison.</span>
        )}
      </div>
    </section>
  );
}
