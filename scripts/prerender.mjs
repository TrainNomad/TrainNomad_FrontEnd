// Après `vite build` : écrit une page HTML par URL dans dist/ (titre, description, URL canonique,
// balises de partage et texte de la page), pour les robots et les aperçus de liens qui n'exécutent
// pas JavaScript. Le navigateur charge ensuite l'application, qui remplace ce contenu.
// Render sert ces fichiers avant d'appliquer la réécriture /* -> /index.html (render.yaml).
// API des guides injoignable : seules les pages fixes sont générées.
// Pages des liaisons et TGVmax par ville : relevés de scripts/seo-pages.mjs (src/lib/seoPagesData.json, public/).
// Lancé avec node --experimental-strip-types : les textes des liaisons sont ceux de l'application.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { formatDuration } from '../src/lib/format.ts';
import { guideTitle } from '../src/lib/guideTitle.ts';
import { liaisonDescription, liaisonFaq, liaisonHow, liaisonTips, liaisonTitle, splitJourneys, summarize, surveyDateFr } from '../src/lib/liaisons.ts';
import { TGVMAX_QUESTIONS, TGVMAX_STEPS } from '../src/lib/tgvmaxContent.ts';
import { MAX_JEUNE_URL, SIM_FAQ, SIM_INTRO, SIM_SECTIONS } from '../src/lib/simulateurTgvmax.ts';
import { tgvmaxFaq } from '../src/lib/tgvmaxFaq.ts';

const SITE = 'https://trainnomad.eu';
const SITE_NAME = 'TrainNomad.eu';
const GUIDES_API = process.env.VITE_GUIDES_API_URL || 'https://guides-api.trainnomad.eu';
const DIST = new URL('../dist/', import.meta.url);
const PAGES = JSON.parse(readFileSync(new URL('../src/lib/pageMeta.json', import.meta.url), 'utf8'));
const FAQ = JSON.parse(readFileSync(new URL('../src/lib/faq.json', import.meta.url), 'utf8'));
const SEO = JSON.parse(readFileSync(new URL('../src/lib/seoPagesData.json', import.meta.url), 'utf8'));
const CARTES = existsSync(new URL('../src/lib/cartes.json', import.meta.url))
  ? JSON.parse(readFileSync(new URL('../src/lib/cartes.json', import.meta.url), 'utf8'))
  : { cities: [] };
// Pays et villes masqués temporairement (src/lib/masques.json) : ni page, ni lien, ni image
const MASQUES = JSON.parse(readFileSync(new URL('../src/lib/masques.json', import.meta.url), 'utf8'));
const hiddenPlace = (p) => MASQUES.pays.includes(p.country) || MASQUES.lieux.includes(p.id);
SEO.liaisons = SEO.liaisons.filter((l) => !hiddenPlace(l.from) && !hiddenPlace(l.to));
const hiddenNames = CARTES.cities.filter(hiddenPlace).map((c) => c.name);
const dropNames = (text) => text.replace(/: (.+)$/, (_, list) => `: ${list.split(', ').filter((n) => !hiddenNames.includes(n)).join(', ')}`);
CARTES.cities = CARTES.cities.filter((c) => !hiddenPlace(c)).map((c) => ({ ...c, maps: c.maps.map((m) => ({ ...m, alt: dropNames(m.alt) })) }));
const readPublic = (path) => JSON.parse(readFileSync(new URL(`../public/${path}`, import.meta.url), 'utf8'));

const NAV = [
  ['/trajets', 'Voyager'],
  ['/explorer', 'Explorer'],
  ['/guides', 'Guides'],
  ['/train', 'Liaisons en train'],
  ['/tgvmax', 'Outils TGVmax'],
  ['/a-propos', 'À propos'],
];

// Liaisons du pied de page de l'application (src/lib/footerLiaisons.json)
const FOOTER_LIAISONS = JSON.parse(readFileSync(new URL('../src/lib/footerLiaisons.json', import.meta.url), 'utf8'));
const LEGAL = [
  ['/comment-ca-marche', 'Comment ça marche'],
  ['/mentions-legales', 'Mentions légales'],
  ['/confidentialite', 'Confidentialité'],
  ['/conditions', 'Conditions'],
];

