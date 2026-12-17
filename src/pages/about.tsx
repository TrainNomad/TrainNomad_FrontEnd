// src/pages/About.tsx
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { API_BASE_URL } from '../config';
import { FOUNDER_LINKEDIN_URL } from '../lib/siteInfo';

/** Chiffres du réseau renvoyés par /health de l'API de routage, à jour à chaque import des horaires. */
interface NetworkStats {
  operators: number;
  stops: number;
  trips: number;
  loadedAt?: string;
  validTo?: string;
}

/** 26 686 -> « 26K+ » : arrondi au millier inférieur, pour ne jamais annoncer plus que le réel */
const formatK = (n: number) => (n >= 1000 ? `${Math.floor(n / 1000)}K+` : String(n));
const formatDay = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Nombre qui défile de 0 à sa valeur quand il apparaît à l'écran (fixe si l'utilisateur limite les animations). */
function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
      setShown(value);
      return;
    }
    let frame = 0;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        const start = performance.now();
        const duration = 1600;
        const tick = (now: number) => {
          const t = Math.min(1, (now - start) / duration);
          setShown(Math.round(value * (1 - Math.pow(1 - t, 3))));
          if (t < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      },
      { threshold: 0.4 },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value]);
  return (
    <span ref={ref} aria-label={format(value)}>
      <span aria-hidden="true">{format(shown)}</span>
    </span>
  );
}

