// Suivi quotidien de TrainNomad : chaque matin (workflow .github/workflows/suivi-quotidien.yml), récupère les chiffres
// d'Umami (visites de la veille), de la Search Console (Google donne les chiffres avec 2 à 3 jours de retard) et l'état
// des données TGVmax, puis les ajoute au tableur Google Sheets de suivi, avec un avis « bien / stable / à revoir ».
//
// Secrets GitHub (à créer par le propriétaire du compte, jamais dans le code) :
//   UMAMI_API_KEY        clé d'API Umami Cloud (Paramètres → Clés d'API)
//   GOOGLE_SA_JSON       fichier JSON d'un compte de service Google Cloud (API Search Console et Sheets activées).
//                        L'adresse du compte de service doit être utilisateur de la propriété Search Console
//                        et éditeur du tableur.
// Variables GitHub :
//   SUIVI_SHEET_ID       identifiant du tableur (dans son adresse : /spreadsheets/d/<identifiant>/edit)
//   GSC_SITE             propriété Search Console (par défaut sc-domain:trainnomad.eu)
//   UMAMI_WEBSITE_ID     identifiant du site dans Umami (facultatif : celui de src/config.ts par défaut)
//
// Essai en local : node scripts/suivi-quotidien.mjs --dry-run  (affiche les lignes sans écrire dans le tableur)
import { gapi, google } from './google-api.mjs';

const DRY = process.argv.includes('--dry-run');
const env = (k, d = '') => process.env[k] || d;
const UMAMI_API = env('UMAMI_API_URL', 'https://api.umami.is/v1');
const UMAMI_KEY = env('UMAMI_API_KEY');
const UMAMI_SITE = env('UMAMI_WEBSITE_ID', '88798394-67c9-408f-a7fc-f4b33c91ee57'); // même valeur que src/config.ts
const GSC_SITE = env('GSC_SITE', 'sc-domain:trainnomad.eu');
const SHEET = env('SUIVI_SHEET_ID');
const TGVMAX_HEALTH = 'https://tgvmax-api.trainnomad.eu/health';

// ─── Dates (heure de Paris) ──────────────────────────────────────────────────
const parisDay = (offset) => {
  const d = new Date(Date.now() + offset * 86400000);
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(d); // AAAA-MM-JJ
};
const YESTERDAY = parisDay(-1);
const GSC_DAY = parisDay(-3);
// Bornes de la veille en heure de Paris, en millisecondes
const parisBounds = (day) => {
  const probe = new Date(`${day}T12:00:00Z`);
  const offsetH = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hour12: false }).format(probe)) - 12;
  const start = Date.parse(`${day}T00:00:00Z`) - offsetH * 3600000;
  return { startAt: start, endAt: start + 86400000 - 1 };
};

