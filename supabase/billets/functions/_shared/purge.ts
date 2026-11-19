// Effacement des fichiers mis en file par la base (suppression d'un document, d'un voyage ou d'un compte).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';

const BUCKET = 'tickets';

export interface PurgeResult {
  removed: number;
  failed: number;
}

/** Vide la file (d'un compte, ou entière si userId est null), par lots. */
export async function processDeletionQueue(admin: SupabaseClient, userId: string | null, maxBatches = 10): Promise<PurgeResult> {
  const result: PurgeResult = { removed: 0, failed: 0 };
  for (let batch = 0; batch < maxBatches; batch++) {
    const { data, error } = await admin.rpc('claim_storage_deletions', { p_user_id: userId, p_limit: 100 });
    if (error) throw new Error(`claim_storage_deletions: ${error.message}`);
    const rows = (data ?? []) as { id: number; bucket_id: string; storage_path: string }[];
    if (rows.length === 0) break;

    const paths = rows.filter((r) => r.bucket_id === BUCKET).map((r) => r.storage_path);
    // Un fichier déjà absent n'est pas une erreur : remove() l'ignore
    const { error: removeError } = await admin.storage.from(BUCKET).remove(paths);
    if (removeError) {
      result.failed += rows.length;
      for (const r of rows) await admin.rpc('fail_storage_deletion', { p_id: r.id, p_error: removeError.message });
      break;
    }
    const { error: doneError } = await admin.rpc('complete_storage_deletions', { p_ids: rows.map((r) => r.id) });
    if (doneError) throw new Error(`complete_storage_deletions: ${doneError.message}`);
    result.removed += rows.length;
    if (rows.length < 100) break;
  }
  return result;
}

/** Fichiers sans document (envoi interrompu entre le stockage et la base) : effacés après un délai. */
export async function removeOrphans(admin: SupabaseClient): Promise<number> {
  const { data, error } = await admin.rpc('find_orphan_ticket_objects', { p_min_age: '1 hour', p_limit: 500 });
  if (error) throw new Error(`find_orphan_ticket_objects: ${error.message}`);
  const paths = ((data ?? []) as { storage_path: string }[]).map((r) => r.storage_path);
  if (paths.length === 0) return 0;
  const { error: removeError } = await admin.storage.from(BUCKET).remove(paths);
  if (removeError) throw new Error(`remove orphans: ${removeError.message}`);
  return paths.length;
}
