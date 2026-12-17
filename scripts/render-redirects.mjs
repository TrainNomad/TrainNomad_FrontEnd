// Met à jour, dans render.yaml, les redirections 301 « sans / final » -> « avec / final » des pages de liaison
// (/train/paris-lyon -> /train/paris-lyon/) et TGVmax par ville. Sans elles, l'adresse sans / tombe sur la règle
// /* -> /index.html : Google y voyait la page d'accueil (canonique /), une fausse page en double.
// Règles exactes, une par page : Render n'applique pas de règle quand un fichier existe à l'adresse (la forme
// avec / sert train/<slug>/index.html), donc pas de boucle. À relancer après l'ajout de liaisons :
//   node scripts/render-redirects.mjs   (lit src/lib/seoPagesData.json, écrit par scripts/seo-pages.mjs)
import { readFileSync, writeFileSync } from 'node:fs';

const START = '      # >>> redirections sans / final (scripts/render-redirects.mjs)';
const END = '      # <<< redirections sans / final';
const file = new URL('../render.yaml', import.meta.url);
const yaml = readFileSync(file, 'utf8');
const nl = yaml.includes('\r\n') ? '\r\n' : '\n';
const seo = JSON.parse(readFileSync(new URL('../src/lib/seoPagesData.json', import.meta.url), 'utf8'));
const paths = [...seo.liaisons.map((l) => `/train/${l.slug}`), ...seo.tgvmax.map((c) => `/tgvmax/depuis/${c.slug}`)];
const block = [
  START,
  ...paths.flatMap((p) => ['      - type: redirect', `        source: ${p}`, `        destination: ${p}/`]),
  END,
].join(nl);

let out;
if (yaml.includes(START)) {
  out = yaml.slice(0, yaml.indexOf(START)) + block + yaml.slice(yaml.indexOf(END) + END.length);
} else {
  // Avant la dernière règle (/* -> /index.html), qui doit rester en dernier
  const anchor = '      # Tout le reste';
  if (!yaml.includes(anchor)) throw new Error('render.yaml : règle finale « Tout le reste » introuvable');
  out = yaml.replace(anchor, block + nl + anchor);
}
writeFileSync(file, out);
console.log(`render.yaml : ${paths.length} redirections sans / final`);
