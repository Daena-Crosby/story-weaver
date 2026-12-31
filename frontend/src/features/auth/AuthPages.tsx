import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { Field, Loading } from '../../components/ui';
import { Wordmark } from '../../components/layout/Wordmark';
import { isLocalStack, supabase } from '../../services/supabase';
import { friendlyError } from '../../services/errors';
import { useAuth } from './AuthProvider';
import { Captcha, captchaEnabled } from './Captcha';
import { email, newPassword } from './schemas';

const callbackUrl = () => `${window.location.origin}/auth/callback`;

export function AuthLayout({ eyebrow, title, children, footer }: { eyebrow: string; title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden flex-col justify-between border-r border-line-strong bg-surface p-12 lg:flex">
        <Wordmark />
        <blockquote className="max-w-md">
          <p className="font-display text-4xl font-medium italic leading-tight">“A place for every story to become a world.”</p>
          <p className="meta mt-6">Private by default · Your words remain yours</p>
        </blockquote>
        <p className="meta">The writer’s private society</p>
      </aside>
      <main className="flex items-center justify-center p-5 sm:p-10">
        <div className="page-enter w-full max-w-sm">
          <div className="mb-8 lg:hidden"><Wordmark /></div>
          <p className="eyebrow mb-1">{eyebrow}</p>
          <h1 className="page-title mb-6">{title}</h1>
          {children}
          {footer ? <div className="mt-6 space-y-1 border-t border-line pt-4 text-sm text-muted">{footer}</div> : null}
          {isLocalStack ? (
            <p className="mt-6 border border-line-strong p-3 text-xs text-muted">
              Local development stack: emails are not sent. Open <a className="underline" href={`${import.meta.env.VITE_SUPABASE_URL}/__dev/mail`} target="_blank" rel="noreferrer">local mail</a> to follow confirmation and reset links.
            </p>
          ) : null}
        </div>
      </main>
    </div>
  );
}

const FormError = ({ message }: { message?: string }) => message ? <p className="border border-oxblood p-3 text-sm text-danger" role="alert">{message}</p> : null;
const Notice = ({ children }: { children: ReactNode }) => <div className="border border-line-strong p-4 text-sm" role="status">{children}</div>;

function useCaptcha() {
  const [token, setToken] = useState<string>();
  const [resetKey, setResetKey] = useState(0);
  return { token, ready: !captchaEnabled || Boolean(token), reset: () => setResetKey((n) => n + 1), widget: <Captcha onToken={setToken} resetKey={resetKey} /> };
}

export function SignInPage() {
  const { session, expired } = useAuth();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/library';
  const captcha = useCaptcha();
  const [problem, setProblem] = useState<{ message: string; code?: string }>();
  const [resent, setResent] = useState(false);
  const { register, handleSubmit, getValues, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(z.object({ email, password: z.string().min(1, 'Enter your password.') })),
    defaultValues: { email: '', password: '' },
  });

  if (session) return <Navigate to={from} replace />;

  const submit = handleSubmit(async (values) => {
    setProblem(undefined);
    const { error } = await supabase.auth.signInWithPassword({ ...values, options: { captchaToken: captcha.token } });
    if (error) {
      const friendly = friendlyError(error);
      setProblem({ message: friendly.message, code: friendly.code });
      captcha.reset();
    }
  });

  const resend = async () => {
    const { error } = await supabase.auth.resend({ type: 'signup', email: getValues('email'), options: { emailRedirectTo: callbackUrl(), captchaToken: captcha.token } });
    if (error) setProblem({ message: friendlyError(error).message });
    else setResent(true);
  };

  return (
    <AuthLayout eyebrow="Welcome back" title="Sign in to your study" footer={<>
      <p>New here? <Link className="text-accent" to="/auth/sign-up">Create an account</Link></p>
      <p><Link className="text-accent" to="/auth/forgot-password">Forgotten your password?</Link></p>
    </>}>
      <form className="space-y-4" onSubmit={submit} noValidate>
        {expired ? <Notice>Your session ended. Sign in to carry on where you left off; unsaved manuscript changes are kept on this device.</Notice> : null}
        <Field label="Email" error={errors.email?.message}><input className="field" type="email" autoComplete="email" {...register('email')} /></Field>
        <Field label="Password" error={errors.password?.message}><input className="field" type="password" autoComplete="current-password" {...register('password')} /></Field>
        {captcha.widget}
        <FormError message={problem?.message} />
        {problem?.code === 'email_not_confirmed' ? (resent ? <Notice>A new confirmation link is on its way.</Notice>
          : <button type="button" className="btn w-full" onClick={resend}>Send the confirmation email again</button>) : null}
        <button type="submit" className="btn btn-primary w-full" disabled={isSubmitting || !captcha.ready}>{isSubmitting ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </AuthLayout>
  );
}

