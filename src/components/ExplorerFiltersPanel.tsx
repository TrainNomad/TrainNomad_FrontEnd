import { ARRIVE_BEFORE_OPTIONS, DEFAULT_EXPLORER_FILTERS, explorerFilterCount } from '../lib/explorerFilters';
import type { ExplorerFilterValue } from '../lib/explorerFilters';

export interface ExplorerFilterControl {
  value: ExplorerFilterValue;
  onChange: (next: ExplorerFilterValue) => void;
}

const TRANSFERS: Array<{ value: ExplorerFilterValue['transfers']; label: string }> = [
  { value: 0, label: 'Direct' },
  { value: 1, label: '1 max' },
  { value: 2, label: '2 max' },
];

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
        active ? 'bg-[#1A2B3C] text-white border-[#1A2B3C]' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'
      }`}
    >
      {children}
    </button>
  );
}

/** Filtres de la carte, dans le bloc de la légende (ouvert par le bouton « Filtres »). */
export function ExplorerFiltersPanel({ value, onChange }: ExplorerFilterControl) {
  const set = (patch: Partial<ExplorerFilterValue>) => onChange({ ...value, ...patch });
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Correspondances</p>
        <div className="flex gap-1.5">
          {TRANSFERS.map((t) => (
            <Chip key={t.value} active={value.transfers === t.value} onClick={() => set({ transfers: t.value })}>
              {t.label}
            </Chip>
          ))}
        </div>
      </div>
      <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={value.bigCities}
          onChange={(e) => set({ bigCities: e.target.checked })}
          className="accent-[#1A2B3C] w-4 h-4"
        />
        Grandes villes seulement
      </label>
      <div>
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Arriver avant</p>
        <div className="flex flex-wrap gap-1.5">
          <Chip active={value.arriveBefore === null} onClick={() => set({ arriveBefore: null })}>
            Peu importe
          </Chip>
          {ARRIVE_BEFORE_OPTIONS.map((h) => (
            <Chip key={h} active={value.arriveBefore === h} onClick={() => set({ arriveBefore: h })}>
              {h.replace(':00', 'h')}
            </Chip>
          ))}
        </div>
      </div>
      {explorerFilterCount(value) > 0 && (
        <button
          type="button"
          onClick={() => onChange(DEFAULT_EXPLORER_FILTERS)}
          className="self-start text-xs font-bold text-slate-500 hover:text-[#1A2B3C] underline"
        >
          Réinitialiser les filtres
        </button>
      )}
    </div>
  );
}
