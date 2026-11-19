# Billets PDF — étape ultérieure (non déployée)

Objectif : **conserver et consulter un billet déjà acheté**, joint à un voyage. Il ne s'agit pas de générer un titre
de transport à partir d'un trajet.

Rien de ce dossier n'est appliqué à la base, déployé ni inclus dans le site. Le parcours principal n'en dépend pas.

| Chemin | Rôle |
|---|---|
| `migration_billets.sql` | Table `user_documents`, bucket privé `tickets`, file d'effacement, quotas, fonctions réservées au serveur |
| `tests_billets.sql` | 38 tests pgTAP (à lancer avec la migration principale + celle-ci) |
| `functions/tickets-upload` | Contrôle du contenu réel du PDF, propriété du voyage, débit, enregistrement sans modification |
| `functions/tickets-purge` | Effacement des fichiers supprimés, des envois interrompus et des orphelins |
| `functions/account-delete` | Suppression du compte avec effacement immédiat des fichiers |
| `functions/_shared/pdf.ts` (+ tests) | Contrôle `%PDF-` / `%%EOF`, nettoyage des noms de fichier |
| `planifier-nettoyage.sql` | Tâche horaire (pg_cron) appelant `tickets-purge` |
| `src/mes-voyages/billets/` | Interface (liste, envoi avec progression, ouvrir, télécharger l'original, supprimer) |

## Activation

1. Copier `migration_billets.sql` dans `supabase/migrations/` avec un horodatage postérieur, puis `supabase db push`.
2. Déplacer `functions/` vers `supabase/functions/`, puis définir les secrets `ALLOWED_ORIGINS` et
   `PURGE_CRON_SECRET` et déployer les trois fonctions avec `--no-verify-jwt`.
3. Exécuter `planifier-nettoyage.sql` (URL du projet et secret à renseigner).
4. Afficher `<DocumentsPanel>` dans `src/mes-voyages/pages/TripPage.tsx`, et faire appeler `account-delete` par la
   page Compte (pour effacer les fichiers immédiatement).
5. Tester sur de vrais billets des compagnies ciblées ; compléter la politique de confidentialité.

La présentation d'un code de contrôle (QR, Aztec…) est un chantier distinct, avec ses propres tests.