export function SignUpPage() {
  const { session } = useAuth();
  const captcha = useCaptcha();
  const [problem, setProblem] = useState<string>();
  const [sentTo, setSentTo] = useState<string>();
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(z.object({ name: z.string().trim().max(100), email, password: newPassword })),
    defaultValues: { name: '', email: '', password: '' },
  });

  if (session) return <Navigate to="/library" replace />;

  const submit = handleSubmit(async (values) => {
    setProblem(undefined);
    const { error } = await supabase.auth.signUp({
      email: values.email, password: values.password,
      options: { data: { display_name: values.name }, emailRedirectTo: callbackUrl(), captchaToken: captcha.token },
    });
    if (error) { setProblem(friendlyError(error).message); captcha.reset(); } else setSentTo(values.email);
  });

  return (
    <AuthLayout eyebrow="Membership" title={sentTo ? 'Confirm your email' : 'Create your account'}
      footer={<p>Already a member? <Link className="text-accent" to="/auth/sign-in">Sign in</Link></p>}>
      {sentTo ? (
        <Notice>If <strong>{sentTo}</strong> can be registered, a confirmation link has been sent to it. Follow the link to open your library.</Notice>
      ) : (
        <form className="space-y-4" onSubmit={submit} noValidate>
          <Field label="Name (optional)" error={errors.name?.message}><input className="field" autoComplete="name" {...register('name')} /></Field>
          <Field label="Email" error={errors.email?.message}><input className="field" type="email" autoComplete="email" {...register('email')} /></Field>
          <Field label="Password" hint="At least 10 characters, with letters and numbers." error={errors.password?.message}>
            <input className="field" type="password" autoComplete="new-password" {...register('password')} />
          </Field>
          {captcha.widget}
          <FormError message={problem} />
          <button type="submit" className="btn btn-primary w-full" disabled={isSubmitting || !captcha.ready}>{isSubmitting ? 'Creating…' : 'Create account'}</button>
          <p className="hint">By continuing you accept the <Link className="underline" to="/terms">terms</Link> and <Link className="underline" to="/privacy">privacy notice</Link>.</p>
        </form>
      )}
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const captcha = useCaptcha();
  const [problem, setProblem] = useState<string>();
  const [sent, setSent] = useState(false);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(z.object({ email })), defaultValues: { email: '' },
  });
  const submit = handleSubmit(async (values) => {
    const { error } = await supabase.auth.resetPasswordForEmail(values.email, { redirectTo: `${window.location.origin}/auth/reset-password`, captchaToken: captcha.token });
    if (error) { setProblem(friendlyError(error).message); captcha.reset(); } else setSent(true);
  });
  return (
    <AuthLayout eyebrow="Account recovery" title="Reset your password" footer={<p><Link className="text-accent" to="/auth/sign-in">Return to sign in</Link></p>}>
      {sent ? <Notice>If an account exists for that address, a reset link is on its way. Open it in this browser.</Notice> : (
        <form className="space-y-4" onSubmit={submit} noValidate>
          <Field label="Email" error={errors.email?.message}><input className="field" type="email" autoComplete="email" {...register('email')} /></Field>
          {captcha.widget}
          <FormError message={problem} />
          <button type="submit" className="btn btn-primary w-full" disabled={isSubmitting || !captcha.ready}>Send reset link</button>
        </form>
      )}
    </AuthLayout>
  );
}

function linkError(params: URLSearchParams): string | null {
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const code = params.get('error_code') ?? hash.get('error_code');
  if (!code && !params.get('error')) return null;
  return code === 'otp_expired' ? 'That link has expired or has already been used.' : 'That link could not be accepted.';
}

/** Gives the SDK time to exchange the code in the address before deciding there is no session. */
function useSettled(ms: number) {
  const [settled, setSettled] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setSettled(true), ms); return () => clearTimeout(timer); }, [ms]);
  return settled;
}

export function ResetPasswordPage() {
  const { session, loading, mfaRequired } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const settled = useSettled(2500);
  const [hadCode] = useState(() => params.has('code'));
  const [problem, setProblem] = useState<string>();
  const [done, setDone] = useState(false);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(z.object({ password: newPassword, repeat: z.string() }).refine((v) => v.password === v.repeat, { path: ['repeat'], message: 'The passwords do not match.' })),
    defaultValues: { password: '', repeat: '' },
  });
  const failed = linkError(params);

  const submit = handleSubmit(async ({ password }) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) setProblem(friendlyError(error).message);
    else setDone(true);
  });

  if (mfaRequired) return <Navigate to="/auth/mfa" replace state={{ from: '/auth/reset-password' }} />;
  if (!session && (loading || (!failed && !settled && hadCode))) return <Loading label="Checking your link" />;

  return (
    <AuthLayout eyebrow="Account recovery" title="Choose a new password">
      {done ? (
        <div className="space-y-4"><Notice>Your password has been changed.</Notice><button type="button" className="btn btn-primary w-full" onClick={() => navigate('/library', { replace: true })}>Go to your library</button></div>
      ) : !session ? (
        <div className="space-y-4">
          <FormError message={failed ?? 'This reset link cannot be used here. Request a new one and open it in the same browser.'} />
          <Link className="btn w-full" to="/auth/forgot-password">Request a new link</Link>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={submit} noValidate>
          <Field label="New password" error={errors.password?.message}><input className="field" type="password" autoComplete="new-password" {...register('password')} /></Field>
          <Field label="Repeat new password" error={errors.repeat?.message}><input className="field" type="password" autoComplete="new-password" {...register('repeat')} /></Field>
          <FormError message={problem} />
          <button type="submit" className="btn btn-primary w-full" disabled={isSubmitting}>Save new password</button>
        </form>
      )}
    </AuthLayout>
  );
}

export function CallbackPage() {
  const { session, loading } = useAuth();
  const [params] = useSearchParams();
  const settled = useSettled(2500);
  const [hadCode] = useState(() => params.has('code'));
  const failed = linkError(params);

  if (session) return <Navigate to="/library" replace />;
  if (!failed && (loading || (!settled && hadCode))) return <Loading label="Confirming your email" />;
  return (
    <AuthLayout eyebrow="Email confirmation" title={failed ? 'Link not accepted' : 'Please sign in'}>
      <div className="space-y-4">
        {failed ? <FormError message={failed} /> : <Notice>Your email is confirmed. Sign in to continue.</Notice>}
        <Link className="btn btn-primary w-full" to="/auth/sign-in">Sign in</Link>
      </div>
    </AuthLayout>
  );
}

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