const template = readFileSync(new URL('index.html', DIST), 'utf8');
// Le script part de la page vide produite par `vite build` : il ne se relance pas sur un dist/ déjà traité.
if (!template.includes('<div id="root"></div>')) throw new Error('dist/index.html a déjà été traité : relancer `vite build` avant prerender');

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Remplace l'attribut `content` (ou `href`) d'une balise repérée par son début. */
function setTag(html, start, attr, value) {
  const re = new RegExp(`(${start}[^>]*?${attr}=")[^"]*(")`);
  if (!re.test(html)) throw new Error(`balise introuvable dans index.html : ${start}`);
  return html.replace(re, (_, before, after) => before + esc(value) + after);
}

/** Texte de la page, dans des classes déjà utilisées par l'application. */
function shell(body) {
  const nav = NAV.map(([href, label]) => `<a class="font-semibold underline" href="${href}">${label}</a>`).join(' · ');
  return [
    '<div class="max-w-4xl mx-auto px-6 py-16 font-display text-midnight">',
    `<p class="text-xl font-extrabold mb-10"><a href="/">${SITE_NAME}</a></p>`,
    body,
    `<nav class="mt-10 text-sm text-slate-500">${nav}</nav>`,
    ...FOOTER_LIAISONS.colonnes.map(
      (col) => `<nav class="mt-4 text-sm text-slate-500">${esc(col.titre)} : ${col.liens.map(([slug, label]) => `<a class="underline" href="/train/${esc(slug)}/">${esc(label)}</a>`).join(' · ')}</nav>`,
    ),
    `<nav class="mt-4 text-sm text-slate-500">${LEGAL.map(([href, label]) => `<a class="underline" href="${href}">${label}</a>`).join(' · ')}</nav>`,
    '</div>',
  ].join('\n');
}

const h1 = (text) => `<h1 class="text-4xl font-extrabold tracking-tight mb-6">${esc(text)}</h1>`;
const h2 = (text) => `<h2 class="text-2xl font-bold mt-10 mb-4">${esc(text)}</h2>`;
const p = (text) => `<p class="text-lg text-slate-600 mb-4">${esc(text)}</p>`;
const list = (items) =>
  items?.length
    ? `<ul class="text-slate-600 mb-4">${items
        .map((i) => `<li><strong>${esc(i.name ?? i.title)}</strong>${i.description ? ` — ${esc(i.description)}` : ''}</li>`)
        .join('')}</ul>`
    : '';

/**
 * Image d'aperçu des liens partagés : celle de la page (public/og/, scripts/og-images.py), sinon l'image du
 * site déjà présente dans index.html. Toutes font 1200 x 630, comme le déclarent og:image:width / height.
 */
function writePage(path, { title, description, body, jsonLd, image }) {
  const fullTitle = title ? `${title} · ${SITE_NAME}` : 'TrainNomad : trajets en train en Europe, correspondances et TGVmax';
  const url = SITE + path;
  let html = template.replace(/<title>[^<]*<\/title>/, `<title>${esc(fullTitle)}</title>`);
  html = setTag(html, '<meta name="description"', 'content', description);
  html = setTag(html, '<link rel="canonical"', 'href', url);
  html = setTag(html, '<meta property="og:url"', 'content', url);
  html = setTag(html, '<meta property="og:title"', 'content', fullTitle);
  html = setTag(html, '<meta property="og:description"', 'content', description);
  if (image) html = setTag(html, '<meta property="og:image"', 'content', SITE + image);
  html = html.replace('<div id="root"></div>', `<div id="root">${shell(body)}</div>`);
  // Données structurées : « < » écrit sous sa forme échappée, pour que le texte ne puisse pas refermer la balise <script>
  if (jsonLd) {
    const json = JSON.stringify(jsonLd).replace(/</g, String.fromCharCode(92) + 'u003c');
    html = html.replace('</head>', `  <script type="application/ld+json">${json}</script>\n  </head>`);
  }

  // "/tgvmax" comme "/train/paris-londres/" (barre finale : Render sert alors directement le fichier)
  const dir = new URL(path === '/' ? './' : `.${path.replace(/\/$/, '')}/`, DIST);
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL('index.html', dir), html);
}

