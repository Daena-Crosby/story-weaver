import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { Loading } from '../../components/ui';
import { clearReturnPath, readReturnPath } from '../../lib/returnPath';
import { sessionMethods } from '../../services/authProviders';
import { useAuth } from './AuthProvider';
import { AuthLayout, FormError, Notice } from './AuthLayout';
import { linkError } from './linkError';
import { TokenConfirmation } from './TokenConfirmation';
import { useSettled } from './useSettled';

/**
 * Confirming an address never signs anyone in. Someone else may have registered it first with their
 * own password, so the reader has to show they know the password (or reset it).
 */
function Confirmed({ email, signedInElsewhere }: { email: string; signedInElsewhere: boolean }) {
  return (
    <AuthLayout eyebrow="Membership" title="Email confirmed">
      <div className="space-y-4">
        <Notice><strong>{email}</strong> is confirmed. Sign in with the password you chose.</Notice>
        <p className="hint">If it is not accepted, someone else may have registered your address first. Reset the password from the sign-in page to take the account over.</p>
        {signedInElsewhere
          ? <Link className="btn btn-primary w-full" to="/library">Return to your library</Link>
          : <Link className="btn btn-primary w-full" to="/auth/sign-in" state={{ email }}>Sign in</Link>}
      </div>
    </AuthLayout>
  );
}

/** Where email confirmation links and sign-in providers return to. */
export function CallbackPage() {
  const { session, loading, signOut } = useAuth();
  const [params] = useSearchParams();
  const settled = useSettled(2500);
  const [hadCode] = useState(() => params.has('code'));
  const [returnTo] = useState(readReturnPath);
  const [confirmed, setConfirmed] = useState<string>();
  const failed = linkError(params);
  const tokenHash = params.get('token_hash');
  // Supabase's default confirmation email trades a code for a session, which must not be kept either.
  const signupSession = hadCode && session && sessionMethods(session.access_token).includes('email/signup') ? session.user.email ?? '' : null;

  useEffect(() => { if (session || failed) clearReturnPath(); }, [session, failed]);
  useEffect(() => {
    if (signupSession === null) return;
    setConfirmed(signupSession);
    void signOut();
  }, [signupSession, signOut]);

  if (confirmed !== undefined || signupSession !== null) {
    return <Confirmed email={confirmed ?? signupSession ?? ''} signedInElsewhere={Boolean(session) && signupSession === null} />;
  }
  // Checked before the session: the link may belong to a different account from the signed-in one.
  if (tokenHash && !failed) {
    return (
      <AuthLayout eyebrow="Membership" title="Confirm your email">
        <TokenConfirmation tokenHash={tokenHash} type="email" label="Confirm my email" description="One press confirms your address."
          onVerified={async (client, email) => {
            await client.auth.signOut({ scope: 'local' });
            setConfirmed(email);
          }} />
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
