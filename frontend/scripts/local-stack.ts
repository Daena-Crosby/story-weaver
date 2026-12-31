// DEVELOPMENT AND TEST ONLY. A small emulation of the Supabase HTTP API (auth, REST, RPC, storage,
// functions) over PGlite, so the app can run with no cloud account. SQL, RLS and function logic are
// the real ones; Supabase's own services are not. Never deploy this.
import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { PGlite, Transaction } from '@electric-sql/pglite';
import { createClient } from '@supabase/supabase-js';
import { InferenceClient } from '@huggingface/inference';
import { createAiGenerateHandler } from '../../backend/supabase/functions/_shared/aiGenerate.ts';
import { createAssetFinalizeHandler } from '../../backend/supabase/functions/_shared/assetFinalize.ts';
import { createDeleteAccountHandler } from '../../backend/supabase/functions/_shared/deleteAccount.ts';
import { createSendRemindersHandler, type PushSender } from '../../backend/supabase/functions/_shared/sendReminders.ts';
import { createPushSender, type SendNotification } from '../../backend/supabase/functions/_shared/webPush.ts';
import { generateVAPIDKeys, sendNotification } from 'web-push';
import type { FunctionDeps } from '../../backend/supabase/functions/_shared/http.ts';
import { asService, asUser, createDatabase, deleteAuthUser, type Claims } from './db.ts';

const SECRET = 'local-development-secret-not-for-production';
const b64 = (value: unknown) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');

function sign(payload: Record<string, unknown>): string {
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}`;
  return `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`;
}

function verify(token: string): (Record<string, unknown> & Claims) | null {
  const [header, payload, signature] = token.split('.');
  if (!header || !payload || !signature) return null;
  const expected = createHmac('sha256', SECRET).update(`${header}.${payload}`).digest('base64url');
  if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
  return claims.exp * 1000 > Date.now() ? claims : null;
}

export const ANON_KEY = sign({ role: 'anon', iss: 'local', exp: 4102444800 });
export const SERVICE_KEY = sign({ role: 'service_role', iss: 'local', exp: 4102444800 });

class ApiError extends Error {
  status: number;
  body: Record<string, unknown>;
  constructor(status: number, body: Record<string, unknown>) {
    super(String(body.message ?? body.msg ?? 'error'));
    this.status = status;
    this.body = body;
  }
}

const authError = (status: number, code: string, msg: string) => new ApiError(status, { code: status, error_code: code, msg });

const hash = (password: string, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(password, salt, 32).toString('hex')}`;
const matches = (password: string, stored: string) => {
  if (!stored) return false;
  const [salt] = stored.split(':');
  return timingSafeEqual(Buffer.from(hash(password, salt)), Buffer.from(stored));
};
const strong = (password: string) => password.length >= 10 && /[a-z]/i.test(password) && /\d/.test(password);

const identifier = (name: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new ApiError(400, { code: 'PGRST100', message: `Bad identifier ${name}` });
  return `"${name}"`;
};

type User = { id: string; email: string; encrypted_password: string; raw_user_meta_data: Record<string, unknown>; email_confirmed_at: string | null; created_at: string };
export type Mail = { to: string; type: 'signup' | 'recovery'; link: string; confirmationUrl: string; html: string; sentAt: string };

const TEMPLATES = { signup: 'confirmation.html', recovery: 'recovery.html' } as const;

/** Fills the template constructs the project's emails use; Supabase does this with Go templates. */
export function renderEmail(type: Mail['type'], values: { RedirectTo: string; TokenHash: string }, data: Record<string, unknown>) {
  const template = readFileSync(new URL(`../../backend/supabase/templates/${TEMPLATES[type]}`, import.meta.url), 'utf8');
  const html = template
    .replace(/{{ if \.Data\.(\w+) }}(.*?){{ else }}(.*?){{ end }}/g, (_, key: string, yes: string, no: string) => data[key] ? yes : no)
    .replace(/{{ printf "%\.(\d+)s" \.Data\.(\w+) }}/g, (_, length: string, key: string) => escapeHtml(String(data[key]).slice(0, Number(length))))
    .replace(/{{ \.(RedirectTo|TokenHash) }}/g, (_, key: 'RedirectTo' | 'TokenHash') => escapeHtml(values[key]));
  const link = /href="([^"]+token_hash=[^"]+)"/.exec(html)![1]!.replace(/&amp;/g, '&');
  return { html, link };
}

export type LocalStackOptions = {
  port?: number;
  dataDir?: string;
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  quiet?: boolean;
  /** Replaces real Web Push delivery in tests. */
  sendPush?: PushSender;
};

export type LocalStack = {
  url: string; anonKey: string; serviceKey: string; db: PGlite; mail: Mail[]; close: () => Promise<void>;
  /** Public key browsers subscribe with, and the scheduler's secret. */
  vapidPublicKey: string; cronSecret: string;
};

