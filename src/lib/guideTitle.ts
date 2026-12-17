// Titre de la page d'un guide (application et page générée pour les moteurs de recherche : scripts/prerender.mjs,
// exécuté par node --experimental-strip-types, donc sans importation de valeur).
// « Madrid en train : guide de voyage, gares et quartiers » : n'annonce que les parties que le guide contient
// (section « gares » ou « quartiers » de son fichier).

export function guideTitle(guide: { name: string; sections?: Array<{ id?: string }> }): string {
  const ids = new Set((guide.sections ?? []).map((s) => s.id));
  const parts = [ids.has('gares') && 'gares', ids.has('quartiers') && 'quartiers'].filter(Boolean) as string[];
  if (parts.length === 2) return `${guide.name} en train : guide de voyage, gares et quartiers`;
  if (parts.length === 1) return `${guide.name} en train : guide de voyage et ${parts[0]}`;
  return `${guide.name} en train : guide de voyage`;
}
