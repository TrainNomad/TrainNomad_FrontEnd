import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { TGVMAX_API_URL } from '../config';
import { AutocompleteInput } from '../components/AutocompleteInput';
import { SwapButton } from '../components/ui/SwapButton';
import { track } from '../lib/analytics';
import {
  fetchSimCalendar,
  MAX_JEUNE_URL,
  SIM_DAYS,
  SIM_FAQ,
  SIM_INTRO,
  SIM_SECTIONS,
  simAddDays,
  type SimDay,
} from '../lib/simulateurTgvmax';
import type { Station } from '../types';
import { placeParam } from '../types';

const WEEKDAYS = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

interface Query {
  from: string;
  fromName: string;
  to: string | null;
  toName: string | null;
}

/** Teinte d'une case selon le nombre de trajets du jour, rapporté au meilleur jour de la période. */
function cellTone(day: SimDay | undefined, max: number): string {
  if (!day) return 'bg-slate-50 text-slate-300 animate-pulse';
  if (day.status === 'out') return 'bg-white text-slate-300 border-dashed';
  if (day.status === 'error') return 'bg-white text-slate-300';
  if (day.count === 0) return 'bg-slate-100 text-slate-400';
  const r = max > 0 ? day.count / max : 0;
  if (r > 0.75) return 'bg-[#F97316] text-white border-[#F97316]';
  if (r > 0.5) return 'bg-orange-300 text-orange-950 border-orange-300';
  if (r > 0.25) return 'bg-orange-200 text-orange-950 border-orange-200';
  return 'bg-orange-100 text-orange-900 border-orange-100';
}

/** Date et heure de compilation des disponibilités (GET /health de l'API TGVmax). */
function useDataDate(): string | null {
  const [builtAt, setBuiltAt] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${TGVMAX_API_URL}/health`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.built_at && setBuiltAt(d.built_at))
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return builtAt;
}

function Calendar({ query, days, start }: { query: Query; days: Map<string, SimDay>; start: string }) {
  const max = Math.max(0, ...[...days.values()].map((d) => d.count));
  // Grille du lundi de la première semaine au dimanche de la dernière
  const first = new Date(`${start}T12:00:00Z`);
  const offset = (first.getUTCDay() + 6) % 7;
  const cells = Array.from({ length: Math.ceil((offset + SIM_DAYS) / 7) * 7 }, (_, i) => i - offset);
  const link = (date: string) => {
    const params = query.to
      ? new URLSearchParams({
          departure: query.from,
          departure_name: query.fromName,
          arrival: query.to,
          arrival_name: query.toName ?? query.to,
          date,
          departure_time: '02:00',
          max_transfers: '0',
        })
      : new URLSearchParams({ from: query.from, from_name: query.fromName, date, direct: '1' });
    return `${query.to ? '/tgvmax/trajets' : '/tgvmax/explorer'}?${params.toString()}`;
  };

  return (
    <div>
      <div className="grid grid-cols-7 gap-1.5 sm:gap-2 text-center">
        {WEEKDAYS.map((d) => (
          <div key={d} className="text-[11px] font-bold uppercase tracking-wide text-slate-400 pb-1">
            {d}
          </div>
        ))}
        {cells.map((i) => {
          if (i < 0 || i >= SIM_DAYS) return <div key={i} />;
          const date = simAddDays(start, i);
          const day = days.get(date);
          const d = new Date(`${date}T12:00:00Z`);
          const label = `${d.getUTCDate()}${i === 0 || d.getUTCDate() === 1 ? ` ${MONTHS[d.getUTCMonth()]}` : ''}`;
          const content = (
            <>
              <div className="text-[11px] font-semibold opacity-80">{label}</div>
              <div className="text-lg sm:text-xl font-extrabold leading-tight tabular-nums">
                {day?.status === 'ok' ? day.count : day?.status === 'out' ? '·' : day ? '?' : ''}
              </div>
              {day?.status === 'ok' && day.seat > 0 && (
                <div className="hidden sm:block text-[10px] font-semibold opacity-80">dont {day.seat} siège</div>
              )}
            </>
          );
          const cls = `block rounded-xl border p-1.5 sm:p-2 min-h-[3.75rem] sm:min-h-[4.5rem] ${cellTone(day, max)}`;
          return day?.status === 'ok' && day.count > 0 ? (
            <Link
              key={i}
              to={link(date)}
              className={`${cls} hover:ring-2 hover:ring-[#F97316]/50 transition-shadow`}
              title={query.to ? `${day.count} train${day.count > 1 ? 's' : ''} direct${day.count > 1 ? 's' : ''} avec des places MAX` : `${day.count} destination${day.count > 1 ? 's' : ''} directe${day.count > 1 ? 's' : ''}`}
            >
              {content}
            </Link>
          ) : (
            <div key={i} className={cls} title={day?.status === 'out' ? 'Horaires pas encore publiés' : undefined}>
              {content}
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-500">
        <span className="flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded bg-orange-100" />
          <span className="w-3.5 h-3.5 rounded bg-orange-300" />
          <span className="w-3.5 h-3.5 rounded bg-[#F97316]" />
          {query.to ? 'trains directs avec des places MAX' : 'destinations directes ouvertes'}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded bg-slate-100" /> aucune place MAX
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded border border-dashed border-slate-300" /> horaires pas encore publiés
        </span>
      </div>
    </div>
  );
}