function guideBody(g) {
  const days = (g.itinerary ?? [])
    .map((d) => h2(`Jour ${d.day} : ${d.title}`) + (d.description ? p(d.description) : '') + list(d.steps))
    .join('\n');
  const practical = (g.practical ?? []).map((x) => `<p class="text-slate-600 mb-4"><strong>${esc(x.title)}</strong> — ${esc(x.content)}</p>`).join('');
  // `sections[].content` : HTML rédigé dans les fichiers des guides, repris tel quel comme dans l'application
  const sections = (g.sections ?? []).map((s) => h2(s.title) + `<div class="text-slate-600 mb-4">${s.content ?? ''}</div>`).join('\n');
  return [
    h1(g.featured_title || `Guide ${g.name}`),
    g.featured_subtitle ? p(g.featured_subtitle) : '',
    g.introduction ? p(g.introduction) : p(g.description),
    g.essentials?.to_see?.length ? h2('À voir') + list(g.essentials.to_see) : '',
    g.essentials?.experiences?.length ? h2('Expériences') + list(g.essentials.experiences) : '',
    g.essentials?.mobility?.length ? h2('Se déplacer') + list(g.essentials.mobility) : '',
    days,
    sections,
    practical ? h2('Infos pratiques') + practical : '',
  ].join('\n');
}

// ─── Pages fixes ──────────────────────────────────────────────────────────────

