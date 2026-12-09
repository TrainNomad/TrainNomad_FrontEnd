// Champs de date de l'espace « Mes voyages » : le calendrier du site (DateRangePicker, celui de la recherche)
// à la place du sélecteur natif du navigateur. Les dates restent au format AAAA-MM-JJ, comme en base.
import { useState } from 'react';
import { CalendarDate, getLocalTimeZone, parseDate, today } from '@internationalized/date';
import { CalendarDays, X } from 'lucide-react';
import { DateRangePicker } from '../../components/ui/DateRangePicker';
import { inputClass } from '../ui';

const toCalendar = (iso: string | null | undefined): CalendarDate | null => {
  if (!iso) return null;
  try {
    return parseDate(iso.slice(0, 10));
  } catch {
    return null;
  }
};

/** « mercredi 3 décembre 2026 » */
const longDate = (iso: string) => {
  const d = toCalendar(iso);
  return d
    ? new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(
        new Date(d.year, d.month - 1, d.day),
      )
    : iso;
};

interface DateButtonProps {
  id: string;
  value: string;
  placeholder: string;
  required?: boolean;
  onOpen: () => void;
  onClear?: () => void;
}

/** Champ cliquable qui ressemble aux autres champs du formulaire ; `required` garde la validation du navigateur. */
function DateButton({ id, value, placeholder, required, onOpen, onClear }: DateButtonProps) {
  return (
    <div className="relative">
      <button
        id={id}
        type="button"
        onClick={onOpen}
        className={`${inputClass} border flex items-center gap-2 px-3 py-2 text-left ${value ? '' : 'text-slate-400'}`}
      >
        <CalendarDays className="w-4 h-4 text-slate-400 flex-shrink-0" aria-hidden />
        <span className="truncate first-letter:uppercase">{value ? longDate(value) : placeholder}</span>
      </button>
      {value && onClear && (
        <button
          type="button"
          onClick={onClear}
          aria-label="Effacer la date"
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100"
        >
          <X className="w-3.5 h-3.5" aria-hidden />
        </button>
      )}
      {required && (
        // champ invisible : le navigateur signale toujours une date obligatoire manquante à l'envoi
        <input tabIndex={-1} aria-hidden required value={value} onChange={() => {}} className="sr-only" />
      )}
    </div>
  );
}

interface DateInputProps {
  id: string;
  value: string;
  onChange: (iso: string) => void;
  required?: boolean;
  /** Date effaçable (champ facultatif) */
  clearable?: boolean;
  placeholder?: string;
  /** Première date possible (AAAA-MM-JJ) */
  min?: string;
  /** Dates passées autorisées (voyage déjà fait) */
  allowPast?: boolean;
}

/** Une date, choisie dans le calendrier du site. */
export function DateInput({ id, value, onChange, required, clearable, placeholder = 'Choisir une date', min, allowPast = true }: DateInputProps) {
  const [open, setOpen] = useState(false);
  const minDate = toCalendar(min);
  const start = toCalendar(value) ?? minDate ?? today(getLocalTimeZone());
  return (
    <>
      <DateButton
        id={id}
        value={value}
        placeholder={placeholder}
        required={required}
        onOpen={() => setOpen(true)}
        onClear={clearable ? () => onChange('') : undefined}
      />
      {open && (
        <DateRangePicker
          departDate={start}
          returnDate={null}
          singleDate
          allowPast={allowPast}
          minDate={minDate}
          onChange={(d) => onChange(d.toString())}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

interface DateRangeInputProps {
  startId: string;
  endId: string;
  start: string;
  end: string | null;
  onChange: (start: string, end: string | null) => void;
  /** Libellés affichés dans le calendrier */
  labels?: { start: string; end: string; addEnd: string };
}

/**
 * Début et fin d'un voyage : deux champs, un seul calendrier qui sélectionne la période (la fin est facultative).
 * Renvoie les deux champs dans un fragment, à placer chacun dans son <Field>.
 */
export function useDateRange({ startId, endId, start, end, onChange, labels = { start: 'Début', end: 'Fin', addEnd: '+ Ajouter la fin' } }: DateRangeInputProps) {
  const [open, setOpen] = useState<null | 'depart' | 'return'>(null);
  const startDate = toCalendar(start) ?? today(getLocalTimeZone());
  const endDate = toCalendar(end);
  const picker = open && (
    <DateRangePicker
      departDate={startDate}
      returnDate={endDate}
      initialTab={open}
      allowPast
      labels={labels}
      onChange={(d, r) => onChange(d.toString(), r ? r.toString() : null)}
      onClose={() => setOpen(null)}
    />
  );
  return {
    startField: <DateButton id={startId} value={start} placeholder="Choisir une date" required onOpen={() => setOpen('depart')} />,
    endField: (
      <DateButton
        id={endId}
        value={end ?? ''}
        placeholder="Pas de date de fin"
        onOpen={() => setOpen('return')}
        onClear={() => onChange(start, null)}
      />
    ),
    picker,
  };
}
