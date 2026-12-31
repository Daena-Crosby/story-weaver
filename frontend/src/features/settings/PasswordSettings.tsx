import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Field } from '../../components/ui';
import { OAUTH_PROVIDERS, signInMethods } from '../../services/authProviders';
import { supabase } from '../../services/supabase';
import { friendlyError } from '../../services/errors';
import { useUser } from '../auth/AuthProvider';
import { resetPasswordUrl, useCaptcha } from '../auth/AuthLayout';
import { newPassword } from '../auth/schemas';

function ChangePassword() {
  const user = useUser();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const check = newPassword.safeParse(next);
    if (!check.success) { setProblem(check.error.issues[0]!.message); return; }
    setBusy(true);
    setProblem(undefined);
    const verified = await supabase.auth.signInWithPassword({ email: user.email!, password: current });
    const result = verified.error ? verified : await supabase.auth.updateUser({ password: next, current_password: current });
    if (result.error) setProblem(friendlyError(result.error).message);
    else { setCurrent(''); setNext(''); toast.success('Password changed.'); }
    setBusy(false);
  };
  return (
    <form className="space-y-3" onSubmit={submit}>
      <Field label="Current password"><input className="field" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required /></Field>
      <Field label="New password" error={problem}><input className="field" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required /></Field>
      <button type="submit" className="btn" disabled={busy || !current || !next}>Change password</button>
    </form>
  );
}

/** Accounts created with a provider have no password; adding one is proven through their inbox. */
function AddPassword() {
  const user = useUser();
  const captcha = useCaptcha();
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(user.email!, { redirectTo: resetPasswordUrl(), captchaToken: captcha.token });
    if (error) toast.error(friendlyError(error).message);
    else toast.success('Check your inbox for a link to choose a password.');
    captcha.reset();
    setBusy(false);
  };
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted">You do not have a password. You can add one as a second way to sign in.</p>
      {captcha.widget}
      <button type="button" className="btn" disabled={busy || !captcha.ready} onClick={send}>Email me a password link</button>
    </div>
  );
}

export function PasswordSettings() {
  const user = useUser();
  const { hasPassword, oauth } = signInMethods(user.identities);
  const methods = [...(hasPassword ? ['Email and password'] : []), ...oauth.map((id) => OAUTH_PROVIDERS[id].label)];
  return (
    <div className="space-y-3">
      <p className="text-sm">You sign in with: <strong>{methods.join(', ') || 'Email'}</strong></p>
      {hasPassword || !oauth.length ? <ChangePassword /> : <AddPassword />}
    </div>
  );
}
