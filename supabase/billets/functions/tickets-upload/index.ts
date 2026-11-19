// POST /functions/v1/tickets-upload  (multipart/form-data : file, trip_id, trip_leg_id?, label?)
//
// Joint un billet PDF à un voyage du compte connecté :
//   1. jeton vérifié, taille annoncée bornée avant lecture du corps ;
//   2. contenu contrôlé (en-tête et fin de PDF réels), empreinte SHA-256 ;
//   3. propriété du voyage (et de l'étape) vérifiée, débit limité ;
//   4. ligne « pending » réservée AVANT l'envoi du fichier, sous un nom généré <user>/<voyage>/<uuid>.pdf ;
//   5. fichier envoyé tel quel (aucune modification), puis ligne passée à « ready ».
// Toute erreur après l'étape 4 supprime la ligne, ce qui met le fichier éventuel en file d'effacement :
// aucun fichier ne reste sans métadonnées.
import { adminClient, handler, HttpError, isUuid, json, requireUser } from '../_shared/http.ts';
import { checkPdf, cleanFilename } from '../_shared/pdf.ts';

/** Marge pour les en-têtes multipart autour du fichier */
const MULTIPART_OVERHEAD = 64 * 1024;

const DOCUMENT_COLUMNS =
  'id, trip_id, trip_leg_id, original_filename, label, mime_type, size_bytes, upload_status, created_at, updated_at';

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(
  handler('tickets-upload', async (req) => {
    const user = await requireUser(req);
    const admin = adminClient();

    const { data: limits, error: limitsError } = await admin.rpc('upload_limits').single();
    if (limitsError || !limits) throw new Error(`upload_limits: ${limitsError?.message}`);
    const maxBytes = Number((limits as { max_pdf_bytes: number }).max_pdf_bytes);
    const maxPerHour = Number((limits as { max_uploads_per_hour: number }).max_uploads_per_hour);

    // Taille annoncée contrôlée avant de lire le corps (pas de mise en mémoire d'un fichier énorme)
    const declared = Number(req.headers.get('content-length') ?? NaN);
    if (!Number.isFinite(declared)) throw new HttpError(411, 'length_required');
    if (declared > maxBytes + MULTIPART_OVERHEAD) throw new HttpError(413, 'too_large');
    if (!(req.headers.get('content-type') ?? '').toLowerCase().startsWith('multipart/form-data')) {
      throw new HttpError(415, 'unsupported_media_type');
    }

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw new HttpError(400, 'bad_request');
    }
    const file = form.get('file');
    const tripId = form.get('trip_id');
    const legIdRaw = form.get('trip_leg_id');
    const labelRaw = form.get('label');
    if (!(file instanceof File) || !isUuid(tripId)) throw new HttpError(400, 'bad_request');
    const legId = legIdRaw === null || legIdRaw === '' ? null : legIdRaw;
    if (legId !== null && !isUuid(legId)) throw new HttpError(400, 'bad_request');
    const label = typeof labelRaw === 'string' && labelRaw.trim() ? labelRaw.trim().slice(0, 120) : null;

    // Contenu réel du fichier (le type annoncé par le navigateur et l'extension sont ignorés)
    const bytes = new Uint8Array(await file.arrayBuffer());
    const check = checkPdf(bytes, maxBytes);
    if (!check.ok) throw new HttpError(check.reason === 'too_large' ? 413 : 422, check.reason);

    // Propriété du voyage et de l'étape : la clé service contourne la RLS, le filtre user_id est explicite
    const { data: trip, error: tripError } = await admin
      .from('user_trips')
      .select('id')
      .eq('id', tripId)
      .eq('user_id', user.id)
      .maybeSingle();
    if (tripError) throw new Error(`user_trips: ${tripError.message}`);
    if (!trip) throw new HttpError(404, 'trip_not_found');
    if (legId) {
      const { data: leg, error: legError } = await admin
        .from('user_trip_legs')
        .select('id')
        .eq('id', legId)
        .eq('trip_id', tripId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (legError) throw new Error(`user_trip_legs: ${legError.message}`);
      if (!leg) throw new HttpError(404, 'leg_not_found');
    }

    // Limitation du débit (les quotas de nombre et de volume sont appliqués par la base)
    const { data: recent, error: recentError } = await admin.rpc('recent_upload_count', { p_user_id: user.id });
    if (recentError) throw new Error(`recent_upload_count: ${recentError.message}`);
    if (Number(recent) >= maxPerHour) throw new HttpError(429, 'rate_limited');

    const documentId = crypto.randomUUID();
    const storagePath = `${user.id}/${tripId}/${documentId}.pdf`;
    const { error: insertError } = await admin.from('user_documents').insert({
      id: documentId,
      user_id: user.id,
      trip_id: tripId,
      trip_leg_id: legId,
      storage_path: storagePath,
      original_filename: cleanFilename(file.name),
      label,
      mime_type: 'application/pdf',
      size_bytes: bytes.length,
      sha256: await sha256Hex(bytes),
      upload_status: 'pending',
    });
    if (insertError) {
      if (insertError.code === '23505') throw new HttpError(409, 'duplicate');
      if (insertError.message.includes('quota_exceeded')) throw new HttpError(409, 'quota_exceeded');
      throw new Error(`user_documents insert: ${insertError.message}`);
    }

    const rollback = async () => {
      // supprimer la ligne place le fichier (s'il a été écrit) en file d'effacement
      await admin.from('user_documents').delete().eq('id', documentId).eq('user_id', user.id);
    };

    const { error: uploadError } = await admin.storage.from('tickets').upload(storagePath, bytes, {
      contentType: 'application/pdf',
      cacheControl: 'private, max-age=0, no-store',
      upsert: false,
    });
    if (uploadError) {
      await rollback();
      throw new Error(`storage upload: ${uploadError.message}`);
    }

    // Point d'accroche d'un antivirus : laisser « pending » ici et passer à « ready » après analyse.
    const { data: saved, error: readyError } = await admin
      .from('user_documents')
      .update({ upload_status: 'ready' })
      .eq('id', documentId)
      .eq('user_id', user.id)
      .select(DOCUMENT_COLUMNS)
      .single();
    if (readyError || !saved) {
      await rollback();
      throw new Error(`user_documents ready: ${readyError?.message}`);
    }

    return json(req, 201, { document: saved });
  }),
);