let guides = [];
try {
  const res = await fetch(`${GUIDES_API}/guides`, { signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  guides = (await res.json()).guides ?? [];
} catch (err) {
  console.warn(`prerender : guides non générés (${err.message})`);
}

let count = 0;
for (const [path, page] of Object.entries(PAGES)) {
  if (page.prerender === false) continue;
  let body = h1(page.heading) + page.intro.map(p).join('\n');
  if (path === '/guides' && guides.length) {
    body += `<ul class="text-slate-600 mb-4">${guides
      .map((g) => `<li><a class="font-semibold underline" href="/guides/${esc(g.slug)}">${esc(g.name)}, ${esc(g.country)}</a> — ${esc(g.description)}</li>`)
      .join('')}</ul>`;
  }
  let jsonLd;
  // Cartes « Depuis <ville> » (Backend/gtfs/traces/cartes_villes.py) : les images, avec leur texte, pour Google Images
  let image = page.image;
  if (path === '/train' && CARTES.cities.length) {
    const maps = CARTES.cities.flatMap((c) => c.maps).filter((m) => m.image);
    if (maps.length) image = `/cartes/${maps[0].image}.webp`;
    body += maps
      .map((m) => `<figure class="mb-6"><img src="/cartes/${esc(m.image)}.webp" alt="${esc(m.alt)}" width="1600" height="1200" loading="lazy"><figcaption class="text-slate-600">${esc(m.title)}</figcaption></figure>`)
      .join('');
    jsonLd = {
      '@context': 'https://schema.org',
      '@graph': maps.map((m) => ({
        '@type': 'ImageObject',
        contentUrl: `${SITE}/cartes/${m.image}.webp`,
        name: m.title,
        description: m.alt,
        creditText: SITE_NAME,
        copyrightNotice: SITE_NAME,
      })),
    };
  }
  if (path === '/train' && SEO.liaisons.length) {
    body += `<ul class="text-slate-600 mb-4">${SEO.liaisons
      .map((l) => `<li><a class="font-semibold underline" href="/train/${esc(l.slug)}/">${esc(l.from.name)} → ${esc(l.to.name)}</a> — ${esc(formatDuration(l.summary.fastest_min))}, ${esc(liaisonHow(l.summary))}</li>`)
      .join('')}</ul>`;
  }
  // /tgvmax : mêmes textes que la page (src/lib/tgvmaxContent.ts), pages par ville et questions en FAQPage
  if (path === '/tgvmax') {
    body += h2('Complet en direct ? On trouve la place en deux billets.') +
      TGVMAX_STEPS.map((s) => `<h3 class="font-bold mt-6 mb-2">${esc(s.title)}</h3>${p(s.description)}`).join('');
    if (SEO.tgvmax.length) {
      body += h2('Places MAX au départ des grandes villes') + `<ul class="text-slate-600 mb-4">${SEO.tgvmax
        .map((c) => `<li><a class="font-semibold underline" href="/tgvmax/depuis/${esc(c.slug)}/">TGVmax depuis ${esc(c.name)}</a></li>`)
        .join('')}</ul>` + `<p class="text-lg text-slate-600 mb-4">Pas d'idée de destination ? La <a class="font-semibold underline" href="/tgvmax/explorer">carte TGVmax</a> montre toutes les destinations ouvertes un jour donné depuis votre gare. Pour voir les meilleurs jours sur un mois, utilisez le <a class="font-semibold underline" href="/tgvmax/simulateur">simulateur TGVmax</a>.</p>`;
    }
    body += h2('Avant de chercher votre place') +
      TGVMAX_QUESTIONS.map((q) => `<h3 class="font-bold mt-6 mb-2">${esc(q.question)}</h3>${p(q.answer)}`).join('') +
      p('Site indépendant, sans lien avec SNCF Voyageurs. TGVmax, MAX JEUNE et MAX SENIOR sont des marques de SNCF Voyageurs.');
    jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: TGVMAX_QUESTIONS.map((q) => ({ '@type': 'Question', name: q.question, acceptedAnswer: { '@type': 'Answer', text: q.answer } })),
    };
  }
  // /tgvmax/simulateur : textes et questions de src/lib/simulateurTgvmax.ts (le calendrier se calcule dans le navigateur)
  if (path === '/tgvmax/simulateur') {
    body += SIM_INTRO.map(p).join('') +
      SIM_SECTIONS.map((s) => h2(s.title) + p(s.text)).join('') +
      h2('Pas encore abonné ?') +
      `<p class="text-lg text-slate-600 mb-4">L'abonnement MAX JEUNE (16-27 ans) se souscrit auprès de SNCF Voyageurs, sur <a class="font-semibold underline" href="${MAX_JEUNE_URL}" rel="noopener">SNCF Connect</a>.</p>` +
      h2('Questions fréquentes') + SIM_FAQ.map((q) => `<h3 class="font-bold mt-6 mb-2">${esc(q.question)}</h3>${p(q.answer)}`).join('') +
      `<p class="text-lg text-slate-600 mb-4">Voir aussi : <a class="font-semibold underline" href="/tgvmax">rechercher un trajet TGVmax</a> · <a class="font-semibold underline" href="/tgvmax/explorer">la carte TGVmax</a>.</p>` +
      p('Site indépendant, sans lien avec SNCF Voyageurs. TGVmax, MAX JEUNE et MAX SENIOR sont des marques de SNCF Voyageurs.');
    jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: SIM_FAQ.map((q) => ({ '@type': 'Question', name: q.question, acceptedAnswer: { '@type': 'Answer', text: q.answer } })),
    };
  }
  // Accueil : questions fréquentes (src/lib/faq.json), en texte et en données structurées FAQPage
  if (path === '/') {
    body += h2('Questions fréquentes') + FAQ.map((f) => `<h3 class="font-bold mt-6 mb-2">${esc(f.question)}</h3>${p(f.answer)}`).join('');
    jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: FAQ.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })),
    };
  }
  // À propos : lien vers le détail du fonctionnement, et le créateur du site en données structurées (Person),
  // relié à l'Organization déclarée dans index.html (@id). Faits repris de la page (src/pages/about.tsx).
  if (path === '/a-propos') {
    body += `<p class="text-lg text-slate-600 mb-4">Voir aussi : <a class="font-semibold underline" href="/comment-ca-marche">Comment ça marche</a> · <a class="font-semibold underline" href="/mentions-legales">mentions légales et sources des données</a>.</p>`;
    body = body.replace('</h1>', `</h1><p class="text-lg text-slate-600 mb-4">Créé et développé par <a class="font-semibold underline" href="https://www.linkedin.com/in/goulvenrobin/" rel="me noopener" title="Goulven Robin sur LinkedIn">Goulven Robin</a></p>`);
    jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'AboutPage',
      url: 'https://trainnomad.eu/a-propos',
      inLanguage: 'fr',
      about: { '@id': 'https://trainnomad.eu/#organization' },
      mainEntity: {
        '@type': 'Person',
        '@id': 'https://trainnomad.eu/a-propos#goulven-robin',
        name: 'Goulven Robin',
        url: 'https://trainnomad.eu/a-propos',
        sameAs: ['https://www.linkedin.com/in/goulvenrobin/'],
        description: 'Créateur et développeur de TrainNomad',
        image: 'https://trainnomad.eu/assets/about/goulven_robin_v2.webp',
        affiliation: { '@type': 'CollegeOrUniversity', name: 'Arts et Métiers (campus d\'Angers)' },
      },
    };
  }
  writePage(path, { title: page.title, description: page.description, body, jsonLd, image });
  count++;
}