// ─── Umami ───────────────────────────────────────────────────────────────────
async function umami(path, params) {
  const res = await fetch(`${UMAMI_API}/websites/${UMAMI_SITE}/${path}?${new URLSearchParams(params)}`, {
    headers: { 'x-umami-api-key': UMAMI_KEY, accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`Umami ${path} : ${res.status} ${await res.text()}`);
  return res.json();
}
// Les versions d'Umami renvoient soit { pageviews: 12 }, soit { pageviews: { value: 12 } }
const num = (v) => (typeof v === 'object' && v !== null ? Number(v.value ?? 0) : Number(v ?? 0));

async function umamiDay() {
  if (!UMAMI_KEY || !UMAMI_SITE) return null;
  const range = parisBounds(YESTERDAY);
  const s = await umami('stats', range);
  const metrics = async (type, limit = 10) => {
    try {
      return await umami('metrics', { ...range, type, limit });
    } catch (e) {
      if (type === 'url') return umami('metrics', { ...range, type: 'path', limit }); // nom de l'Umami récent
      throw e;
    }
  };
  const [pages, sources, events, countries] = await Promise.all([
    metrics('url'), metrics('referrer'), metrics('event', 30), metrics('country', 5),
  ]);
  const visits = num(s.visits);
  return {
    visitors: num(s.visitors),
    visits,
    pageviews: num(s.pageviews),
    bounceRate: visits ? Math.round((num(s.bounces) / visits) * 100) : 0,
    avgSeconds: visits ? Math.round(num(s.totaltime) / visits) : 0,
    pages, sources, events, countries,
  };
}

// ─── Search Console ──────────────────────────────────────────────────────────
async function gscDay() {
  if (!(await google())) return null;
  const q = (body) =>
    gapi(`https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(GSC_SITE)}/searchAnalytics/query`, {
      method: 'POST',
      body: JSON.stringify({ startDate: GSC_DAY, endDate: GSC_DAY, ...body }),
    });
  const [total, queries, pages] = await Promise.all([
    q({}), q({ dimensions: ['query'], rowLimit: 15 }), q({ dimensions: ['page'], rowLimit: 10 }),
  ]);
  const t = total.rows?.[0] ?? { clicks: 0, impressions: 0, ctr: 0, position: 0 };
  return { ...t, queries: queries.rows ?? [], pages: pages.rows ?? [] };
}

// ─── TGVmax ──────────────────────────────────────────────────────────────────
async function tgvmax() {
  try {
    const h = await (await fetch(TGVMAX_HEALTH)).json();
    const ageH = Math.round((Date.now() - Date.parse(h.built_at)) / 3600000);
    return { builtAt: h.built_at, ageH };
  } catch {
    return { builtAt: 'injoignable', ageH: 999 };
  }
}

// ─── Tableur ─────────────────────────────────────────────────────────────────
const TABS = {
  Jour: ['Date', 'Visiteurs', 'Visites', 'Pages vues', 'Rebond %', 'Durée moy. (s)', 'Clics partenaires', 'Recherches trajet',
    'Recherches sans résultat', 'Simulateur TGVmax', 'Date GSC', 'Clics Google', 'Impressions', 'CTR %', 'Position moy.',
    'Données TGVmax (h)', 'Avis', 'À revoir'],
  Pages: ['Date', 'Page', 'Visiteurs'],
  Sources: ['Date', 'Source', 'Visiteurs'],
  'Événements': ['Date', 'Événement', 'Nombre'],
  'Requêtes Google': ['Date GSC', 'Requête', 'Clics', 'Impressions', 'CTR %', 'Position'],
  'Pages Google': ['Date GSC', 'Page', 'Clics', 'Impressions', 'CTR %', 'Position'],
};
const SHEETS_API = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET}`;

async function ensureTabs() {
  const meta = await gapi(`${SHEETS_API}?fields=sheets.properties.title`);
  const have = new Set(meta.sheets.map((s) => s.properties.title));
  const missing = Object.keys(TABS).filter((t) => !have.has(t));
  if (missing.length) {
    await gapi(`${SHEETS_API}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({ requests: missing.map((title) => ({ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } })) }),
    });
    for (const t of missing) await append(t, [TABS[t]]);
  }
}
async function append(tab, rows) {
  if (!rows.length) return;
  if (DRY) return console.log(`\n[${tab}]`, rows.map((r) => r.join(' | ')).join('\n'));
  await gapi(`${SHEETS_API}/values/${encodeURIComponent(`'${tab}'!A1`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
    method: 'POST',
    body: JSON.stringify({ values: rows }),
  });
}
async function previousDays() {
  if (DRY || !SHEET) return [];
  const r = await gapi(`${SHEETS_API}/values/${encodeURIComponent("'Jour'!A2:P")}`);
  return (r.values ?? []).slice(-7);
}

// ─── Avis : comparaison avec la moyenne des 7 jours précédents ───────────────
function verdict(day, prev) {
  const notes = [];
  const avg = (i) => {
    const v = prev.map((r) => Number(String(r[i] ?? '').replace(',', '.'))).filter(Number.isFinite);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  let score = 0;
  const cmp = (label, value, i, higherIsBetter = true) => {
    const a = avg(i);
    if (a === null || a === 0) return;
    const diff = (value - a) / a;
    if (Math.abs(diff) < 0.15) return;
    const good = higherIsBetter ? diff > 0 : diff < 0;
    score += good ? 1 : -1;
    if (!good) notes.push(`${label} ${diff > 0 ? '+' : ''}${Math.round(diff * 100)} % sur la moyenne 7 j`);
  };
  cmp('Visiteurs', day[1], 1);
  cmp('Clics partenaires', day[6], 6);
  cmp('Clics Google', day[11], 11);
  cmp('Impressions', day[12], 12);
  cmp('Position', day[14], 14, false);
  if (day[8] > 0) notes.push(`${day[8]} recherche(s) sans résultat`);
  if (day[15] > 30) { notes.push(`données TGVmax vieilles de ${day[15]} h`); score -= 1; }
  if (day[4] > 70) notes.push(`rebond ${day[4]} %`);
  const avis = prev.length < 3 ? 'pas assez d’historique' : score > 0 ? 'bien' : score < 0 || notes.length ? 'à revoir' : 'stable';
  return [avis, notes.join(' ; ')];
}

// ─── Programme ───────────────────────────────────────────────────────────────
const [u, g, t] = await Promise.all([
  umamiDay().catch((e) => (console.error(e.message), null)),
  gscDay().catch((e) => (console.error(e.message), null)),
  tgvmax(),
]);
const ev = (name) => num(u?.events?.find((e) => e.x === name)?.y);
const pct = (x) => Math.round(x * 1000) / 10;
const day = [
  YESTERDAY,
  u?.visitors ?? '', u?.visits ?? '', u?.pageviews ?? '', u?.bounceRate ?? '', u?.avgSeconds ?? '',
  ...(u ? [ev('clic-partenaire') + ev('clic-omio'), ev('recherche-trajet'), ev('recherche-vide'), ev('simulateur-tgvmax')] : ['', '', '', '']),
  g ? GSC_DAY : '', g?.clicks ?? '', g?.impressions ?? '', g ? pct(g.ctr) : '', g ? Math.round(g.position * 10) / 10 : '',
  t.ageH,
];
if (SHEET && !DRY) await ensureTabs();
day.push(...verdict(day, await previousDays()));

await append('Jour', [day]);
if (u) {
  await append('Pages', u.pages.map((p) => [YESTERDAY, p.x, p.y]));
  await append('Sources', u.sources.map((p) => [YESTERDAY, p.x || '(direct)', p.y]));
  await append('Événements', u.events.map((p) => [YESTERDAY, p.x, p.y]));
}
if (g) {
  const rows = (list) => list.map((r) => [GSC_DAY, r.keys[0], r.clicks, r.impressions, pct(r.ctr), Math.round(r.position * 10) / 10]);
  await append('Requêtes Google', rows(g.queries));
  await append('Pages Google', rows(g.pages));
}
console.log(`Suivi ${YESTERDAY} : ${day[1] || '?'} visiteurs, ${day[11] || '?'} clics Google (${GSC_DAY}), avis : ${day[16]}${day[17] ? ` (${day[17]})` : ''}`);
if (!u) console.log('Umami : non récupéré (UMAMI_API_KEY / UMAMI_WEBSITE_ID absents ou refusés)');
if (!g) console.log('Search Console : non récupérée (GOOGLE_SA_JSON absent ou refusé)');
