import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { Field, Loading } from '../../components/ui';
import { supabase } from '../../services/supabase';
import { friendlyError } from '../../services/errors';
import { useAuth } from './AuthProvider';
import { AuthLayout, FormError, Notice, resetPasswordUrl, useCaptcha } from './AuthLayout';
import { linkError } from './linkError';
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

export function ResetPasswordPage() {
  const { session, loading, mfaRequired } = useAuth();
  const [params, setParams] = useSearchParams();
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
  const tokenHash = params.get('token_hash');

  const submit = handleSubmit(async ({ password }) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) setProblem(friendlyError(error).message);
    else setDone(true);
  });

  if (tokenHash && !failed) {
    return (
      <AuthLayout eyebrow="Account recovery" title="Choose a new password">
        <TokenConfirmation tokenHash={tokenHash} type="recovery" label="Continue" description="Continue to set a new password for your account."
          onVerified={() => setParams({}, { replace: true })} />
      </AuthLayout>
    );
  }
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