// ─── Un fichier par guide ─────────────────────────────────────────────────────

for (const { slug } of guides) {
  try {
    const res = await fetch(`${GUIDES_API}/guides/${slug}`, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const g = await res.json();
    // image produite par scripts/og-images.py ; guide ajouté depuis : aperçu général du site
    const image = existsSync(new URL(`og/guides/${slug}.jpg`, DIST)) ? `/og/guides/${slug}.jpg` : undefined;
    if (!image) console.warn(`prerender : pas d'image d'aperçu pour le guide ${slug} (python scripts/og-images.py)`);
    writePage(`/guides/${slug}`, { title: guideTitle(g), description: g.description, body: guideBody(g), image });
    count++;
  } catch (err) {
    console.warn(`prerender : guide ${slug} ignoré (${err.message})`);
  }
}

// ─── Pages générées chaque semaine (scripts/seo-pages.mjs) ─────────────────────
// Adresses avec barre finale : servies directement par Render, sans règle dans render.yaml.

const dateFr = (date) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const hhmm = (iso) => iso.slice(11, 16);

for (const l of SEO.liaisons) {
  let day = null;
  try {
    day = readPublic(`liaisons/${l.slug}.json`);
  } catch {
    // relevé absent : la page garde le résumé
  }
  const { summary: s } = l;
  const row = (j) => {
    const how = j.transfers === 0 ? 'direct' : `${j.transfers} correspondance${j.transfers > 1 ? 's' : ''}`;
    const trains = [...new Set(j.trains.map((t) => t.type))].join(', ');
    return `<li>${hhmm(j.departure)} → ${hhmm(j.arrival)} · ${esc(formatDuration(j.duration_min))} · ${esc(how)} · ${esc(trains)}</li>`;
  };
  // Trajets comparables au plus rapide d'abord, itinéraires beaucoup plus longs à part (comme la page de l'application)
  const { main, slow } = splitJourneys(day?.journeys ?? []);
  const rows = main.map(row).join('');
  const slowRows = slow.map(row).join('');
  const reverse = SEO.liaisons.find((o) => o.from.id === l.to.id && o.to.id === l.from.id);
  const others = SEO.liaisons.filter((o) => o.slug !== l.slug && (o.from.id === l.from.id || o.to.id === l.to.id));
  // Mêmes questions que la page de l'application (src/pages/Liaison.tsx), calculées sur la même journée
  const faq = liaisonFaq(l.from.name, l.to.name, (day && summarize(day.journeys)) || s, day?.journeys);
  const body = [
    h1(`Train ${l.from.name} → ${l.to.name}`),
    p(`${formatDuration(s.fastest_min)} au plus rapide, ${liaisonHow(s)}. Premier départ à ${s.first}, dernier à ${s.last}.`),
    p(`Trains : ${s.train_types.join(', ')}.`),
    // Résumé en tableau, comme les quatre cases en tête de la page de l'application
    `<table class="text-slate-600 mb-4"><tbody>` +
      [
        ['Trajet le plus rapide', formatDuration(s.fastest_min)],
        s.direct > 0 ? ['Trains directs', `${s.direct} par jour`] : ['Correspondances', `${s.min_transfers} au minimum`],
        ['Trajets dans la journée', String(s.count)],
        ['Premier et dernier départ', `${s.first} – ${s.last}`],
      ]
        .map(([k, v]) => `<tr><th scope="row" class="text-left pr-4">${esc(k)}</th><td>${esc(v)}</td></tr>`)
        .join('') +
      `</tbody></table>`,
    rows
      ? h2(`Les trains du ${dateFr(day.date)}`) +
        p(`Horaires relevés le ${surveyDateFr(day.built_at)} dans les données des compagnies.`) +
        `<ul class="text-slate-600 mb-4">${rows}</ul>` +
        (slowRows ? h2('Itinéraires plus longs') + `<ul class="text-slate-600 mb-4">${slowRows}</ul>` : '')
      : '',
    l.guide ? `<p class="text-lg text-slate-600 mb-4"><a class="underline" href="/guides/${esc(l.guide)}">Guide de ${esc(l.to.name)}</a></p>` : '',
    (() => {
      const tips = liaisonTips(l.from.name, l.to.name, day?.journeys);
      return tips.length ? h2('Bon à savoir') + tips.map((t) => `<h3 class="font-bold mt-4">${esc(t.title)}</h3>` + p(t.text)).join('') : '';
    })(),
    h2('Questions fréquentes') + faq.map(({ q, a }) => `<h3 class="font-bold mt-4">${esc(q)}</h3>` + p(a)).join(''),
    reverse
      ? `<p class="text-lg text-slate-600 mb-4">Dans l'autre sens : <a class="font-semibold underline" href="/train/${esc(reverse.slug)}/">train ${esc(reverse.from.name)} → ${esc(reverse.to.name)}</a></p>`
      : '',
    others.length
      ? h2('Autres liaisons') +
        `<ul class="text-slate-600 mb-4">${others.map((o) => `<li><a class="underline" href="/train/${esc(o.slug)}/">${esc(o.from.name)} → ${esc(o.to.name)}</a></li>`).join('')}</ul>`
      : '',
  ].join('\n');
  writePage(`/train/${l.slug}/`, {
    title: liaisonTitle(l.from.name, l.to.name, s, day?.journeys),
    description: liaisonDescription(l.from.name, l.to.name, s, day?.journeys),
    body,
    image: '/og/trajets.jpg',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faq.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
    },
  });
  count++;
}

