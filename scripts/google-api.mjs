// Accès aux API Google (Search Console, Sheets) avec le compte de service du secret GOOGLE_SA_JSON :
// jeton d'accès obtenu en signant un JWT, sans dépendance. Utilisé par suivi-quotidien.mjs et indexation-google.mjs.
import { createSign } from 'node:crypto';

const SCOPES = ['https://www.googleapis.com/auth/webmasters', 'https://www.googleapis.com/auth/spreadsheets'];
let token = null;

/** Jeton d'accès, ou null si GOOGLE_SA_JSON est absent. */
export async function google() {
  if (token) return token;
  const sa = JSON.parse(process.env.GOOGLE_SA_JSON || 'null');
  if (!sa) return null;
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: sa.client_email,
    scope: SCOPES.join(' '),
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`;
  const sig = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  });
  if (!res.ok) throw new Error(`Google, jeton refusé : ${res.status} ${await res.text()}`);
  token = (await res.json()).access_token;
  return token;
}

export async function gapi(url, init = {}) {
  const t = await google();
  if (!t) throw new Error('GOOGLE_SA_JSON absent');
  const res = await fetch(url, { ...init, headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json', ...init.headers } });
  if (!res.ok) throw new Error(`${url} : ${res.status} ${await res.text()}`);
  return res.status === 204 ? {} : res.json().catch(() => ({}));
}