/** Reused across restarts so that browser subscriptions made earlier keep working. */
function vapidKeys(dataDir: string | undefined): { publicKey: string; privateKey: string } {
  const file = dataDir ? `${dataDir}-vapid.json` : undefined;
  if (file && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as { publicKey: string; privateKey: string };
  const keys = generateVAPIDKeys();
  if (file) writeFileSync(file, JSON.stringify(keys));
  return keys;
}

export async function startLocalStack(options: LocalStackOptions = {}): Promise<LocalStack> {
  const db = await createDatabase(options.dataDir);
  await db.exec(`
    create table if not exists auth.local_tokens (token text primary key, user_id uuid not null references auth.users (id) on delete cascade, kind text not null, session_id uuid, challenge text, created_at timestamptz not null default now());
    alter table auth.local_tokens add column if not exists method text;
    alter table auth.local_tokens add column if not exists authenticated_at bigint;
    create table if not exists auth.local_identities (user_id uuid not null references auth.users (id) on delete cascade, provider text not null, primary key (user_id, provider));
    insert into auth.local_identities (user_id, provider)
      select u.id, 'email' from auth.users u where coalesce(u.encrypted_password, '') <> ''
      and not exists (select 1 from auth.local_identities i where i.user_id = u.id);
    create table if not exists storage.local_blobs (bucket_id text not null, name text not null, mime text not null, bytes bytea not null, primary key (bucket_id, name));
  `);
  const mail: Mail[] = [];
  let url = '';

  const keys = vapidKeys(options.dataDir);
  const env: Record<string, string | undefined> = {
    FRONTEND_ORIGIN: 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173',
    AI_PROVIDER: options.env?.HF_TOKEN ? 'huggingface' : 'fixture',
    AI_MAX_REQUESTS_PER_USER: '50',
    VAPID_PUBLIC_KEY: keys.publicKey,
    VAPID_PRIVATE_KEY: keys.privateKey,
    REMINDER_CRON_SECRET: randomBytes(32).toString('hex'),
    ...options.env,
  };
  env.AI_ENABLED ??= 'true';

  const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } };
  const deps: FunctionDeps = {
    env: (name) => env[name],
    fetch: options.fetch ?? fetch,
    userClient: (token) => createClient(url, ANON_KEY, { ...clientOptions, global: { headers: { Authorization: `Bearer ${token}` } } }),
    serviceClient: () => createClient(url, SERVICE_KEY, clientOptions),
    anonClient: () => createClient(url, ANON_KEY, clientOptions),
    generateImage: async ({ model, prompt, token, endpoint, provider, signal }) => {
      const client = endpoint ? new InferenceClient(token).endpoint(endpoint) : new InferenceClient(token);
      const image = await client.textToImage(
        { model, inputs: prompt, parameters: { width: 1024, height: 768 }, ...(provider && !endpoint ? { provider: provider as never } : {}) },
        { signal, outputType: 'blob' },
      );
      return new Uint8Array(await (image as Blob).arrayBuffer());
    },
    log: options.quiet ? undefined : (entry) => console.log(JSON.stringify(entry)),
  };
  const functions: Record<string, (request: Request) => Promise<Response>> = {
    'ai-generate': createAiGenerateHandler(deps),
    'asset-finalize': createAssetFinalizeHandler(deps),
    'delete-account': createDeleteAccountHandler(deps),
    'send-reminders': createSendRemindersHandler({ ...deps, sendPush: options.sendPush ?? createPushSender(deps.env, sendNotification as SendNotification) }),
  };

  const first = async <T>(text: string, params: unknown[]) => (await db.query<T>(text, params)).rows[0];
  const userByEmail = (email: string) => first<User>('select * from auth.users where lower(email) = lower($1)', [email]);
  const userById = (id: string) => first<User>('select * from auth.users where id = $1', [id]);

  const identitiesOf = async (userId: string) =>
    (await db.query<{ provider: string }>('select provider from auth.local_identities where user_id = $1 order by provider', [userId])).rows.map((r) => r.provider);
  const addIdentity = (userId: string, provider: string) =>
    db.query('insert into auth.local_identities (user_id, provider) values ($1, $2) on conflict do nothing', [userId, provider]);

  const publicUser = async (user: User) => {
    const providers = await identitiesOf(user.id);
    return {
      id: user.id, aud: 'authenticated', role: 'authenticated', email: user.email, email_confirmed_at: user.email_confirmed_at,
      user_metadata: user.raw_user_meta_data, app_metadata: { provider: providers[0] ?? 'email', providers },
      identities: providers.map((provider) => ({ id: user.id, identity_id: `${user.id}:${provider}`, provider })),
      factors: [], created_at: user.created_at,
    };
  };

  type TokenExtra = { sessionId?: string; challenge?: string; method?: string; at?: number };

  async function newToken(userId: string, kind: string, extra: TokenExtra = {}) {
    const token = randomBytes(24).toString('base64url');
    await db.query('insert into auth.local_tokens (token, user_id, kind, session_id, challenge, method, authenticated_at) values ($1, $2, $3, $4, $5, $6, $7)',
      [token, userId, kind, extra.sessionId ?? null, extra.challenge ?? null, extra.method ?? null, extra.at ?? null]);
    return token;
  }

  async function takeToken(token: string, kind: string) {
    return first<{ user_id: string; session_id: string | null; challenge: string | null; method: string | null; authenticated_at: number | null }>(
      `delete from auth.local_tokens where token = $1 and kind = $2 and created_at > now() - interval '1 day' returning user_id, session_id, challenge, method, authenticated_at`, [token, kind]);
  }

  async function session(user: User, extra: TokenExtra = {}) {
    const now = Math.floor(Date.now() / 1000);
    const { sessionId = randomUUID(), method = 'password', at = now } = extra;
    const access = sign({ sub: user.id, email: user.email, role: 'authenticated', aud: 'authenticated', aal: 'aal1', session_id: sessionId, iat: now, exp: now + 3600, amr: [{ method, timestamp: Number(at) }] });
    const refresh = await newToken(user.id, 'refresh', { sessionId, method, at: Number(at) });
    return { access_token: access, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: refresh, user: await publicUser(user) };
  }

  // Stand-in for Google and Microsoft, so the redirect flow can be exercised without either.
  const PROVIDERS: Record<string, string> = { google: 'Google', azure: 'Microsoft' };

  function providerPage(query: URLSearchParams): Response {
    const name = PROVIDERS[query.get('provider') ?? ''];
    if (!name) return json(400, { code: 400, error_code: 'validation_failed', msg: 'Unsupported provider' });
    const hidden = ['provider', 'redirect_to', 'code_challenge']
      .map((key) => `<input type="hidden" name="${key}" value="${escapeHtml(query.get(key) ?? '')}">`).join('');
    return new Response(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Development sign-in</title>
<body style="font-family:system-ui;max-width:24rem;margin:3rem auto;padding:0 1rem">
<h1>Development sign-in</h1><p>This is <strong>not ${name}</strong>. It imitates the redirect for local testing.</p>
<form method="get" action="/auth/v1/dev-provider">${hidden}
<p><label>Email<br><input name="email" type="email" required></label></p>
<p><label>Name<br><input name="name"></label></p>
<p><button name="choice" value="allow">Continue</button> <button name="choice" value="cancel" formnovalidate>Cancel</button></p>
</form></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }

  async function providerReturn(query: URLSearchParams, redirect: string): Promise<Response> {
    const provider = query.get('provider') ?? '';
    const target = new URL(redirect);
    if (query.get('choice') !== 'allow' || !PROVIDERS[provider]) {
      target.searchParams.set('error', 'access_denied');
      target.searchParams.set('error_description', 'The user cancelled');
    } else {
      const email = String(query.get('email')).trim().toLowerCase();
      const name = query.get('name') ?? '';
      const existing = await userByEmail(email);
      const user = existing ?? (await first<User>(
        `insert into auth.users (email, encrypted_password, raw_user_meta_data, email_confirmed_at) values ($1, '', $2, now()) returning *`,
        [email, { full_name: name, name }]))!;
      // As Supabase does, an unconfirmed email sign-up cannot keep a password once the address is proven elsewhere.
      if (existing && !existing.email_confirmed_at) {
        await db.query(`update auth.users set encrypted_password = '', email_confirmed_at = now() where id = $1`, [user.id]);
        await db.query(`delete from auth.local_identities where user_id = $1 and provider = 'email'`, [user.id]);
      }
      await addIdentity(user.id, provider);
      target.searchParams.set('code', await newToken(user.id, 'code', { challenge: query.get('code_challenge') ?? undefined, method: 'oauth' }));
    }
    return new Response(null, { status: 303, headers: { Location: target.toString() } });
  }

  async function sendMail(user: User, type: Mail['type'], redirect: string, challenge: string | null) {
    const token = await newToken(user.id, type, { challenge: challenge ?? undefined });
    const { html, link } = renderEmail(type, { RedirectTo: redirect, TokenHash: token }, user.raw_user_meta_data);
    // What Supabase's default template would send instead, before the branded ones are installed.
    const confirmationUrl = `${url}/auth/v1/verify?token=${token}&type=${type}&redirect_to=${encodeURIComponent(redirect)}`;
    mail.push({ to: user.email, type, link, confirmationUrl, html, sentAt: new Date().toISOString() });
    if (!options.quiet) console.log(`\n[local mail] ${type} link for ${user.email}:\n${link}\n`);
  }

  const bearer = (request: Request) => verify((request.headers.get('authorization') ?? '').replace(/^Bearer /, ''));

  async function currentUser(request: Request) {
    const claims = bearer(request);
    const user = claims?.sub ? await userById(claims.sub) : undefined;
    if (!claims || !user) throw authError(401, 'bad_jwt', 'Invalid session');
    const live = await first('select 1 from auth.local_tokens where session_id = $1', [claims.session_id]);
    if (!live) throw authError(403, 'session_not_found', 'Session from session_id claim in JWT does not exist');
    return { claims, user };
  }

  async function handleAuth(request: Request, path: string, query: URLSearchParams): Promise<Response> {
    const body = ['POST', 'PUT'].includes(request.method) ? await request.json().catch(() => ({})) : {};
    const redirect = query.get('redirect_to') ?? 'http://localhost:5173/auth/callback';

    if (path === 'settings') return json(200, { external: { email: true, google: true, azure: true } });
    if (path === 'authorize') return providerPage(query);
    if (path === 'dev-provider') return providerReturn(query, redirect);
    if (path === 'signup') {
      if (!strong(body.password ?? '')) throw authError(422, 'weak_password', 'Password should be at least 10 characters and contain letters and digits.');
      const existing = await userByEmail(body.email);
      if (existing) return json(200, { ...await publicUser(existing), id: randomUUID(), identities: [] });
      const user = await first<User>('insert into auth.users (email, encrypted_password, raw_user_meta_data) values (lower($1), $2, $3) returning *',
        [body.email, hash(body.password), body.data ?? {}]);
      await addIdentity(user!.id, 'email');
      await sendMail(user!, 'signup', redirect, body.code_challenge ?? null);
      return json(200, await publicUser(user!));
    }
    if (path === 'resend') {
      const user = await userByEmail(body.email);
      if (user && !user.email_confirmed_at) await sendMail(user, 'signup', redirect, body.code_challenge ?? null);
      return json(200, {});
    }
    if (path === 'recover') {
      const user = await userByEmail(body.email);
      if (user) await sendMail(user, 'recovery', redirect, body.code_challenge ?? null);
      return json(200, {});
    }
    if (path === 'verify' && request.method === 'POST') {
      const kind = body.type === 'recovery' ? 'recovery' : 'signup';
      const found = await takeToken(body.token_hash ?? '', kind);
      if (!found) throw authError(403, 'otp_expired', 'Email link is invalid or has expired');
      await db.query('update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = $1', [found.user_id]);
      return json(200, await session((await userById(found.user_id))!, { method: 'otp' }));
    }
    if (path === 'verify') {
      const target = new URL(redirect);
      const found = await takeToken(query.get('token') ?? '', query.get('type') ?? '');
      if (!found) {
        target.searchParams.set('error_code', 'otp_expired');
        target.searchParams.set('error_description', 'Email link is invalid or has expired');
      } else {
        await db.query('update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = $1', [found.user_id]);
        target.searchParams.set('code', await newToken(found.user_id, 'code', { challenge: found.challenge ?? undefined }));
      }
      return new Response(null, { status: 303, headers: { Location: target.toString() } });
    }
    if (path === 'token') {
      const grant = query.get('grant_type');
      if (grant === 'password') {
        const user = await userByEmail(body.email ?? '');
        if (!user || !matches(body.password ?? '', user.encrypted_password)) throw authError(400, 'invalid_credentials', 'Invalid login credentials');
        if (!user.email_confirmed_at) throw authError(400, 'email_not_confirmed', 'Email not confirmed');
        return json(200, await session(user));
      }
      if (grant === 'refresh_token') {
        const found = await takeToken(body.refresh_token ?? '', 'refresh');
        const user = found && await userById(found.user_id);
        if (!user) throw authError(400, 'refresh_token_not_found', 'Invalid Refresh Token');
        return json(200, await session(user, { sessionId: found.session_id ?? undefined, method: found.method ?? undefined, at: found.authenticated_at ?? undefined }));
      }
      if (grant === 'pkce') {
        const found = await takeToken(body.auth_code ?? '', 'code');
        const verifier = String(body.code_verifier ?? '');
        const challenge = createHash('sha256').update(verifier).digest('base64url');
        if (!found || (found.challenge && found.challenge !== challenge && found.challenge !== verifier)) throw authError(400, 'bad_code_verifier', 'Code verification failed');
        return json(200, await session((await userById(found.user_id))!, { method: found.method ?? undefined }));
      }
    }
    if (path === 'user') {
      const { user, claims } = await currentUser(request);
      if (request.method === 'PUT') {
        if (body.password !== undefined) {
          if (!strong(body.password)) throw authError(422, 'weak_password', 'Password should be at least 10 characters and contain letters and digits.');
          await db.query('update auth.users set encrypted_password = $1 where id = $2', [hash(body.password), user.id]);
          await db.query(`delete from auth.local_tokens where user_id = $1 and kind = 'refresh' and session_id <> $2`, [user.id, claims.session_id]);
        }
        return json(200, await publicUser((await userById(user.id))!));
      }
      return json(200, await publicUser(user));
    }
    if (path === 'logout') {
      const { user, claims } = await currentUser(request);
      const scope = query.get('scope') ?? 'global';
      const filter = scope === 'local' ? 'and session_id = $2' : scope === 'others' ? 'and session_id <> $2' : 'and $2::uuid is not null';
      await db.query(`delete from auth.local_tokens where user_id = $1 and kind = 'refresh' ${filter}`, [user.id, claims.session_id]);
      return new Response(null, { status: 204 });
    }
    if (path.startsWith('admin/users/')) {
      if (bearer(request)?.role !== 'service_role') throw authError(403, 'not_admin', 'Forbidden');
      const target = await userById(path.split('/')[2]!);
      if (!target) throw authError(404, 'user_not_found', 'User not found');
      if (request.method === 'DELETE') await deleteAuthUser(db, target.id);
      return json(200, await publicUser(target));
    }
    if (path === 'factors') throw authError(422, 'mfa_unavailable', 'Two-step verification is not available in the local development stack.');
    throw authError(404, 'not_found', `Unsupported auth path ${path}`);
  }

  function asRole<T>(request: Request, work: (tx: Transaction) => Promise<T>): Promise<T> {
    const claims = bearer(request);
    if (!claims) throw new ApiError(401, { code: 'PGRST301', message: 'JWT expired or invalid' });
    if (claims.role === 'service_role') return asService(db, work);
    return asUser(db, claims.role === 'authenticated' ? claims : null, work);
  }

  function where(query: URLSearchParams, params: unknown[]): string {
    const clauses: string[] = [];
    for (const [key, raw] of query) {
      if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(key)) continue;
      const column = identifier(key);
      const dot = raw.indexOf('.');
      const op = raw.slice(0, dot);
      const value = raw.slice(dot + 1);
      const comparisons: Record<string, string> = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=', like: 'like', ilike: 'ilike' };
      if (comparisons[op]) {
        params.push(value);
        clauses.push(`${column} ${comparisons[op]} $${params.length}`);
      } else if (op === 'is' && ['null', 'true', 'false'].includes(value)) {
        clauses.push(`${column} is ${value}`);
      } else if (op === 'not' && value === 'is.null') {
        clauses.push(`${column} is not null`);
      } else if (op === 'in') {
        const items = value.slice(1, -1).split(',').filter(Boolean).map((item) => item.replace(/^"|"$/g, ''));
        if (!items.length) clauses.push('false');
        else clauses.push(`${column} in (${items.map((item) => `$${params.push(item)}`).join(', ')})`);
      } else {
        throw new ApiError(400, { code: 'PGRST100', message: `Unsupported filter ${raw}` });
      }
    }
    return clauses.length ? ` where ${clauses.join(' and ')}` : '';
  }

  const columnsOf = (select: string | null) => !select || select === '*' ? '*' : select.split(',').map((c) => identifier(c.trim())).join(', ');

  function rowsResponse(request: Request, rows: unknown[], status = 200): Response {
    if (request.headers.get('accept')?.includes('vnd.pgrst.object')) {
      if (rows.length !== 1) throw new ApiError(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${rows.length} rows` });
      return json(status, rows[0]);
    }
    return json(status, rows);
  }

  async function handleRest(request: Request, path: string, query: URLSearchParams): Promise<Response> {
    if (path.startsWith('rpc/')) return handleRpc(request, path.slice(4));
    const table = `public.${identifier(path)}`;
    const prefer = request.headers.get('prefer') ?? '';
    const returning = prefer.includes('return=representation') ? ` returning ${columnsOf(query.get('select'))}` : '';
    const params: unknown[] = [];

    if (request.method === 'GET' || request.method === 'HEAD') {
      const filter = where(query, params);
      const order = query.get('order')?.split(',').map((part) => {
        const [column, ...modifiers] = part.split('.');
        return `${identifier(column!)}${modifiers.includes('desc') ? ' desc' : ''}${modifiers.includes('nullsfirst') ? ' nulls first' : modifiers.includes('nullslast') ? ' nulls last' : ''}`;
      }).join(', ');
      // Hosted projects return at most 1000 rows per request (`api.max_rows`).
      const limit = ` limit ${Math.min(Number(query.get('limit')) || 1000, 1000)}`;
      const offset = query.get('offset') ? ` offset ${Number(query.get('offset'))}` : '';
      const { rows } = await asRole(request, (tx) => tx.query(`select ${columnsOf(query.get('select'))} from ${table}${filter}${order ? ` order by ${order}` : ''}${limit}${offset}`, params));
      return rowsResponse(request, rows);
    }

    if (request.method === 'DELETE') {
      const filter = where(query, params);
      const { rows } = await asRole(request, (tx) => tx.query(`delete from ${table}${filter}${returning}`, params));
      return returning ? rowsResponse(request, rows) : new Response(null, { status: 204 });
    }

    const body = await request.json();
    const records: Record<string, unknown>[] = Array.isArray(body) ? body : [body];
    const columns = [...new Set(records.flatMap((record) => Object.keys(record)))].map(identifier);
    if (!columns.length) throw new ApiError(400, { code: 'PGRST102', message: 'Empty body' });

    if (request.method === 'PATCH') {
      params.push(JSON.stringify(records[0]));
      const assignments = columns.map((c) => `${c} = (select ${c} from source)`).join(', ');
      const filter = where(query, params);
      const { rows } = await asRole(request, (tx) => tx.query(
        `with source as (select * from jsonb_populate_record(null::${table}, $1::jsonb)) update ${table} set ${assignments}${filter}${returning}`, params));
      return returning ? rowsResponse(request, rows) : new Response(null, { status: 204 });
    }

    if (request.method === 'POST') {
      let conflict = '';
      if (prefer.includes('resolution=')) {
        // Without `on_conflict`, PostgREST resolves against the table's primary key.
        const primaryKey = async () => (await db.query<{ name: string }>(
          `select a.attname as name from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
           where i.indrelid = $1::regclass and i.indisprimary`, [table])).rows.map((r) => r.name).join(',');
        const target = (query.get('on_conflict') ?? await primaryKey()).split(',').map(identifier).join(', ');
        conflict = prefer.includes('ignore-duplicates') ? ` on conflict (${target}) do nothing`
          : ` on conflict (${target}) do update set ${columns.map((c) => `${c} = excluded.${c}`).join(', ')}`;
      }
      const { rows } = await asRole(request, (tx) => tx.query(
        `insert into ${table} (${columns.join(', ')}) select ${columns.join(', ')} from jsonb_populate_recordset(null::${table}, $1::jsonb)${conflict}${returning}`,
        [JSON.stringify(records)]));
      return returning ? rowsResponse(request, rows, 201) : new Response(null, { status: 201 });
    }
    throw new ApiError(405, { code: 'PGRST105', message: 'Method not allowed' });
  }

  async function handleRpc(request: Request, name: string): Promise<Response> {
    const args = await request.json().catch(() => ({})) as Record<string, unknown>;
    const signature = await first<{ names: string[] | null; types: string[]; set: boolean; kind: string; inputs: number }>(`
      select p.proargnames as names, p.proretset as set, r.typtype as kind, p.pronargs::int as inputs,
        (select array_agg(format_type(a.oid, null) order by a.ord) from unnest(p.proargtypes::oid[]) with ordinality a(oid, ord)) as types
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_type r on r.oid = p.prorettype
      where n.nspname = 'public' and p.proname = $1`, [name]);
    if (!signature) throw new ApiError(404, { code: 'PGRST202', message: `Function ${name} not found` });
    const params: unknown[] = [];
    const list = Object.entries(args).map(([key, value]) => {
      const index = (signature.names ?? []).slice(0, signature.inputs).indexOf(key);
      if (index < 0) throw new ApiError(404, { code: 'PGRST202', message: `Unknown argument ${key}` });
      const type = signature.types[index]!;
      if (type.endsWith('[]')) {
        params.push(value === null ? null : JSON.stringify(value));
        return `${identifier(key)} => (select array_agg(x) from jsonb_array_elements_text($${params.length}::jsonb) x)::${type}`;
      }
      params.push(value !== null && (type === 'jsonb' || type === 'json') ? JSON.stringify(value) : value);
      return `${identifier(key)} => $${params.length}::${type}`;
    }).join(', ');
    const call = `public.${identifier(name)}(${list})`;
    const { rows } = await asRole(request, (tx) => tx.query<{ result: unknown }>(signature.set ? `select * from ${call}` : `select ${call} as result`, params));
    if (signature.set) return json(200, rows);
    const result = rows[0]?.result;
    return result === '' || result === undefined ? new Response(null, { status: 204 }) : json(200, result);
  }

  async function readBlob(bucket: string, name: string) {
    const blob = await first<{ mime: string; bytes: Uint8Array }>('select mime, bytes from storage.local_blobs where bucket_id = $1 and name = $2', [bucket, name]);
    if (!blob) throw new ApiError(404, { statusCode: '404', error: 'not_found', message: 'Object not found' });
    return new Response(Buffer.from(blob.bytes), { headers: { 'Content-Type': blob.mime, 'Cache-Control': 'private, max-age=60' } });
  }

  const visible = (request: Request, bucket: string, name: string) =>
    asRole(request, async (tx) => (await tx.query('select 1 from storage.objects where bucket_id = $1 and name = $2', [bucket, name])).rows.length > 0);

  async function store(request: Request, bucket: string, name: string, mime: string, bytes: Uint8Array, upsert: boolean) {
    const config = await first<{ file_size_limit: number | null; allowed_mime_types: string[] | null }>('select file_size_limit, allowed_mime_types from storage.buckets where id = $1', [bucket]);
    if (!config) throw new ApiError(404, { statusCode: '404', error: 'not_found', message: 'Bucket not found' });
    if (config.file_size_limit && bytes.length > Number(config.file_size_limit)) throw new ApiError(413, { statusCode: '413', message: 'The object exceeded the maximum allowed size' });
    if (config.allowed_mime_types && !config.allowed_mime_types.includes(mime)) throw new ApiError(415, { statusCode: '415', message: `mime type ${mime} is not supported` });
    await asRole(request, (tx) => tx.query(`insert into storage.objects (bucket_id, name) values ($1, $2) ${upsert ? 'on conflict (bucket_id, name) do nothing' : ''}`, [bucket, name]));
    await db.query('insert into storage.local_blobs (bucket_id, name, mime, bytes) values ($1, $2, $3, $4) on conflict (bucket_id, name) do update set mime = excluded.mime, bytes = excluded.bytes', [bucket, name, mime, bytes]);
  }

  async function handleStorage(request: Request, path: string, query: URLSearchParams): Promise<Response> {
    const [, action, ...rest] = path.split('/');
    if (action === 'sign' && request.method === 'GET') {
      const [bucket, ...name] = rest;
      const claims = verify(query.get('token') ?? '') as { object?: string } | null;
      if (claims?.object !== `${bucket}/${name.join('/')}`) throw new ApiError(400, { statusCode: '400', message: 'Invalid signature' });
      return readBlob(bucket!, name.join('/'));
    }
    if (action === 'sign') {
      const body = await request.json() as { expiresIn: number; paths?: string[] };
      const make = async (bucket: string, name: string) => {
        if (!(await visible(request, bucket, name))) return null;
        const token = sign({ object: `${bucket}/${name}`, exp: Math.floor(Date.now() / 1000) + body.expiresIn });
        return `/object/sign/${bucket}/${name}?token=${token}`;
      };
      const [bucket, ...name] = rest;
      if (body.paths) {
        return json(200, await Promise.all(body.paths.map(async (p) => {
          const signed = await make(bucket!, p);
          return { path: p, signedURL: signed, error: signed ? null : 'Either the object does not exist or you do not have access to it' };
        })));
      }
      const signedURL = await make(bucket!, name.join('/'));
      if (!signedURL) throw new ApiError(400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
      return json(200, { signedURL });
    }
    if (action === 'copy') {
      const body = await request.json() as { bucketId: string; sourceKey: string; destinationKey: string; destinationBucket?: string };
      if (!(await visible(request, body.bucketId, body.sourceKey))) throw new ApiError(400, { statusCode: '404', message: 'Object not found' });
      const source = await readBlob(body.bucketId, body.sourceKey);
      const target = body.destinationBucket ?? body.bucketId;
      await store(request, target, body.destinationKey, source.headers.get('content-type')!, new Uint8Array(await source.arrayBuffer()), false);
      return json(200, { Key: `${target}/${body.destinationKey}` });
    }
    if (action === 'list') {
      const body = await request.json() as { prefix: string; limit?: number; offset?: number };
      const prefix = body.prefix ? `${body.prefix.replace(/\/$/, '')}/` : '';
      const { rows } = await asRole(request, (tx) => tx.query<{ name: string; id: string }>('select name, id from storage.objects where bucket_id = $1 and starts_with(name, $2) order by name', [rest[0], prefix]));
      const entries = new Map<string, string | null>();
      for (const row of rows) {
        const [head, ...tail] = row.name.slice(prefix.length).split('/');
        entries.set(head!, tail.length ? null : row.id);
      }
      return json(200, [...entries].slice(body.offset ?? 0, (body.offset ?? 0) + (body.limit ?? 100)).map(([name, id]) => ({ name, id })));
    }
    // action is the bucket id for plain object routes.
    const bucket = action === 'authenticated' ? rest.shift()! : action!;
    const name = rest.join('/');
    if (request.method === 'DELETE') {
      const { prefixes } = await request.json() as { prefixes: string[] };
      const removed: { name: string }[] = [];
      for (const prefix of prefixes) {
        const { rows } = await asRole(request, (tx) => tx.query<{ name: string }>('delete from storage.objects where bucket_id = $1 and name = $2 returning name', [bucket, prefix]));
        if (rows.length) await db.query('delete from storage.local_blobs where bucket_id = $1 and name = $2', [bucket, prefix]);
        removed.push(...rows);
      }
      return json(200, removed);
    }
    if (request.method === 'GET') {
      if (!(await visible(request, bucket, name))) throw new ApiError(400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
      return readBlob(bucket, name);
    }
    if (request.method === 'POST' || request.method === 'PUT') {
      let bytes: Uint8Array;
      let mime = request.headers.get('content-type') ?? 'application/octet-stream';
      if (mime.startsWith('multipart/form-data')) {
        const form = await request.formData();
        const file = [...form.values()].find((value): value is File => typeof value !== 'string')!;
        mime = file.type;
        bytes = new Uint8Array(await file.arrayBuffer());
      } else {
        bytes = new Uint8Array(await request.arrayBuffer());
      }
      await store(request, bucket, name, mime.split(';')[0]!, bytes, request.method === 'PUT' || request.headers.get('x-upsert') === 'true');
      return json(200, { Key: `${bucket}/${name}`, Id: randomUUID() });
    }
    throw new ApiError(404, { message: 'Unsupported storage request' });
  }

  async function route(request: Request): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    const [, service, version, ...rest] = pathname.split('/').map(decodeURIComponent);
    const path = rest.join('/');
    if (service === '__dev' && version === 'mail') {
      const to = searchParams.get('to');
      const list = to ? mail.filter((m) => m.to === to.toLowerCase()) : mail;
      if (request.headers.get('accept')?.includes('text/html')) {
        const items = list.slice().reverse().map((m) => `<li>${m.type} for ${escapeHtml(m.to)}: <a href="${escapeHtml(m.link)}">open link</a></li>`).join('');
        return new Response(`<!doctype html><title>Local mail</title><h1>Local development mail</h1><ul>${items || '<li>Nothing sent yet.</li>'}</ul>`, { headers: { 'Content-Type': 'text/html' } });
      }
      return json(200, list);
    }
    if (service === 'auth') return handleAuth(request, path, searchParams);
    if (service === 'rest') return handleRest(request, path, searchParams);
    if (service === 'storage') return handleStorage(request, `/${path}`.replace(/^\/object/, ''), searchParams);
    if (service === 'functions') {
      const handler = functions[path];
      if (!handler) return json(404, { error: { code: 'not_found', message: 'Function not found' } });
      return handler(request);
    }
    return json(404, { message: 'Not found' });
  }

  const server = createServer((incoming: IncomingMessage, outgoing: ServerResponse) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of incoming) {
        chunks.push(chunk as Buffer);
        if (chunks.reduce((n, c) => n + c.length, 0) > 12 * 1024 * 1024) break;
      }
      const headers = new Headers();
      for (const [key, value] of Object.entries(incoming.headers)) if (typeof value === 'string') headers.set(key, value);
      const hasBody = !['GET', 'HEAD', 'OPTIONS'].includes(incoming.method!);
      const request = new Request(`${url}${incoming.url}`, { method: incoming.method, headers, body: hasBody ? Buffer.concat(chunks) : undefined });
      let response: Response;
      try {
        response = incoming.method === 'OPTIONS' && !incoming.url!.startsWith('/functions/') ? new Response(null, { status: 204 }) : await route(request);
      } catch (error) {
        response = toResponse(error, bearer(request)?.role);
      }
      outgoing.statusCode = response.status;
      response.headers.forEach((value, key) => outgoing.setHeader(key, value));
      if (!incoming.url!.startsWith('/functions/')) {
        outgoing.setHeader('Access-Control-Allow-Origin', '*');
        outgoing.setHeader('Access-Control-Allow-Headers', '*');
        outgoing.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS');
        outgoing.setHeader('Access-Control-Expose-Headers', 'content-range');
      }
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    })().catch((error) => {
      console.error(error);
      outgoing.statusCode = 500;
      outgoing.end();
    });
  });

  await new Promise<void>((resolve) => server.listen(options.port ?? 0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    url, anonKey: ANON_KEY, serviceKey: SERVICE_KEY, db, mail, vapidPublicKey: env.VAPID_PUBLIC_KEY!, cronSecret: env.REMINDER_CRON_SECRET!,
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await db.close();
    },
  };
}

const escapeHtml = (value: string) => value.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function toResponse(error: unknown, role: unknown): Response {
  if (error instanceof ApiError) return json(error.status, error.body);
  const pg = error as { code?: string; message?: string; detail?: string; hint?: string };
  if (pg.code) {
    const status = pg.code === '42501' ? (role === 'anon' ? 401 : 403) : pg.code === '23505' || pg.code === '23503' ? 409 : 400;
    return json(status, { code: pg.code, message: pg.message, details: pg.detail ?? null, hint: pg.hint ?? null });
  }
  console.error(error);
  return json(500, { message: 'Local stack error' });
}
