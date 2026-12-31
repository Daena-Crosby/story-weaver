import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, Navigate } from 'react-router';
import { z } from 'zod';
import { Field } from '../../components/ui';
import { supabase } from '../../services/supabase';
import { friendlyError } from '../../services/errors';
import { useAuth } from './AuthProvider';
import { AuthLayout, callbackUrl, FormError, Notice, useCaptcha } from './AuthLayout';
import { ProviderButtons } from './ProviderButtons';
import { email, newPassword } from './schemas';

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
        <>
          <ProviderButtons returnTo="/library" />
          <form className="space-y-4" onSubmit={submit} noValidate>
            <Field label="Name (optional)" error={errors.name?.message}><input className="field" autoComplete="name" {...register('name')} /></Field>
            <Field label="Email" error={errors.email?.message}><input className="field" type="email" autoComplete="email" {...register('email')} /></Field>
            <Field label="Password" hint="At least 10 characters, with letters and numbers." error={errors.password?.message}>
              <input className="field" type="password" autoComplete="new-password" {...register('password')} />
            </Field>
            {captcha.widget}
            <FormError message={problem} />
            <button type="submit" className="btn btn-primary w-full" disabled={isSubmitting || !captcha.ready}>{isSubmitting ? 'Creating…' : 'Create account'}</button>
          </form>
          <p className="hint mt-4">By continuing you accept the <Link className="underline" to="/terms">terms</Link> and <Link className="underline" to="/privacy">privacy notice</Link>.</p>
        </>
      )}
    </AuthLayout>
  );
}