for (const c of SEO.tgvmax) {
  let data = null;
  try {
    data = readPublic(`tgvmax-depuis/${c.slug}.json`);
  } catch {
    // relevé absent
  }
  const rows = (data?.destinations ?? [])
    .slice(0, 60)
    .map((d) => `<li>${esc(d.name)} — direct en ${esc(formatDuration(d.min_duration))}, places ${d.dates.length} jour${d.dates.length > 1 ? 's' : ''} sur ${data.days}</li>`)
    .join('');
  const faq = tgvmaxFaq(c.name, data);
  const body = [
    h1(`Où partir avec TGVmax depuis ${c.name} ?`),
    p(`Les destinations en train direct avec des places MAX JEUNE et MAX SENIOR à 0 € au départ de ${c.name}, jour par jour, d'après les données ouvertes de SNCF Voyageurs mises à jour chaque matin.`),
    rows ? h2(`Relevé du ${dateFr(data.start)}`) + `<ul class="text-slate-600 mb-4">${rows}</ul>` : '',
    faq.length ? h2('Questions fréquentes') + faq.map(({ q, a }) => `<h3 class="font-bold mt-4">${esc(q)}</h3>` + p(a)).join('') : '',
    `<p class="text-lg text-slate-600 mb-4">Voir aussi : <a class="font-semibold underline" href="/tgvmax/simulateur">le simulateur TGVmax</a> · <a class="font-semibold underline" href="/tgvmax/explorer">la carte TGVmax</a> · ${SEO.tgvmax.filter((o) => o.slug !== c.slug).map((o) => `<a class="underline" href="/tgvmax/depuis/${esc(o.slug)}/">depuis ${esc(o.name)}</a>`).join(' · ')}</p>`,
    p('Site indépendant, sans lien avec SNCF Voyageurs. TGVmax, MAX JEUNE et MAX SENIOR sont des marques de SNCF Voyageurs.'),
  ].join('\n');
  writePage(`/tgvmax/depuis/${c.slug}/`, {
    title: `TGVmax depuis ${c.name} : destinations avec places MAX JEUNE`,
    description: `Où partir avec TGVmax depuis ${c.name} ? Les destinations directes avec des places MAX JEUNE et MAX SENIOR dans les 30 prochains jours, mises à jour chaque matin.`,
    body,
    image: '/og/tgvmax.jpg',
    jsonLd: faq.length
      ? {
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: faq.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
        }
      : undefined,
  });
  count++;
}

// Sans règle de réécriture dans render.yaml, Render sert l'accueil à la place de la page générée.
const renderYaml = readFileSync(new URL('../render.yaml', import.meta.url), 'utf8');
const paths = [...Object.keys(PAGES).filter((path) => path !== '/' && PAGES[path].prerender !== false), ...guides.map((g) => `/guides/${g.slug}`)];
const missing = paths.filter((path) => !renderYaml.includes(`destination: ${path}/index.html`));
if (missing.length) console.warn(`prerender : règle de réécriture absente de render.yaml pour ${missing.join(', ')}`);

console.log(`prerender : ${count} pages HTML écrites dans dist/`);