export default function TgvmaxSimulateurPage() {
  const [params, setParams] = useSearchParams();
  const [fromQuery, setFromQuery] = useState(params.get('from_name') ?? '');
  const [toQuery, setToQuery] = useState(params.get('to_name') ?? '');
  const [selectedFrom, setSelectedFrom] = useState<Station | null>(null);
  const [selectedTo, setSelectedTo] = useState<Station | null>(null);
  const [swapKey, setSwapKey] = useState(0);
  const [days, setDays] = useState<Map<string, SimDay>>(new Map());
  const builtAt = useDataDate();
  const start = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // La recherche affichée vient de l'adresse (?from=…&to=…) : page partageable et bouton retour du navigateur
  const query = useMemo<Query | null>(() => {
    const from = params.get('from');
    if (!from) return null;
    const to = params.get('to');
    return { from, fromName: params.get('from_name') || from, to: to || null, toName: to ? params.get('to_name') || to : null };
  }, [params]);

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    setDays(new Map());
    fetchSimCalendar(TGVMAX_API_URL, query.from, query.to, start, SIM_DAYS, {
      signal: controller.signal,
      onDay: (day) => setDays((prev) => new Map(prev).set(day.date, day)),
    }).catch(() => {});
    return () => controller.abort();
  }, [query, start]);

  const canSearch = fromQuery.trim().length >= 2;
  const submit = () => {
    if (!canSearch) return;
    const from = placeParam(selectedFrom, fromQuery);
    const to = toQuery.trim() ? placeParam(selectedTo, toQuery) : '';
    const next = new URLSearchParams({ from, from_name: selectedFrom?.name || fromQuery.trim() });
    if (to) {
      next.set('to', to);
      next.set('to_name', selectedTo?.name || toQuery.trim());
    }
    setParams(next);
    track('simulateur-tgvmax', { mode: to ? 'trajet' : 'destinations', from: next.get('from_name') ?? '', to: next.get('to_name') ?? '' });
  };
  const swap = () => {
    setFromQuery(selectedTo?.name ?? toQuery);
    setToQuery(selectedFrom?.name ?? fromQuery);
    setSelectedFrom(selectedTo);
    setSelectedTo(selectedFrom);
    setSwapKey((k) => k + 1);
  };

  const loaded = [...days.values()];
  const okDays = loaded.filter((d) => d.status === 'ok');
  const openDays = okDays.filter((d) => d.count > 0).length;
  const done = loaded.length === SIM_DAYS;

  return (
    <div className="bg-white text-slate-900">
      <div className="bg-gradient-to-br from-[#f5f5f5] via-[#fafaf8] to-[#f0ebe5] pt-8 pb-12 md:pt-16">
        <div className="max-w-6xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-[1fr_24rem] gap-8 items-start">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#F97316]">TGVmax · MAX JEUNE · MAX SENIOR</p>
            <h1 className="mt-3 text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.1]">Simulateur TGVmax</h1>
            {SIM_INTRO.map((t) => (
              <p key={t} className="mt-4 text-slate-600 text-lg leading-relaxed max-w-2xl">
                {t}
              </p>
            ))}
          </div>
          <div className="bg-white rounded-2xl shadow-lg border border-slate-100 p-6 space-y-4">
            <AutocompleteInput
              key={`from-${swapKey}`}
              id="sim-input-from"
              label="Départ"
              placeholder="D'où partez-vous ?"
              icon="trip_origin"
              initialValue={fromQuery}
              onSelect={setSelectedFrom}
              onQueryChange={setFromQuery}
              onSubmit={submit}
            />
            <div className="relative">
              <SwapButton
                onClick={swap}
                disabled={!fromQuery.trim() && !toQuery.trim()}
                className="absolute z-10 right-6 -top-2 -translate-y-1/2 rotate-90 hover:!text-[#F97316] hover:!border-[#F97316]"
              />
              <AutocompleteInput
                key={`to-${swapKey}`}
                id="sim-input-to"
                label="Arrivée (facultatif)"
                placeholder="Toutes les destinations"
                icon="location_on"
                initialValue={toQuery}
                onSelect={setSelectedTo}
                onQueryChange={setToQuery}
                onSubmit={submit}
              />
            </div>
            <button
              onClick={submit}
              disabled={!canSearch}
              className={`w-full py-4 px-6 rounded-xl font-bold text-white transition-colors flex items-center justify-center gap-2 ${
                canSearch ? 'bg-[#F97316] hover:bg-[#EA8514]' : 'bg-slate-300 cursor-not-allowed'
              }`}
            >
              <span className="material-symbols-outlined text-xl">calendar_month</span>
              Voir le calendrier
            </button>
          </div>
        </div>
      </div>

      <main className="max-w-6xl mx-auto px-6 py-10 space-y-10">
        {query && (
          <section className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-xl font-extrabold">
                {query.to ? `Places MAX ${query.fromName} → ${query.toName}` : `Destinations directes avec places MAX depuis ${query.fromName}`}
              </h2>
              <span className="text-sm text-slate-500">
                {done
                  ? `${openDays} jour${openDays > 1 ? 's' : ''} avec des places sur ${okDays.length} publiés`
                  : `Chargement… ${loaded.length}/${SIM_DAYS} jours`}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              {query.to
                ? 'Nombre de trains directs avec au moins une place MAX, y compris en changement de siège dans le même train (sans correspondance). Cliquez sur un jour pour voir les trains.'
                : 'Nombre de destinations directes avec au moins une place MAX. Cliquez sur un jour pour les voir sur la carte.'}
              {builtAt && ` Disponibilités SNCF compilées le ${new Date(builtAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}.`}
            </p>
            <Calendar query={query} days={days} start={start} />
            {done && okDays.length > 0 && openDays === 0 && (
              <p className="mt-4 text-sm text-slate-600">
                Aucune place MAX sur ce trajet dans les jours publiés. Essayez sans gare d'arrivée pour voir toutes les
                destinations ouvertes depuis {query.fromName}.
              </p>
            )}
          </section>
        )}

        <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {SIM_SECTIONS.map((s) => (
            <div key={s.title}>
              <h2 className="text-lg font-extrabold">{s.title}</h2>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">{s.text}</p>
            </div>
          ))}
        </section>

        <section className="bg-orange-50 border border-orange-100 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
          <div>
            <h2 className="text-lg font-extrabold">Pas encore abonné ?</h2>
            <p className="mt-1 text-sm text-slate-600">
              L'abonnement MAX JEUNE (16-27 ans) se souscrit auprès de SNCF Voyageurs, sur SNCF Connect.
            </p>
          </div>
          <a
            href={MAX_JEUNE_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => track('clic-partenaire', { partenaire: 'max-jeune', source: 'simulateur' })}
            className="shrink-0 inline-flex items-center gap-2 bg-white border border-orange-200 hover:border-[#F97316] text-[#C2410C] px-5 py-3 rounded-xl text-sm font-bold transition-colors"
          >
            Voir l'abonnement MAX JEUNE
            <span className="material-symbols-outlined text-base">open_in_new</span>
          </a>
        </section>

        <section>
          <h2 className="text-xl font-extrabold">Questions fréquentes</h2>
          <dl className="mt-3 divide-y divide-slate-100">
            {SIM_FAQ.map((f) => (
              <div key={f.question} className="py-3">
                <dt className="font-bold text-slate-800">{f.question}</dt>
                <dd className="mt-1 text-sm text-slate-600">{f.answer}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-sm text-slate-600">
            Voir aussi : <Link to="/tgvmax" className="font-bold text-[#C2410C] hover:underline">rechercher un trajet TGVmax</Link> ·{' '}
            <Link to="/tgvmax/explorer" className="font-bold text-[#C2410C] hover:underline">la carte TGVmax</Link>
          </p>
          <p className="mt-4 text-xs text-slate-400">
            Site indépendant, sans lien avec SNCF Voyageurs. TGVmax, MAX JEUNE et MAX SENIOR sont des marques de SNCF
            Voyageurs.
          </p>
        </section>
      </main>
    </div>
  );
}
