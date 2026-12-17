// Agent d'indexation Google (workflow .github/workflows/indexation-google.yml, chaque jour et après un déploiement) :
//  1. renvoie le sitemap à la Search Console (Google le relit plus tôt) ;
//  2. contrôle chaque page du sitemap avec l'API d'inspection d'URL (état dans l'index, dernière exploration) ;
//  3. écrit l'état dans l'onglet « Indexation » du tableur de suivi, et la liste des pages à demander à la main.
//
// Ce que Google ne permet pas : demander l'indexation d'une page ordinaire par API. L'API Indexing est réservée aux
// offres d'emploi et aux vidéos en direct ; le bouton « Demander l'indexation » de la Search Console reste manuel
// (une dizaine par jour). Le script choisit donc les pages à demander en priorité.
//
// Mêmes secrets et variables que scripts/suivi-quotidien.mjs. Le compte de service doit être utilisateur « Complet »
// de la propriété Search Console pour renvoyer le sitemap (« Restreint » suffit pour l'inspection).
// Essai : node scripts/indexation-google.mjs --dry-run [--max=20]
import { gapi, google } from './google-api.mjs';

const DRY = process.argv.includes('--dry-run');
const MAX = Number(process.argv.find((a) => a.startsWith('--max='))?.slice(6) ?? 1500); // quota Google : 2 000 / jour
const SITE = 'https://trainnomad.eu';
const GSC_SITE = process.env.GSC_SITE || 'sc-domain:trainnomad.eu';
const SHEET = process.env.SUIVI_SHEET_ID || '';
const SITEMAP = `${SITE}/sitemap-pages.xml`;
const TODAY = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date());
const PER_DAY_MANUAL = 10;

if (!(await google())) {
  console.log('GOOGLE_SA_JSON absent : rien à faire.');
  process.exit(DRY ? 0 : 1);
}
const site = encodeURIComponent(GSC_SITE);

// 1. Sitemap
try {
  if (!DRY) await gapi(`https://www.googleapis.com/webmasters/v3/sites/${site}/sitemaps/${encodeURIComponent(SITEMAP)}`, { method: 'PUT' });
  console.log(`Sitemap renvoyé : ${SITEMAP}`);
} catch (e) {
  console.error(`Sitemap non renvoyé (le compte de service doit être utilisateur « Complet ») : ${e.message}`);
}

// 2. Inspection de chaque page (pages importantes d'abord : ordre du sitemap, par priorité)
const xml = await (await fetch(SITEMAP)).text();
const urls = [...xml.matchAll(/<url><loc>([^<]+)<\/loc>(?:<priority>([\d.]+)<\/priority>)?/g)]
  .map((m) => ({ url: m[1], priority: Number(m[2] ?? 0.5) }))
  .sort((a, b) => b.priority - a.priority)
  .slice(0, MAX);

const results = [];
for (const { url, priority } of urls) {
  try {
    const r = await gapi('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
      method: 'POST',
      body: JSON.stringify({ inspectionUrl: url, siteUrl: GSC_SITE, languageCode: 'fr-FR' }),
    });
    const s = r.inspectionResult?.indexStatusResult ?? {};
    results.push({
      url, priority,
      verdict: s.verdict ?? '',
      coverage: s.coverageState ?? '',
      lastCrawl: s.lastCrawlTime ? s.lastCrawlTime.slice(0, 10) : '',
      canonical: s.googleCanonical && s.googleCanonical !== url ? s.googleCanonical : '',
    });
  } catch (e) {
    results.push({ url, priority, verdict: 'ERREUR', coverage: e.message.slice(0, 120), lastCrawl: '', canonical: '' });
    if (/429|quota/i.test(e.message)) break;
  }
  await new Promise((r) => setTimeout(r, 120)); // limite Google : 600 inspections par minute
}

// 3. Pages à demander à la main : non indexées, les plus importantes et jamais explorées d'abord
const notIndexed = results.filter((r) => r.verdict !== 'PASS' && r.verdict !== 'ERREUR');
const todo = [...notIndexed]
  .sort((a, b) => b.priority - a.priority || Number(!!a.lastCrawl) - Number(!!b.lastCrawl))
  .slice(0, PER_DAY_MANUAL);
const indexed = results.filter((r) => r.verdict === 'PASS').length;
console.log(`Inspection ${TODAY} : ${indexed} indexées sur ${results.length}, ${notIndexed.length} non indexées.`);
const byCoverage = {};
for (const r of notIndexed) byCoverage[r.coverage] = (byCoverage[r.coverage] ?? 0) + 1;
for (const [k, n] of Object.entries(byCoverage)) console.log(`  ${n} × ${k}`);
console.log(`À demander aujourd'hui dans la Search Console (${todo.length}) :\n${todo.map((r) => `  ${r.url}`).join('\n')}`);

// 4. Tableur : onglet « Indexation » réécrit chaque jour, onglet « Indexation historique » complété
if (SHEET && !DRY) {
  const API = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET}`;
  const meta = await gapi(`${API}?fields=sheets.properties.title`);
  const have = new Set(meta.sheets.map((s) => s.properties.title));
  const add = ['Indexation', 'Indexation historique'].filter((t) => !have.has(t));
  if (add.length) {
    await gapi(`${API}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({ requests: add.map((title) => ({ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } })) }),
    });
    if (add.includes('Indexation historique')) {
      await gapi(`${API}/values/${encodeURIComponent("'Indexation historique'!A1")}:append?valueInputOption=USER_ENTERED`, {
        method: 'POST',
        body: JSON.stringify({ values: [['Date', 'Pages contrôlées', 'Indexées', 'Non indexées', 'Détail']] }),
      });
    }
  }
  const todoSet = new Set(todo.map((r) => r.url));
  const rows = [
    ['Page', 'Priorité', 'État', 'Détail Google', 'Dernière exploration', 'Canonique choisie par Google', 'À demander', `Contrôle du ${TODAY}`],
    ...results.map((r) => [r.url, r.priority, r.verdict === 'PASS' ? 'indexée' : r.verdict === 'ERREUR' ? 'erreur' : 'non indexée',
      r.coverage, r.lastCrawl, r.canonical, todoSet.has(r.url) ? 'oui' : '', '']),
  ];
  await gapi(`${API}/values/${encodeURIComponent("'Indexation'!A:H")}:clear`, { method: 'POST', body: '{}' });
  await gapi(`${API}/values/${encodeURIComponent("'Indexation'!A1")}?valueInputOption=USER_ENTERED`, {
    method: 'PUT',
    body: JSON.stringify({ values: rows }),
  });
  await gapi(`${API}/values/${encodeURIComponent("'Indexation historique'!A1")}:append?valueInputOption=USER_ENTERED`, {
    method: 'POST',
    body: JSON.stringify({
      values: [[TODAY, results.length, indexed, notIndexed.length, Object.entries(byCoverage).map(([k, n]) => `${n} ${k}`).join(' ; ')]],
    }),
  });
  console.log('Tableur mis à jour (onglets Indexation et Indexation historique).');
}