export default function AboutPage() {
  const [stats, setStats] = useState<NetworkStats | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_BASE_URL}/health`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data?.build?.stops) return;
        const operators = new Set((data.operators ?? []).map((o: { id: string }) => o.id)).size;
        setStats({
          operators,
          stops: data.build.stops,
          trips: data.build.trips,
          loadedAt: data.built_at?.slice(0, 10),
          validTo: data.valid_to,
        });
      })
      .catch(() => {
        // API injoignable : la section des chiffres n'est pas affichée
      });
    return () => controller.abort();
  }, []);

  return (
    <>
      {/* HERO SECTION (Centré) */}
      <section className="relative z-20 pt-24 pb-16 bg-gradient-to-b from-slate-50 to-white">
        <div className="max-w-4xl mx-auto px-6 text-center">
          <h1 className="text-5xl md:text-6xl font-extrabold tracking-tight mb-6">
            À propos de <span className="text-[#1d7a5a]">TrainNomad</span>
          </h1>
          <p className="text-xl text-slate-700 max-w-2xl mx-auto font-semibold mb-6">
            Créé et développé par{' '}
            <a
              href={FOUNDER_LINKEDIN_URL}
              target="_blank"
              rel="noopener noreferrer me"
              title="Goulven Robin sur LinkedIn"
              className="text-[#1d7a5a] underline decoration-2 underline-offset-4 hover:text-midnight"
            >
              Goulven Robin
            </a>
          </p>
          <p className="text-lg text-slate-600 max-w-2xl mx-auto leading-relaxed text-justify">
            À 24 ans, entre mes racines bretonnes et ma conviction que le voyage de demain doit simplifier notre façon de traverser les frontières, j'ai imaginé TrainNomad. Un outil que j'ai développé de zéro en solo, de la conception initiale jusqu'à l'expérience utilisateur finale.
          </p>
        </div>
      </section>

      {/* MISSION & ORIGIN SECTION (Texte à gauche / Image à droite) */}
      <section className="py-20 bg-white">
        <div className="max-w-4xl mx-auto px-6">
          <div className="grid md:grid-cols-2 gap-12 items-center">
            <div className="text-left">
              <h2 className="text-3xl md:text-4xl font-bold mb-6 text-slate-900">
                Comment tout a commencé avec TGVmax
              </h2>
              <p className="text-base md:text-lg text-slate-600 mb-4 leading-relaxed text-justify">
                Après avoir passé d'innombrables heures à parcourir la France grâce à la liberté offerte par l'abonnement TGVmax, une évidence s'est imposée. Le potentiel est immense, mais l'expérience manquait d'une carte centralisée et vivante pour révéler toutes les destinations sans y passer des heures.
              </p>
              <p className="text-base md:text-lg text-slate-600 leading-relaxed text-justify">
                En développant TrainNomad de zéro, mon objectif était de transcender cette complexité pour transformer la recherche de billets en une exploration inspirante.
              </p>
            </div>
            <div className="bg-slate-100 rounded-3xl p-4 flex items-center justify-center shadow-sm overflow-hidden aspect-[4/3] md:aspect-square">
              <img
                src="/assets/about/goulven_robin_v2.webp"
                alt="Goulven Robin"
                className="w-full h-full object-cover rounded-2xl"
              />
            </div>
          </div>
        </div>
      </section>

      {/* CHIFFRES DU RÉSEAU (Centré) : lus dans l'API, animés à l'apparition */}
      {stats && (
        <section className="py-16 bg-white border-y border-slate-100">
          <div className="max-w-4xl mx-auto px-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-8 text-center">
              {[
                ...(stats.operators > 0
                  ? [{ value: stats.operators, format: String, label: 'Compagnies ferroviaires', note: 'de la SNCF à RegioJet' }]
                  : []),
                { value: stats.stops, format: formatK, label: 'Gares référencées', note: 'dans toute l’Europe' },
                { value: stats.trips, format: formatK, label: 'Circulations de trains', note: 'chargées dans le calcul' },
              ].map((stat) => (
                <div key={stat.label} className="p-4">
                  <div className="text-4xl md:text-5xl font-extrabold text-[#1d7a5a] mb-2 tabular-nums">
                    <CountUp value={stat.value} format={stat.format} />
                  </div>
                  <div className="text-xs md:text-sm font-bold text-slate-700 uppercase tracking-wider">{stat.label}</div>
                  <div className="text-sm text-slate-500 mt-1">{stat.note}</div>
                </div>
              ))}
            </div>
            {stats.loadedAt && stats.validTo && (
              <p className="text-center text-sm text-slate-500 mt-8">
                Horaires mis à jour le {formatDay(stats.loadedAt)}, valables jusqu'au {formatDay(stats.validTo)}.
              </p>
            )}
          </div>
        </section>
      )}

      {/* EUROPE & CORRESPONDENCES SECTION (Centré) */}
      <section className="py-20 bg-slate-50">
        <div className="max-w-4xl mx-auto px-6 text-center">
          <h2 className="text-3xl md:text-4xl font-bold mb-6 text-slate-900">
            L'Europe comme nouveau terrain de jeu
          </h2>
          <p className="text-lg text-slate-600 max-w-3xl mx-auto mb-6 leading-relaxed text-justify">
            Après avoir cartographié les destinations à travers la France, une ambition plus grande s'est naturellement imposée : pourquoi s'arrêter aux frontières ? L'Europe ferroviaire est un réseau gigantesque, reliant des centaines de villes en quelques heures, et pourtant elle reste difficile à appréhender dans sa globalité.
          </p>
          <p className="text-lg text-slate-600 max-w-3xl mx-auto mb-12 leading-relaxed text-justify">
            TrainNomad évolue donc pour devenir une boussole à l'échelle européenne, permettant à chaque voyageur de visualiser d'un seul coup d'œil l'ensemble des trajets accessibles. Aujourd'hui, la plateforme se distingue par sa rapidité et sa capacité à gérer de véritables correspondances fluides entre différentes compagnies, décloisonnant totalement le voyage international.
          </p>

          <div className="grid md:grid-cols-3 gap-8">
            {/* Card 1 */}
            <div className="bg-white rounded-2xl p-8 shadow-sm flex flex-col items-center text-center">
              <div className="text-4xl mb-4">♻️</div>
              <h3 className="text-xl font-bold mb-3 text-slate-900">Durabilité</h3>
              <p className="text-slate-600 text-sm leading-relaxed">
                Promouvoir une mobilité bas carbone et responsable : le train reste le mode de transport le plus sobre sur les longues distances.
              </p>
            </div>

            {/* Card 2 */}
            <div className="bg-white rounded-2xl p-8 shadow-sm flex flex-col items-center text-center">
              <div className="text-4xl mb-4">🤝</div>
              <h3 className="text-xl font-bold mb-3 text-slate-900">Accessibilité</h3>
              <p className="text-slate-600 text-sm leading-relaxed">
                Rendre les informations ferroviaires claires, limpides et accessibles pour tous les types de voyageurs.
              </p>
            </div>

            {/* Card 3 */}
            <div className="bg-white rounded-2xl p-8 shadow-sm flex flex-col items-center text-center">
              <div className="text-4xl mb-4">🧭</div>
              <h3 className="text-xl font-bold mb-3 text-slate-900">Indépendance</h3>
              <p className="text-slate-600 text-sm leading-relaxed">
                Un site gratuit, sans inscription et sans lien avec les opérateurs, construit sur des données ouvertes.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* FONCTIONNEMENT (Centré) : résumé, le détail est sur /comment-ca-marche */}
      <section className="py-16 bg-white border-b border-slate-100">
        <div className="max-w-3xl mx-auto px-6">
          <h2 className="text-3xl md:text-4xl font-bold mb-6 text-slate-900 text-center">Comment fonctionne TrainNomad</h2>
          <div className="space-y-4 text-lg text-slate-600 leading-relaxed">
            <p>
              TrainNomad assemble les horaires ouverts publiés par les compagnies ferroviaires européennes, mis à jour
              chaque semaine, et les disponibilités TGVmax publiées chaque matin par SNCF Voyageurs. Les sources et leurs
              licences sont détaillées dans les{' '}
              <Link to="/mentions-legales" className="font-semibold text-[#1d7a5a] underline">mentions légales</Link>.
            </p>
            <p>
              Le site ne vend pas de billets : la réservation se fait auprès des compagnies ou de plateformes de
              réservation, et certains liens sont des liens partenaires.
            </p>
            <p>
              Le calcul des trajets, des correspondances et des places TGVmax est expliqué page par page dans{' '}
              <Link to="/comment-ca-marche" className="font-semibold text-[#1d7a5a] underline">Comment ça marche</Link>.
            </p>
            <p>
              Une question, une erreur dans un horaire ?{' '}
              <a href="mailto:contact@trainnomad.eu" className="font-semibold text-[#1d7a5a] underline">contact@trainnomad.eu</a>
            </p>
          </div>
        </div>
      </section>

      {/* PROJECT ORIGIN / VISION (Centré) */}
      <section className="py-20 bg-white">
        <div className="max-w-3xl mx-auto px-6 text-center">
          <h2 className="text-3xl md:text-4xl font-bold mb-8 text-slate-900">
            Le projet & ma vision
          </h2>
          <div className="space-y-6 text-lg text-slate-600 leading-relaxed text-justify">
            <p>
              Actuellement étudiant aux Arts et Métiers à Angers, ma formation d'ingénieur m'a apporté la rigueur indispensable pour donner vie à ce projet.
            </p>
            <p>
              Le transport aérien intra-européen a normalisé une aberration écologique et une complexité de voyage subie. Ma vision est de prouver que le train n'est pas seulement une alternative par dépit, mais qu'il est infiniment plus inspirant pour redécouvrir le temps long : là où l'avion isole le voyageur dans le vide, le train transforme chaque fenêtre en un cadre photographique vivant, au plus près des territoires.
            </p>
            <p>
              Alors, ouvrez votre livre, savourez un café avec une généreuse madeleine, et apprêtez-vous à voyager autrement. Bon voyage !
            </p>
            <p className="text-slate-400 italic text-sm pt-4">
              Dernière mise à jour : décembre 2026
            </p>
          </div>
        </div>
      </section>

      {/* CTA SECTION (Centré) */}
      <section className="py-20 bg-slate-950 text-white">
        <div className="max-w-4xl mx-auto px-6 text-center">
          <h2 className="text-3xl md:text-4xl font-bold mb-6">Prêt pour votre prochaine aventure ?</h2>
          <p className="text-lg md:text-xl text-slate-300 mb-8 max-w-xl mx-auto">
            Planifiez votre prochain trajet ferroviaire dès maintenant.
          </p>
          <div className="flex gap-4 justify-center flex-wrap">
            <Link
              to="/trajets"
              className="px-8 py-3 bg-white text-slate-950 font-bold rounded-full hover:bg-slate-100 transition-colors shadow-lg"
            >
              Chercher un trajet
            </Link>
            <Link
              to="/explorer"
              className="px-8 py-3 border-2 border-white text-white font-bold rounded-full hover:bg-white/10 transition-colors"
            >
              Explorer la carte
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}