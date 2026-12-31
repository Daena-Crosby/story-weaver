import { useQuery } from '@tanstack/react-query';
import { rememberReturnPath } from '../lib/returnPath';
import { supabase, supabaseAnonKey, supabaseUrl } from './supabase';
import { friendlyError } from './errors';

export const OAUTH_PROVIDERS = {
  // Supabase calls Microsoft "azure". Microsoft only returns the address when `email` is requested.
  google: { label: 'Google', scopes: undefined, reauthenticate: { prompt: 'select_account' } },
  azure: { label: 'Microsoft', scopes: 'email', reauthenticate: { prompt: 'login' } },
} as const;

export type OAuthProvider = keyof typeof OAUTH_PROVIDERS;

const isOAuthProvider = (value: string): value is OAuthProvider => Object.hasOwn(OAUTH_PROVIDERS, value);

/** The providers switched on in the Supabase project, so no button leads to a dead end. */
export function useEnabledProviders(): OAuthProvider[] {
  const query = useQuery({
    queryKey: ['auth-providers'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const response = await fetch(`${supabaseUrl}/auth/v1/settings`, { headers: { apikey: supabaseAnonKey! } });
      if (!response.ok) throw new Error('settings unavailable');
      const settings = await response.json() as { external?: Record<string, boolean> };
      return (Object.keys(OAUTH_PROVIDERS) as OAuthProvider[]).filter((id) => settings.external?.[id]);
    },
  });
  return query.data ?? [];
}

export async function signInWithProvider(provider: OAuthProvider, returnTo: unknown, options: { reauthenticate?: boolean } = {}) {
  const config = OAUTH_PROVIDERS[provider];
  rememberReturnPath(returnTo);
  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: `${window.location.origin}/auth/callback`,
      scopes: config.scopes,
      queryParams: options.reauthenticate ? config.reauthenticate : undefined,
    },
  });
  if (error) throw friendlyError(error);
}

/** How this particular session was authenticated, from the token's `amr` claim. */
export function sessionMethods(accessToken: string): string[] {
  try {
    const payload = JSON.parse(atob(accessToken.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))) as { amr?: { method: string }[] };
    return (payload.amr ?? []).map((entry) => entry.method);
  } catch {
    return [];
  }
}

/** How the signed-in account can authenticate. */
export function signInMethods(identities: { provider: string }[] | undefined) {
  const providers = [...new Set((identities ?? []).map((identity) => identity.provider))];
  return { hasPassword: providers.includes('email'), oauth: providers.filter(isOAuthProvider) };
}
