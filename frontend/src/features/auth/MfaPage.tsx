import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { Field } from '../../components/ui';
import { supabase } from '../../services/supabase';
import { friendlyError } from '../../services/errors';
import { useAuth } from './AuthProvider';
import { AuthLayout, FormError } from './AuthLayout';

export function MfaPage() {
  const { session, mfaRequired, refreshAssurance, signOut } = useAuth();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/library';
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  if (!session) return <Navigate to="/auth/sign-in" replace />;
  if (!mfaRequired) return <Navigate to={from} replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(undefined);
    const factors = await supabase.auth.mfa.listFactors();
    const factor = factors.data?.totp.find((f) => f.status === 'verified');
    const result = factor ? await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() }) : { error: factors.error ?? new Error('No factor') };
    if (result.error) setProblem(friendlyError(result.error).message);
    else await refreshAssurance();
    setBusy(false);
  };

  return (
    <AuthLayout eyebrow="Two-step verification" title="Enter your code" footer={<p><button type="button" className="text-accent" onClick={() => void signOut()}>Sign out</button></p>}>
      <form className="space-y-4" onSubmit={submit}>
        <Field label="Six-digit code from your authenticator"><input className="field tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} /></Field>
        <FormError message={problem} />
        <button type="submit" className="btn btn-primary w-full" disabled={busy || code.trim().length !== 6}>Verify</button>
      </form>
    </AuthLayout>
  );
}
