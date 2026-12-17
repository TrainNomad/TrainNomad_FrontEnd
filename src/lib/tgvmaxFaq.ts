// Questions fréquentes des pages « TGVmax depuis une ville », calculées sur le relevé des places MAX
// (public/tgvmax-depuis/<slug>.json ou calcul en direct) : uniquement des faits tirés des données.
// Commun à la page de l'application (src/pages/TgvmaxDepuis.tsx) et au prérendu (scripts/prerender.mjs).
// Aucune importation de valeur : le fichier est aussi chargé tel quel par Node dans le prérendu.
import type { MaxDestination, MaxFrom } from './tgvmaxDepuis';

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const list = (names: string[]) =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`;

const hours = (min: number) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
};

/** Samedis et dimanches de la période relevée */
function weekendDays(data: MaxFrom): string[] {
  const out: string[] = [];
  for (let i = 0; i < data.days; i++) {
    const d = addDays(data.start, i);
    const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (wd === 0 || wd === 6) out.push(d);
  }
  return out;
}

export function tgvmaxFaq(city: string, data: MaxFrom | null): { q: string; a: string }[] {
  if (!data || !data.destinations.length) return [];
  const dests = data.destinations;
  const n = dests.length;
  const faq: { q: string; a: string }[] = [];
  const period = `sur les ${data.days} jours relevés`;

  faq.push({
    q: `Combien de destinations TGVmax depuis ${city} ?`,
    a: `${n} destination${n > 1 ? 's' : ''} en train direct ${n > 1 ? 'ont' : 'a'} eu au moins une place MAX JEUNE ou MAX SENIOR ${period} au départ de ${city}. Les places changent chaque jour : la liste est recalculée chaque matin.`,
  });

  const byDays = [...dests].sort((a, b) => b.dates.length - a.dates.length || a.min_duration - b.min_duration);
  const everyDay = byDays.filter((d) => d.dates.length === data.days);
  faq.push({
    q: `Quelles destinations TGVmax ont des places tous les jours depuis ${city} ?`,
    a: everyDay.length
      ? `${everyDay.length > 1 ? 'Ces destinations avaient' : 'Cette destination avait'} au moins une place MAX chaque jour ${period} : ${list([...everyDay.slice(0, 8).map((d) => d.name), ...(everyDay.length > 8 ? [`${everyDay.length - 8} autres`] : [])])}.`
      : `Aucune destination n'avait de place MAX tous les jours ${period}. Les plus régulières : ${list(byDays.slice(0, 5).map((d) => `${d.name} (${d.dates.length} jours)`))}.`,
  });

  const quick = dests.filter((d) => d.min_duration <= 120).sort((a, b) => a.min_duration - b.min_duration);
  if (quick.length) {
    faq.push({
      q: `Où partir avec TGVmax en moins de 2 heures depuis ${city} ?`,
      a: `En train direct, à moins de 2 heures de ${city} : ${list([...quick.slice(0, 8).map((d) => `${d.name} (${hours(d.min_duration)})`), ...(quick.length > 8 ? [`${quick.length - 8} autres`] : [])])}.`,
    });
  }

  const we = weekendDays(data);
  if (we.length) {
    const weSet = new Set(we);
    const ranked = dests
      .map((d) => ({ d, k: d.dates.filter((x) => weSet.has(x)).length }))
      .filter((x) => x.k > 0)
      .sort((a, b) => b.k - a.k || a.d.min_duration - b.d.min_duration);
    faq.push({
      q: `Où partir le week-end avec TGVmax depuis ${city} ?`,
      a: ranked.length
        ? `Sur les ${we.length} jours de week-end de la période, les destinations avec le plus de samedis et dimanches disponibles : ${list(ranked.slice(0, 6).map(({ d, k }) => `${d.name} (${k} sur ${we.length})`))}.`
        : `Aucune place MAX en direct n'était disponible un samedi ou un dimanche ${period}.`,
    });
  }

  const abroad: MaxDestination[] = dests.filter((d) => d.country && d.country !== 'FR');
  if (abroad.length) {
    faq.push({
      q: `Peut-on aller à l'étranger avec TGVmax depuis ${city} ?`,
      a: `Oui, ${abroad.length > 1 ? 'ces destinations hors de France avaient' : 'cette destination hors de France avait'} des places MAX en direct ${period} : ${list(abroad.map((d) => d.name))}.`,
    });
  }
  return faq;
}
