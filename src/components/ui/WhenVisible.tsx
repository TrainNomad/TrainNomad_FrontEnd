import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Affiche `children` seulement quand l'emplacement approche de l'écran (marge `rootMargin`).
 * Sert à ne charger le code et les données d'une section lourde (globe de l'accueil) qu'au défilement :
 * l'emplacement garde une hauteur minimale pour que la page ne saute pas à l'arrivée de la section.
 */
export function WhenVisible({
  children,
  minHeight,
  rootMargin = '600px 0px',
  className,
}: {
  children: ReactNode;
  minHeight: number | string;
  rootMargin?: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || visible) return;
    if (!('IntersectionObserver' in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible, rootMargin]);
  return (
    <div ref={ref} className={className} style={visible ? undefined : { minHeight }}>
      {visible ? children : null}
    </div>
  );
}
