import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../types/database';

// The dashboard also shows per-service addresses (…/rest/v1/); only the project origin is wanted.
const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/(rest|auth|storage|functions)\/v1\/?$/, '').replace(/\/+$/, '');
// Supabase calls the browser key "publishable" on newer projects and "anon" on older ones.
const anonKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined;

export const supabaseUrl = url;
export const supabaseAnonKey = anonKey;
export const isConfigured = Boolean(url && anonKey);
/** True when pointed at `npm run dev:local`, which lacks some hosted features. */
export const isLocalStack = import.meta.env.VITE_LOCAL_STACK === 'true';

// PKCE is the recommended flow for a browser-only app. The session is kept by supabase-js in
// browser storage and refreshed automatically; it is not an HTTP-only cookie (see README.md).
export const supabase: SupabaseClient<Database> = createClient<Database>(url || 'http://unconfigured.invalid', anonKey || 'unconfigured', {
  auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

/**
 * For acting on an emailed link. Its session lives only in memory, so a link someone else sent can
 * never sign this browser into their account or replace the session already here.
 */
export const createEmailLinkClient = (): SupabaseClient<Database> => createClient<Database>(url!, anonKey!, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'story-weavers-email-link' },
});
