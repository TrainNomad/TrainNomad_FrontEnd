// Tests du contrôle des PDF.  Lancer : node --experimental-strip-types --test supabase/functions/_shared/pdf.test.ts
// (ou : deno test supabase/functions/_shared/pdf.test.ts)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPdf, cleanFilename } from './pdf.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const MAX = 10 * 1024 * 1024;
const minimalPdf = '%PDF-1.7\n%âãÏÓ\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';

test('PDF minimal accepté', () => {
  assert.deepEqual(checkPdf(enc(minimalPdf), MAX), { ok: true });
});

test('PDF 2.0 accepté', () => {
  assert.deepEqual(checkPdf(enc(minimalPdf.replace('1.7', '2.0')), MAX), { ok: true });
});

test('octets avant l’en-tête refusés', () => {
  assert.deepEqual(checkPdf(enc('\n' + minimalPdf), MAX), { ok: false, reason: 'not_pdf' });
});

test('fichier vide refusé', () => {
  assert.deepEqual(checkPdf(new Uint8Array(), MAX), { ok: false, reason: 'empty' });
});

test('fichier trop gros refusé', () => {
  assert.deepEqual(checkPdf(enc(minimalPdf), 10), { ok: false, reason: 'too_large' });
});

test('image renommée en .pdf refusée (contenu réel contrôlé)', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  assert.deepEqual(checkPdf(png, MAX), { ok: false, reason: 'not_pdf' });
});

test('fichier hybride HTML/PDF refusé', () => {
  assert.deepEqual(checkPdf(enc('<html><script>alert(1)</script>' + minimalPdf), MAX), { ok: false, reason: 'not_pdf' });
});

test('version invalide refusée', () => {
  assert.deepEqual(checkPdf(enc(minimalPdf.replace('%PDF-1.7', '%PDF-x.y')), MAX), { ok: false, reason: 'not_pdf' });
});

test('PDF tronqué (sans %%EOF) refusé', () => {
  assert.deepEqual(checkPdf(enc(minimalPdf.replace('%%EOF', '')), MAX), { ok: false, reason: 'truncated' });
});

test('données après %%EOF tolérées (moins de 2 048 octets)', () => {
  assert.deepEqual(checkPdf(enc(minimalPdf + '\0'.repeat(1000)), MAX), { ok: true });
});

test('nom de fichier : chemin retiré, caractères de contrôle et bidi supprimés', () => {
  assert.equal(cleanFilename('C:\\Users\\moi\\Billet SNCF.pdf'), 'Billet SNCF.pdf');
  assert.equal(cleanFilename('../../etc/passwd'), 'passwd');
  assert.equal(cleanFilename('billet\u202Efdp.exe'), 'billetfdp.exe');
  assert.equal(cleanFilename('a\u0000b\nc.pdf'), 'abc.pdf');
  assert.equal(cleanFilename(''), 'billet.pdf');
  assert.equal(cleanFilename(undefined), 'billet.pdf');
  assert.equal(cleanFilename('x'.repeat(300) + '.pdf').length, 200);
});
