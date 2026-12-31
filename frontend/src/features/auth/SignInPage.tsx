import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, Navigate, useLocation } from 'react-router';
import { z } from 'zod';
import { Field } from '../../components/ui';
import { supabase } from '../../services/supabase';
import { friendlyError } from '../../services/errors';
import { useAuth } from './AuthProvider';
import { AuthLayout, callbackUrl, FormError, Notice, useCaptcha } from './AuthLayout';
import { ProviderButtons } from './ProviderButtons';
import { email } from './schemas';

export function SignInPage() {
  const { session, expired } = useAuth();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/library';
  const captcha = useCaptcha();
  const [problem, setProblem] = useState<{ message: string; code?: string }>();
  const [resent, setResent] = useState(false);
  const { register, handleSubmit, getValues, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(z.object({ email, password: z.string().min(1, 'Enter your password.') })),
    defaultValues: { email: (location.state as { email?: string } | null)?.email ?? '', password: '' },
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
      {expired ? <div className="mb-4"><Notice>Your session ended. Sign in to carry on where you left off; unsaved manuscript changes are kept on this device.</Notice></div> : null}
      <ProviderButtons returnTo={from} />
      <form className="space-y-4" onSubmit={submit} noValidate>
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
