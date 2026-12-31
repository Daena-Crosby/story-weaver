import { useState } from 'react';
import { Link } from 'react-router';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createEmailLinkClient } from '../../services/supabase';
import { friendlyError } from '../../services/errors';
import { FormError } from './AuthLayout';

type Props = {
  tokenHash: string;
  type: 'email' | 'recovery';
  label: string;
  description: string;
  /** Receives the isolated client holding the session the link opened. */
  onVerified: (client: SupabaseClient, email: string) => void | Promise<void>;
};

/**
 * Spends an emailed token only when the reader presses the button, so mail scanners that open
 * links cannot use it up, and the link works on a different device from the one that asked for it.
 */
export function TokenConfirmation({ tokenHash, type, label, description, onVerified }: Props) {
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    setProblem(undefined);
    const client = createEmailLinkClient();
    const { data, error } = await client.auth.verifyOtp({ token_hash: tokenHash, type });
    if (error) {
      setProblem(friendlyError(error).message);
      setBusy(false);
    } else {
      await onVerified(client, data.user?.email ?? '');
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">{description}</p>
      <FormError message={problem} />
      <button type="button" className="btn btn-primary w-full" disabled={busy} onClick={confirm}>{busy ? 'Checking…' : label}</button>
      {problem ? <Link className="btn w-full" to={type === 'recovery' ? '/auth/forgot-password' : '/auth/sign-in'}>{type === 'recovery' ? 'Request a new link' : 'Go to sign in'}</Link> : null}
    </div>
  );
}
