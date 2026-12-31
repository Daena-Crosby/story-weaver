import { useState } from 'react';
import { OAUTH_PROVIDERS, signInWithProvider, useEnabledProviders, type OAuthProvider } from '../../services/authProviders';
import { isLocalStack } from '../../services/supabase';
import { friendlyError } from '../../services/errors';
import { FormError } from './AuthLayout';

const LOGOS: Record<OAuthProvider, () => React.JSX.Element> = {
  google: () => (
    <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.33-1.58-5.04-3.7H.96v2.33A9 9 0 0 0 9 18z" />
      <path fill="#FBBC05" d="M3.96 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3-2.33z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.59C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.95l3 2.33C4.67 5.16 6.66 3.58 9 3.58z" />
    </svg>
  ),
  azure: () => (
    <svg width="16" height="16" viewBox="0 0 21 21" aria-hidden="true">
      <path fill="#f25022" d="M1 1h9v9H1z" /><path fill="#7fba00" d="M11 1h9v9h-9z" /><path fill="#00a4ef" d="M1 11h9v9H1z" /><path fill="#ffb900" d="M11 11h9v9h-9z" />
    </svg>
  ),
};

export function ProviderButtons({ returnTo }: { returnTo: string }) {
  const providers = useEnabledProviders();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState<OAuthProvider>();
  if (!providers.length) return null;

  const start = async (provider: OAuthProvider) => {
    setBusy(provider);
    setProblem(undefined);
    try {
      await signInWithProvider(provider, returnTo);
    } catch (error) {
      setProblem(friendlyError(error).message);
      setBusy(undefined);
    }
  };

  return (
    <div className="mb-5 space-y-2">
      {providers.map((provider) => {
        const Logo = LOGOS[provider];
        return (
          <button key={provider} type="button" className="btn w-full" disabled={Boolean(busy)} onClick={() => void start(provider)}>
            <Logo />Continue with {OAUTH_PROVIDERS[provider].label}
          </button>
        );
      })}
      {isLocalStack ? <p className="hint">Local development stack: these open a stand-in page, not Google or Microsoft.</p> : null}
      <FormError message={problem} />
      <p className="meta flex items-center gap-3 pt-2 text-[10px]" aria-hidden="true"><span className="h-px flex-1 bg-line" />or with email<span className="h-px flex-1 bg-line" /></p>
    </div>
  );
}
