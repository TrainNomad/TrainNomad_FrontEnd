import { useEffect } from 'react';

/**
 * Demande aux moteurs de ne pas indexer la page affichée (slug inconnu, page introuvable). Le serveur répond 200
 * à toute adresse (application à page unique) : sans cette balise, l'adresse passe pour un doublon de l'accueil.
 */
export function useNoindex(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, [active]);
}

/**
 * Pages pré-rendues dans un dossier (/train/paris-lyon/) : l'adresse sans / final est redirigée vers la forme
 * canonique avec /. Render le fait déjà en 301 (render.yaml, scripts/render-redirects.mjs) ; ceci couvre une
 * navigation interne ou une règle absente.
 */
export function useTrailingSlash(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const { pathname, search, hash } = window.location;
    if (!pathname.endsWith('/')) window.location.replace(`${pathname}/${search}${hash}`);
  }, [active]);
}
