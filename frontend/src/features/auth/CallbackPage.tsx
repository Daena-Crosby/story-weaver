import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { Loading } from '../../components/ui';
import { clearReturnPath, readReturnPath } from '../../lib/returnPath';
import { useAuth } from './AuthProvider';
import { AuthLayout, FormError, Notice } from './AuthLayout';
import { linkError } from './linkError';
import { TokenConfirmation } from './TokenConfirmation';
import { useSettled } from './useSettled';

/** Where email confirmation links and sign-in providers return to. */
export function CallbackPage() {
  const { session, loading } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const settled = useSettled(2500);
  const [hadCode] = useState(() => params.has('code'));
  const [returnTo] = useState(readReturnPath);
  const failed = linkError(params);
  const tokenHash = params.get('token_hash');

  useEffect(() => { if (session || failed) clearReturnPath(); }, [session, failed]);

  // Checked before the session: the link may belong to a different account from the signed-in one.
  if (tokenHash && !failed) {
    return (
      <AuthLayout eyebrow="Membership" title="Confirm your email">
        <TokenConfirmation tokenHash={tokenHash} type="email" label="Confirm my email" description="One press and your library is open."
          onVerified={() => navigate('/library', { replace: true })} />
      </AuthLayout>
    );
  }
  if (session && !failed) return <Navigate to={returnTo ?? '/library'} replace />;
  if (!failed && (loading || (!settled && hadCode))) return <Loading label="Signing you in" />;
  return (
    <AuthLayout eyebrow="Membership" title={failed ? 'Sign-in not completed' : 'Please sign in'}>
      <div className="space-y-4">
        {failed ? <FormError message={failed} /> : <Notice>Your email is confirmed. Sign in to continue.</Notice>}
        <Link className="btn btn-primary w-full" to={session ? '/library' : '/auth/sign-in'}>{session ? 'Return to your library' : 'Sign in'}</Link>
      </div>
    </AuthLayout>
  );
}
