// Réponses HTTP, CORS et authentification communes aux fonctions de l'espace « Mes voyages ».
import { createClient, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2.118.0';

/** Sites autorisés à appeler les fonctions (variable ALLOWED_ORIGINS, séparés par des virgules). */
const ALLOWED_ORIGINS = (
  Deno.env.get('ALLOWED_ORIGINS') ??
  'https://trainnomad.eu,https://www.trainnomad.eu,http://localhost:5174,http://127.0.0.1:5174'
)
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
  if (ALLOWED_ORIGINS.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

/** Erreur renvoyée au navigateur : un code stable (traduit par l'interface) et un statut HTTP. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

export function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(req),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/** Enveloppe commune : CORS, méthode POST, erreurs maîtrisées (aucun détail interne renvoyé). */
export function handler(name: string, fn: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) });
    if (req.method !== 'POST') return json(req, 405, { error: 'method_not_allowed' });
    try {
      return await fn(req);
    } catch (err) {
      if (err instanceof HttpError) return json(req, err.status, { error: err.code });
      // Journal serveur sans contenu de billet ni jeton
      console.error(`[${name}]`, err instanceof Error ? err.message : String(err));
      return json(req, 500, { error: 'internal' });
    }
  };
}

let admin: SupabaseClient | null = null;

/** Client avec la clé service : contourne la RLS, donc chaque requête filtre explicitement sur user_id. */
export function adminClient(): SupabaseClient {
  if (admin) return admin;
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY manquant');
  admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return admin;
}

/** Utilisateur du jeton « Authorization: Bearer … », vérifié auprès du service d'authentification. */
export async function requireUser(req: Request): Promise<User> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) throw new HttpError(401, 'unauthenticated');
  const { data, error } = await adminClient().auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'unauthenticated');
  return data.user;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/** Comparaison en temps constant (secret de la tâche planifiée). */
export function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  if (ea.length !== eb.length || ea.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < ea.length; i++) diff |= ea[i] ^ eb[i];
  return diff === 0;
}
