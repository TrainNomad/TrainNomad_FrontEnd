// POST /functions/v1/account-delete   { "confirm": "SUPPRIMER" }
//
// Supprime le compte connecté et toutes ses données actives :
//   1. suppression de l'utilisateur → la base supprime en cascade recherches, voyages, étapes et user_documents,
//      et met chaque fichier en file d'effacement ;
//   2. effacement immédiat de ces fichiers, puis de tout fichier restant dans le dossier du compte.
// Ce qui ne pourrait pas être effacé tout de suite reste en file : la tâche planifiée s'en charge.
import { adminClient, handler, HttpError, json, requireUser } from '../_shared/http.ts';
import { processDeletionQueue } from '../_shared/purge.ts';

Deno.serve(
  handler('account-delete', async (req) => {
    const user = await requireUser(req);
    const body = await req.json().catch(() => null);
    if (!body || body.confirm !== 'SUPPRIMER') throw new HttpError(400, 'confirmation_required');

    const admin = adminClient();
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) throw new Error(`deleteUser: ${error.message}`);

    const queue = await processDeletionQueue(admin, user.id, 20);

    // Filet de sécurité : fichiers du dossier du compte sans document (envoi interrompu)
    let leftovers = 0;
    const bucket = admin.storage.from('tickets');
    const { data: folders } = await bucket.list(user.id, { limit: 1000 });
    for (const folder of folders ?? []) {
      const { data: files } = await bucket.list(`${user.id}/${folder.name}`, { limit: 1000 });
      const paths = (files ?? []).map((f) => `${user.id}/${folder.name}/${f.name}`);
      if (paths.length > 0) {
        const { error: removeError } = await bucket.remove(paths);
        if (!removeError) leftovers += paths.length;
      }
    }

    console.log(`[account-delete] compte supprimé : ${queue.removed} fichiers effacés, ${queue.failed} en attente, ${leftovers} restes`);
    return json(req, 200, { deleted: true, pending_files: queue.failed });
  }),
);
