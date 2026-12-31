// Boots Postgres (PGlite) with the small slice of Supabase that the migrations depend on.
// Used by integration tests, type generation and the local development stack. Never shipped to users.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

export const migrationsDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../backend/supabase/migrations');

const BOOTSTRAP = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  -- Hosted Supabase deletes users as an auth-only role with no privileges on public tables.
  create role supabase_auth_admin nologin;

  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text unique,
    encrypted_password text,
    raw_user_meta_data jsonb not null default '{}'::jsonb,
    email_confirmed_at timestamptz,
    created_at timestamptz not null default now()
  );
  create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users (id) on delete cascade, status text not null);
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role, supabase_auth_admin;
  grant all on auth.users, auth.mfa_factors to supabase_auth_admin;

  create schema storage;
  create table storage.buckets (id text primary key, name text not null, public boolean not null default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text not null, metadata jsonb not null default '{}'::jsonb, created_at timestamptz not null default now(), unique (bucket_id, name));
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1 : cardinality(string_to_array(name, '/')) - 1] $$;
  alter table storage.objects enable row level security;
  grant usage on schema storage to authenticated, service_role;
  grant select, insert, update, delete on storage.objects to authenticated;
  grant all on storage.objects, storage.buckets to service_role;

  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

export function migrationFiles(): string[] {
  return readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort();
}

export async function createDatabase(dataDir?: string): Promise<PGlite> {
  const db = new PGlite({ dataDir, extensions: { pgcrypto } });
  await db.waitReady;
  const { rows } = await db.query<{ ready: boolean }>(`select to_regclass('public.projects') is not null as ready`);
  if (rows[0]?.ready) return db;
  await db.exec(BOOTSTRAP);
  for (const file of migrationFiles()) {
    await db.exec(readFileSync(join(migrationsDir, file), 'utf8'));
  }
  return db;
}

export type Claims = { sub: string; aal?: 'aal1' | 'aal2'; role?: string; email?: string };

/** Runs `work` in one transaction with the same role and claims PostgREST would set. */
export function asUser<T>(db: PGlite, claims: Claims | null, work: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claims ? JSON.stringify({ aal: 'aal1', ...claims }) : '']);
    await tx.exec(`set local role ${claims ? 'authenticated' : 'anon'}`);
    return work(tx);
  }) as Promise<T>;
}

export function asService<T>(db: PGlite, work: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec('set local role service_role');
    return work(tx);
  }) as Promise<T>;
}

/** Removes a user with the same limited role the hosted auth service uses. */
export function deleteAuthUser(db: PGlite, userId: string): Promise<void> {
  return db.transaction(async (tx) => {
    await tx.exec('set local role supabase_auth_admin');
    await tx.query('delete from auth.users where id = $1', [userId]);
  }) as Promise<void>;
}
