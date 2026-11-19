// POST /functions/v1/tickets-purge
//
// Efface du stockage les fichiers dont le document a été supprimé (file tenue par la base).
//   • Appel du navigateur (jeton de l'utilisateur), juste après une suppression : seulement ses fichiers.
//   • Appel de la tâche planifiée (en-tête x-purge-secret = PURGE_CRON_SECRET) : toute la file, plus le
//     nettoyage des envois interrompus (lignes « pending » expirées, fichiers sans document).
import { adminClient, handler, json, requireUser, safeEqual } from '../_shared/http.ts';
import { processDeletionQueue, removeOrphans } from '../_shared/purge.ts';

Deno.serve(
  handler('tickets-purge', async (req) => {
    const admin = adminClient();
    const cronSecret = Deno.env.get('PURGE_CRON_SECRET') ?? '';
    const provided = req.headers.get('x-purge-secret') ?? '';

    if (cronSecret && provided && safeEqual(provided, cronSecret)) {
      const { data: expired, error } = await admin.rpc('expire_pending_documents', { p_min_age: '1 hour' });
      if (error) throw new Error(`expire_pending_documents: ${error.message}`);
      const queue = await processDeletionQueue(admin, null, 50);
      const orphans = await removeOrphans(admin);
      console.log(`[tickets-purge] cron: ${expired} en attente expirés, ${queue.removed} effacés, ${queue.failed} échecs, ${orphans} orphelins`);
      return json(req, 200, { expired, ...queue, orphans });
    }

    const user = await requireUser(req);
    const queue = await processDeletionQueue(admin, user.id, 5);
    return json(req, 200, queue);
  }),
);
