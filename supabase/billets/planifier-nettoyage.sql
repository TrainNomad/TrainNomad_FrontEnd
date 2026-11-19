-- Tâche planifiée de nettoyage des billets (à exécuter UNE fois dans l'éditeur SQL du projet Supabase en ligne,
-- après avoir déployé la fonction tickets-purge et défini son secret PURGE_CRON_SECRET).
-- Pas une migration : elle dépend de l'URL du projet et d'un secret propres à l'environnement.
--
-- Toutes les heures : efface les fichiers des billets supprimés, les envois interrompus (« pending » de plus
-- d'une heure) et les fichiers sans document.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Secrets gardés dans le coffre de Supabase (Vault), jamais en clair dans la tâche.
-- Remplacer les deux valeurs avant d'exécuter :
select vault.create_secret('https://VOTRE-PROJET.supabase.co', 'mes_voyages_project_url');
select vault.create_secret('LA-MEME-VALEUR-QUE-PURGE_CRON_SECRET', 'mes_voyages_purge_secret');

select cron.schedule(
  'mes-voyages-nettoyage-billets',
  '17 * * * *',
  $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'mes_voyages_project_url') || '/functions/v1/tickets-purge',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-purge-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'mes_voyages_purge_secret')
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);

-- Suivi : select * from cron.job_run_details order by start_time desc limit 20;
-- Arrêt :  select cron.unschedule('mes-voyages-nettoyage-billets');
