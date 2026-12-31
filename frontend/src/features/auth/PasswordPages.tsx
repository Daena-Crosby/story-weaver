import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, Navigate, useSearchParams } from 'react-router';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { Field, Loading } from '../../components/ui';
import { supabase } from '../../services/supabase';
import { friendlyError } from '../../services/errors';
import { useAuth } from './AuthProvider';
import { AuthLayout, FormError, Notice, resetPasswordUrl, useCaptcha } from './AuthLayout';
import { linkError } from './linkError';
import { endRecovery, isRecovering } from './recovery';
import { email, newPassword } from './schemas';
import { TokenConfirmation } from './TokenConfirmation';
import { useSettled } from './useSettled';

export function ForgotPasswordPage() {
  const captcha = useCaptcha();
  const [problem, setProblem] = useState<string>();
  const [sent, setSent] = useState(false);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(z.object({ email })), defaultValues: { email: '' },
  });
  const submit = handleSubmit(async (values) => {
    const { error } = await supabase.auth.resetPasswordForEmail(values.email, { redirectTo: resetPasswordUrl(), captchaToken: captcha.token });
    if (error) { setProblem(friendlyError(error).message); captcha.reset(); } else setSent(true);
  });
  return (
    <AuthLayout eyebrow="Account recovery" title="Reset your password" footer={<p><Link className="text-accent" to="/auth/sign-in">Return to sign in</Link></p>}>
      {sent ? <Notice>If an account exists for that address, a reset link is on its way. Check your inbox.</Notice> : (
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

const passwords = z.object({ password: newPassword, repeat: z.string() })
  .refine((v) => v.password === v.repeat, { path: ['repeat'], message: 'The passwords do not match.' });

/** `onSave` resolves to a message when the password could not be set. */
function NewPasswordForm({ onSave, children }: { onSave: (password: string) => Promise<string | null>; children?: ReactNode }) {
  const [problem, setProblem] = useState<string>();
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(passwords), defaultValues: { password: '', repeat: '' } });
  const submit = handleSubmit(async ({ password }) => setProblem((await onSave(password)) ?? undefined));
  return (
    <form className="space-y-4" onSubmit={submit} noValidate>
      <Field label="New password" error={errors.password?.message}><input className="field" type="password" autoComplete="new-password" {...register('password')} /></Field>
      <Field label="Repeat new password" error={errors.repeat?.message}><input className="field" type="password" autoComplete="new-password" {...register('repeat')} /></Field>
      {children}
      <FormError message={problem} />
      <button type="submit" className="btn btn-primary w-full" disabled={isSubmitting}>Save new password</button>
    </form>
  );
}

function PasswordChanged() {
  const { session } = useAuth();
  return (
    <div className="space-y-4">
      <Notice>Your password has been changed.</Notice>
      <Link className="btn btn-primary w-full" to={session ? '/library' : '/auth/sign-in'}>{session ? 'Return to your library' : 'Sign in'}</Link>
    </div>
  );
}

/** A reset from an emailed link, carried out on its own client so this browser's sign-in is untouched. */
function LinkedPasswordReset({ tokenHash }: { tokenHash: string }) {
  const [link, setLink] = useState<{ client: SupabaseClient; email: string; needsCode: boolean }>();
  const [code, setCode] = useState('');
  const [done, setDone] = useState(false);

  const verified = async (client: SupabaseClient, address: string) => {
    const { data } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    setLink({ client, email: address, needsCode: data?.nextLevel === 'aal2' && data.currentLevel !== 'aal2' });
  };

  const save = async (password: string) => {
    const { client, needsCode } = link!;
    if (needsCode) {
      const factors = await client.auth.mfa.listFactors();
      const factor = factors.data?.totp.find((f) => f.status === 'verified');
      const checked = factor ? await client.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() }) : { error: factors.error };
      if (checked.error) return friendlyError(checked.error).message;
      setLink({ ...link!, needsCode: false });
    }
    const { error } = await client.auth.updateUser({ password });
    if (error) return friendlyError(error).message;
    await client.auth.signOut({ scope: 'local' });
    setDone(true);
    return null;
  };

  return (
    <AuthLayout eyebrow="Account recovery" title="Choose a new password">
      {done ? <PasswordChanged /> : !link ? (
        <TokenConfirmation tokenHash={tokenHash} type="recovery" label="Continue" description="Continue to set a new password for your account." onVerified={verified} />
      ) : (
        <>
          <p className="mb-4 text-sm">For <strong>{link.email}</strong>. If that is not your address, close this page.</p>
          <NewPasswordForm onSave={save}>
            {link.needsCode ? <Field label="Six-digit code from your authenticator"><input className="field" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} /></Field> : null}
          </NewPasswordForm>
        </>
      )}
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const { session, loading, mfaRequired } = useAuth();
  const [params] = useSearchParams();
  const settled = useSettled(2500);
  const [hadCode] = useState(() => params.has('code'));
  const [done, setDone] = useState(false);
  const failed = linkError(params);
  const tokenHash = params.get('token_hash');

  if (tokenHash && !failed) return <LinkedPasswordReset tokenHash={tokenHash} />;
  // What follows serves Supabase's default email, whose code only works in the browser that asked.
  if (mfaRequired) return <Navigate to="/auth/mfa" replace state={{ from: '/auth/reset-password' }} />;
  if (!session && (loading || (!failed && !settled && hadCode))) return <Loading label="Checking your link" />;

  const save = async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return friendlyError(error).message;
    endRecovery();
    setDone(true);
    return null;
  };

  return (
    <AuthLayout eyebrow="Account recovery" title="Choose a new password">
      {done ? <PasswordChanged /> : !session ? (
        <div className="space-y-4">
          <FormError message={failed ?? 'This reset link cannot be used here. Request a new one and open it in the same browser.'} />
          <Link className="btn w-full" to="/auth/forgot-password">Request a new link</Link>
        </div>
      ) : !isRecovering(session.user.id) ? (
        <div className="space-y-4">
          <Notice>You are already signed in. To change your password, use account settings, where you confirm your current one.</Notice>
          <Link className="btn btn-primary w-full" to="/account">Open account settings</Link>
        </div>
      ) : <NewPasswordForm onSave={save} />}
    </AuthLayout>
  );
}
