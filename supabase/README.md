# Espace « Mes voyages » — base de données

**Promesse de la première version :** « Vous avez trouvé un trajet qui vous plaît ? Gardez-le pour plus tard. »

```
Je trouve un trajet  →  [Enregistrer ce trajet]  →  je le retrouve dans « Mes voyages » (sur tous mes appareils)
                                                  →  Voir les détails · Actualiser la recherche · Supprimer
```

Le site reste statique (Render). Les comptes et les données personnelles sont chez **Supabase**
(projet `lrzxumpanqczzzvdmghg`, serveurs à **Londres**, AWS eu-west-2) : comptes e-mail + mot de passe, Google ou
Facebook, et PostgreSQL protégé par RLS.
**Aucune fonction serveur ni stockage de fichiers** dans cette version. La recherche publique fonctionne
toujours sans compte.

| Rubrique | Ce qu'on conserve | Table |
|---|---|---|
| Trajets enregistrés | Un itinéraire précis : trains, numéros, gares, horaires, correspondances, photographie du résultat et **date de capture** | `user_trips` + `user_trip_legs` |
| Recherches sauvegardées | Les critères à relancer : départ, arrivée, date, filtres | `user_saved_searches` |
| Projets de voyage | Un voyage futur sans train choisi (horaires pas encore publiés) | `user_trips` sans `user_trip_legs` |

Un trajet enregistré n'est jamais remplacé en silence. « Actualiser la recherche » relance la même recherche, dit si
le train enregistré est toujours proposé (et si ses horaires ont changé), puis propose les résultats du moment.
« Garder celui-ci » remplace l'itinéraire enregistré **après confirmation**.

## Contenu

| Chemin | Rôle |
|---|---|
| `migrations/20261105120000_mes_voyages.sql` | Tables, contraintes, RLS, quotas, `delete_my_account()` |
| `tests/database/mes_voyages_test.sql` | 33 tests pgTAP : enregistrement, capture, isolation des comptes, suppression, quotas |
| `templates/code-connexion.html` | E-mail du code de connexion (français) |
| `config.toml` | Base locale (`supabase start`) |
| `billets/` | **Étape ultérieure, non déployée** : import des billets PDF (voir `billets/README.md`) |

## Sécurité

- **RLS sur chaque table** : un compte ne lit, ne modifie et ne supprime que ses lignes (`user_id = auth.uid()`).
- **Clé étrangère composite** `(trip_id, user_id)` : impossible d'ajouter un trajet au voyage d'un autre compte,
  même en forgeant les identifiants.
- **Aucun accès anonyme**, aucune clé secrète dans le navigateur (seule la clé « publishable »).
- **Quotas** dans la base (`mes_voyages.settings`) : 500 voyages, 40 trajets par voyage, 200 recherches par compte.
- **Suppression du compte** par l'utilisateur lui-même (`delete_my_account()`), qui efface tout en cascade.
- Pages `noindex` ; aucun trajet enregistré n'est envoyé à la mesure d'audience.

## Mise en service

```bash
npx supabase login                                        # ouvre le navigateur
npx supabase link --project-ref lrzxumpanqczzzvdmghg      # demande le mot de passe de la base
npx supabase db push                                      # applique migrations/
```
(`supabase init` est inutile : `config.toml` existe déjà.)

Migrations à exécuter une fois, dans l'ordre (éditeur SQL du tableau de bord, ou `supabase db push`) :
`20261105120000_mes_voyages.sql`, puis `20261106090000_devises.sql`, puis `20261106120000_partage.sql` (partage
d'un voyage par lien).

Tableau de bord › **Authentication** :
- *Sign In / Providers* › **Email** : activé, **« Confirm email » activé** (l'adresse est vérifiée avant le premier
  accès), longueur minimale du mot de passe 8.
- *URL Configuration* : Site URL `https://trainnomad.eu` ; Redirect URLs `https://trainnomad.eu/**`,
  `http://localhost:5174/**` (et l'adresse du site de test Render suivie de `/**`).
- *Email Templates* (sujets et contenus dans `templates/`) :
  « Confirm signup » → `confirmation-inscription.html` · « Reset Password » → `mot-de-passe-oublie.html` ·
  « Magic Link » → `code-connexion.html`. Sujets : « Confirmez votre adresse TrainNomad »,
  « Votre nouveau mot de passe TrainNomad », « Votre code de connexion TrainNomad ».
- *SMTP* (*Emails › SMTP Settings*) : **Brevo**, domaine `trainnomad.eu` authentifié chez Brevo (enregistrements
  TXT / DKIM / DMARC dans la zone DNS Hostinger). Hôte `smtp-relay.brevo.com`, port `587`, identifiant
  `…@smtp-brevo.com` et clé SMTP (Brevo › *SMTP & API* › *SMTP* ; la clé n'est jamais mise dans le code).
  Expéditeur : une adresse du domaine (`noreply@trainnomad.eu`), nom « TrainNomad ».
- *Rate Limits* : 60 e-mails par heure. La limite par jour est celle de Brevo (offre gratuite : 300 e-mails par
  jour, campagnes comprises) ; au-delà, passer à une offre payante plutôt que limiter dans le code.
  Journal des envois : Brevo › *Transactionnel* › *Logs*.

**Google** (*Providers › Google*) : créer un identifiant OAuth « Application Web » dans Google Cloud Console
(API et services › Identifiants), avec comme URI de redirection autorisée
`https://lrzxumpanqczzzvdmghg.supabase.co/auth/v1/callback` ; écran de consentement : nom TrainNomad, lien vers
`https://trainnomad.eu/confidentialite`. Coller l'ID client et le secret dans Supabase.

**Facebook** (*Providers › Facebook*) : créer une application sur developers.facebook.com avec « Facebook Login »,
URI de redirection OAuth valide `https://lrzxumpanqczzzvdmghg.supabase.co/auth/v1/callback`, URL de politique de
confidentialité `https://trainnomad.eu/confidentialite`, instructions de suppression des données
`https://trainnomad.eu/confidentialite#suppression-donnees`. Passer l'application en mode « Live » pour le public.
Coller l'ID et la clé secrète de l'application dans Supabase.

Les boutons Google / Facebook / Apple n'apparaissent sur le site que lorsque le fournisseur est activé dans Supabase
(en local, ils sont affichés grisés tant qu'ils ne le sont pas). Apple demande un compte développeur Apple payant.

Front (`.env` en local, *Environment* des services Render, site de test et site réel) :
```
VITE_SUPABASE_URL=https://lrzxumpanqczzzvdmghg.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_…
```
Sans ces variables, le lien du menu et les boutons disparaissent, et `/mes-voyages` affiche « bientôt disponible ».

## Tests

```bash
# Base locale (Docker) : migration + 33 tests pgTAP
npx supabase start && npx supabase test db

# Bout en bout sur le projet en ligne (deux comptes de test créés puis supprimés)
node --env-file=.env --env-file=.env.e2e.local scripts/e2e-mes-voyages.mjs
```

## Recette manuelle avant ouverture

1. Sans compte : `/trajets` fonctionne comme avant.
2. Choisir un trajet → « Enregistrer ce trajet » → connexion par code → le trajet est enregistré au retour.
3. Sur un autre appareil (ou navigateur) : se connecter, retrouver le trajet avec sa date d'enregistrement.
4. « Actualiser la recherche » : l'itinéraire n'est remplacé qu'après « Garder celui-ci » + confirmation.
5. « Supprimer » le trajet, puis supprimer le compte (page Compte).
6. Créer un projet de voyage dans deux mois sans trajet.
