// Prévient les moteurs compatibles IndexNow (Bing, Yandex, Seznam, Naver…) que les pages du site ont changé.
// À lancer après un déploiement sur trainnomad.eu : node scripts/indexnow.mjs
// Le fichier de clé public/35551ff236a78678f3d5ba0b9c4cc423.txt doit être en ligne (il prouve que le site nous appartient).
// Sans argument : toutes les URL du sitemap en ligne. Avec des arguments : seulement ces URL.
const KEY = '35551ff236a78678f3d5ba0b9c4cc423';
const SITE = 'https://trainnomad.eu';

let urls = process.argv.slice(2);
if (!urls.length) {
  const xml = await (await fetch(`${SITE}/sitemap-pages.xml`)).text();
  urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
}
const key = await fetch(`${SITE}/${KEY}.txt`);
if (!key.ok || (await key.text()).trim() !== KEY) {
  console.error(`Fichier de clé introuvable sur ${SITE}/${KEY}.txt : déployer le site avant de lancer ce script.`);
  process.exit(1);
}
const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: 'trainnomad.eu', key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList: urls }),
});
// 200 ou 202 : reçu. 403 : clé non valide. 422 : URL hors du site.
console.log(`IndexNow : ${urls.length} URL envoyées, réponse HTTP ${res.status}`);
if (res.status >= 300) process.exit(1);
