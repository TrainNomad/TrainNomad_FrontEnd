// Textes de la page /tgvmax, partagés par l'application (HowItWorksSection, TGVMaxQuestions) et par la version
// pré-rendue lue par les moteurs de recherche (scripts/prerender.mjs).

export interface TgvmaxStep {
  number: string;
  title: string;
  description: string;
  icon: string;
}

export const TGVMAX_STEPS: TgvmaxStep[] = [
  {
    number: '01',
    title: 'Choisissez votre trajet',
    description:
      "Départ, arrivée et date : le moteur de recherche TGVmax repère immédiatement les disponibilités avec votre abonnement MAX.",
    icon: 'fa-magnifying-glass',
  },
  {
    number: '02',
    title: 'Repérez les places',
    description:
      "Seuls les trains avec une place MAX disponible sont proposés, d'après les données SNCF mises à jour chaque matin.",
    icon: 'fa-eye',
  },
  {
    number: '03',
    title: 'Changez de siège en route',
    description:
      "Trajet complet ? Le moteur combine deux billets MAX dans le même train : vous changez simplement de siège à un arrêt intermédiaire.",
    icon: 'fa-shuffle',
  },
];

export interface TgvmaxQuestion {
  question: string;
  answer: string;
  link?: { to: string; label: string };
}

export const TGVMAX_QUESTIONS: TgvmaxQuestion[] = [
  {
    question: 'Trouve-t-on des places MAX le vendredi soir ?',
    answer:
      "Rarement sur les grandes lignes : le vendredi soir et le dimanche soir sont les trains les plus demandés de la semaine. Les places se trouvent surtout du mardi au jeudi, tôt le matin ou en soirée. Pour voir d'un coup toutes les destinations ouvertes un jour donné, partez de votre gare sur la carte.",
    link: { to: '/tgvmax/explorer', label: 'Ouvrir la carte TGVmax' },
  },
  {
    question: 'La place affichée est-elle encore disponible ?',
    answer:
      "Les disponibilités sont une photo du matin, publiée par SNCF Voyageurs : la place a pu être réservée depuis, et le nombre de places restantes n'est pas connu. À l'inverse, des places peuvent se libérer dans la journée sans apparaître avant le lendemain.",
  },
  {
    question: 'Comment réserver ?',
    answer:
      "Sur SNCF Connect ou l'application, avec votre abonnement MAX : TrainNomad ne vend aucun billet. Pour un changement de siège, réservez les deux billets séparément, sur le même train.",
  },
  {
    question: "Pourquoi les OUIGO n'apparaissent-ils pas ?",
    answer:
      'Les données publiées par SNCF Voyageurs ne couvrent que les TGV INOUI et les Intercités : les trains OUIGO ne peuvent pas être affichés.',
  },
];
