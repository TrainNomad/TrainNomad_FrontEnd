// Contrôle d'un fichier envoyé comme billet PDF, sur son contenu réel (jamais sur l'extension ni sur le type
// annoncé par le navigateur). Le fichier n'est ni modifié ni réencodé : les codes de contrôle restent intacts.
// Module sans dépendance Deno : testé aussi sous Node (supabase/functions/_shared/pdf.test.ts).

export type PdfCheck =
  | { ok: true }
  | { ok: false; reason: 'empty' | 'too_large' | 'not_pdf' | 'truncated' };

const HEADER = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const EOF = [0x25, 0x25, 0x45, 0x4f, 0x46]; // %%EOF

/** Position de `needle` dans bytes[from, to), ou -1. */
function indexOf(bytes: Uint8Array, needle: number[], from: number, to: number): number {
  const end = Math.min(to, bytes.length) - needle.length;
  outer: for (let i = Math.max(0, from); i <= end; i++) {
    for (let j = 0; j < needle.length; j++) if (bytes[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

/**
 * PDF valide pour l'envoi :
 *  • commence par « %PDF-1.x » ou « %PDF-2.x » dès le premier octet. La norme tolère des octets avant l'en-tête,
 *    mais les billets des compagnies n'en ont pas, et cette tolérance permet des fichiers hybrides HTML/PDF ;
 *  • marqueur de fin « %%EOF » dans les 2 048 derniers octets (fichier complet, pas tronqué à l'envoi).
 */
export function checkPdf(bytes: Uint8Array, maxBytes: number): PdfCheck {
  if (bytes.length === 0) return { ok: false, reason: 'empty' };
  if (bytes.length > maxBytes) return { ok: false, reason: 'too_large' };
  if (indexOf(bytes, HEADER, 0, HEADER.length) !== 0) return { ok: false, reason: 'not_pdf' };
  const major = bytes[5];
  const dot = bytes[6];
  if (!(major === 0x31 || major === 0x32) || dot !== 0x2e) return { ok: false, reason: 'not_pdf' };
  if (indexOf(bytes, EOF, bytes.length - 2048, bytes.length) < 0) return { ok: false, reason: 'truncated' };
  return { ok: true };
}

/**
 * Nom d'origine, gardé pour l'affichage seulement (le fichier est stocké sous un nom généré) : sans chemin,
 * sans caractères de contrôle ni de direction, 200 caractères au plus.
 */
export function cleanFilename(name: unknown): string {
  const raw = typeof name === 'string' ? name : '';
  const base = raw.split(/[\\/]/).pop() ?? '';
  const cleaned = base
    .normalize('NFC')
    // caractères de contrôle et de mise en forme bidirectionnelle (noms trompeurs « billet‮fdp.exe »)
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200)
    .trim();
  return cleaned || 'billet.pdf';
}
