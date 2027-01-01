import type { SupabaseClient } from '@supabase/supabase-js';
import type { Env, ImageGenerator } from './provider.ts';

export type FunctionDeps = {
  env: Env;
  fetch: typeof fetch;
  /** A client that acts as the caller, so Row Level Security applies. */
  userClient: (accessToken: string) => SupabaseClient;
  serviceClient: () => SupabaseClient;
  /** A client with no session, used to re-check a password. */
  anonClient: () => SupabaseClient;
  generateImage?: ImageGenerator;
  log?: (entry: Record<string, unknown>) => void;
};

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail?: Record<string, unknown>;
  constructor(status: number, code: string, message: string, detail?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export type Caller = {
  userId: string; email: string; token: string; db: SupabaseClient; aal: string; hasMfa: boolean;
  /** Identity providers linked to the account; 'email' means it has a password. */
  providers: string[];
  /** When this session was authenticated (seconds). Refreshing a token does not change it. */
  signedInAt: number | null;
};

const MAX_BODY_BYTES = 64 * 1024;

/** Reads the body only up to the limit, so an oversized request is never held in memory whole. */
async function readBounded(request: Request, limit: number): Promise<string> {
  const tooLarge = () => new HttpError(413, 'payload_too_large', 'The request is too large.');
  if (Number(request.headers.get('content-length') ?? 0) > limit) throw tooLarge();
  if (!request.body) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw tooLarge();
    }
    text += decoder.decode(value, { stream: true });
  }
}

export async function readJson(request: Request): Promise<unknown> {
  const text = await readBounded(request, MAX_BODY_BYTES);
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'invalid_json', 'The request body is not valid JSON.');
  }
}

function claim(token: string, name: string): unknown {
  try {
    const payload = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload))[name];
  } catch {
    return undefined;
  }
}

function signedInAt(token: string): number | null {
  const methods = claim(token, 'amr');
  const times = (Array.isArray(methods) ? methods as { method?: string; timestamp?: number }[] : [])
    .filter((entry) => entry.method !== 'token_refresh' && typeof entry.timestamp === 'number')
    .map((entry) => entry.timestamp!);
  return times.length ? Math.max(...times) : null;
}

async function authenticate(request: Request, deps: FunctionDeps): Promise<Caller> {
  const token = /^Bearer (.+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!token) throw new HttpError(401, 'unauthenticated', 'Sign in to continue.');
  const db = deps.userClient(token);
  // getUser verifies the token with the auth server, so its claims can then be read.
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'unauthenticated', 'Your session has expired. Sign in again.');
  return {
    userId: data.user.id, email: data.user.email ?? '', token, db,
    aal: String(claim(token, 'aal') ?? 'aal1'),
    hasMfa: (data.user.factors ?? []).some((factor) => factor.status === 'verified'),
    providers: (data.user.identities ?? []).map((identity) => identity.provider),
    signedInAt: signedInAt(token),
  };
}

/** Shared envelope: CORS, authentication, error shaping and redacted structured logging. */
export function createHandler(name: string, deps: FunctionDeps, work: (request: Request, caller: Caller) => Promise<unknown>) {
  return async (request: Request): Promise<Response> => {
    const allowed = (deps.env('FRONTEND_ORIGIN') ?? 'http://localhost:5173').split(',').map((o) => o.trim().replace(/\/$/, ''));
    const origin = request.headers.get('Origin') ?? '';
    const headers: Record<string, string> = {
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      // No allow-origin header at all for other sites, so their browsers cannot read the reply.
      ...(allowed.includes(origin) ? { 'Access-Control-Allow-Origin': origin } : {}),
      Vary: 'Origin',
      'Content-Type': 'application/json',
    };
    const started = Date.now();
    const requestId = crypto.randomUUID();
    let userId: string | undefined;
    const respond = (status: number, body: unknown) => {
      deps.log?.({ requestId, userId, function: name, status, durationMs: Date.now() - started });
      return new Response(JSON.stringify(body), { status, headers });
    };

    try {
      if (request.method === 'OPTIONS') return new Response('ok', { headers });
      if (origin && !allowed.includes(origin)) throw new HttpError(403, 'origin_not_allowed', 'Origin not allowed.');
      if (request.method !== 'POST') throw new HttpError(405, 'method_not_allowed', 'Use POST.');
      const caller = await authenticate(request, deps);
      userId = caller.userId;
      return respond(200, await work(request, caller));
    } catch (error) {
      if (error instanceof HttpError) return respond(error.status, { error: { code: error.code, message: error.message, ...error.detail } });
      deps.log?.({ requestId, userId, function: name, failure: error instanceof Error ? error.name : 'unknown' });
      return respond(500, { error: { code: 'internal_error', message: 'Something went wrong. Please try again.', requestId } });
    }
  };
}

export async function enforceRateLimit(deps: FunctionDeps, key: string, limit: number, windowSeconds: number) {
  const { data, error } = await deps.serviceClient().rpc('consume_rate_limit', { p_key: key, p_limit: limit, p_window_seconds: windowSeconds });
  if (error) throw new Error('rate limit unavailable');
  if (data !== true) throw new HttpError(429, 'rate_limited', 'You have reached the request limit. Please wait and try again.');
}
