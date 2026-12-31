import { useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Field, Loading, Modal, PageHeader } from '../../components/ui';
import { useConfirm } from '../../components/ui/confirm';
import { isLocalStack, supabase } from '../../services/supabase';
import { friendlyError, unwrap } from '../../services/errors';
import { preferencesOf, useProfile, useUpdateProfile, type Theme } from '../../services/profile';
import { invokeFunction } from '../../services/assets';
import { collectAccount, jsonBlob } from '../../services/exportData';
import { downloadBlob } from '../../lib/format';
import { useAuth, useUser } from '../auth/AuthProvider';
import { newPassword } from '../auth/schemas';

const Section = ({ title, description, children }: { title: string; description: string; children: ReactNode }) => (
  <section className="grid gap-4 border-b border-line py-8 lg:grid-cols-[260px_1fr]" aria-label={title}>
    <div><h2 className="section-title">{title}</h2><p className="mt-1 text-sm text-muted">{description}</p></div>
    <div className="max-w-xl min-w-0 space-y-4">{children}</div>
  </section>
);

function PasswordForm() {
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

function TwoStep() {
  const client = useQueryClient();
  const confirm = useConfirm();
  const { refreshAssurance } = useAuth();
  const factors = useQuery({
    queryKey: ['mfa-factors'],
    queryFn: async () => {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw friendlyError(error);
      return data;
    },
  });
  const [enrolment, setEnrolment] = useState<{ id: string; qr: string; secret: string }>();
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string>();

  if (isLocalStack) return <p className="text-sm text-muted">Two-step verification needs a Supabase project; it is not available in the local development stack.</p>;
  const verified = factors.data?.totp.find((f) => f.status === 'verified');

  const enrol = async () => {
    setProblem(undefined);
    for (const stale of factors.data?.all.filter((f) => f.status !== 'verified') ?? []) await supabase.auth.mfa.unenroll({ factorId: stale.id });
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Authenticator ${Date.now()}` });
    if (error) toast.error(friendlyError(error).message);
    else setEnrolment({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  };

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: enrolment!.id, code: code.trim() });
    if (error) { setProblem(friendlyError(error).message); return; }
    setEnrolment(undefined);
    setCode('');
    await refreshAssurance();
    await client.invalidateQueries({ queryKey: ['mfa-factors'] });
    toast.success('Two-step verification is on.');
  };

  const disable = async () => {
    if (!(await confirm({ title: 'Turn off two-step verification?', message: 'Your account will be protected by your password alone.', danger: true, confirmLabel: 'Turn off' }))) return;
    const { error } = await supabase.auth.mfa.unenroll({ factorId: verified!.id });
    if (error) toast.error(friendlyError(error).message);
    else { await refreshAssurance(); await client.invalidateQueries({ queryKey: ['mfa-factors'] }); toast.success('Two-step verification is off.'); }
  };

  return (
    <div>
      <p className="text-sm">Two-step verification is <strong>{verified ? 'on' : 'off'}</strong>.</p>
      <button type="button" className="btn mt-2" onClick={verified ? disable : enrol} disabled={factors.isPending}>{verified ? 'Turn off' : 'Set up an authenticator app'}</button>
      <Modal open={Boolean(enrolment)} onOpenChange={(open) => { if (!open) setEnrolment(undefined); }} title="Set up an authenticator" description="Scan the code with your authenticator app, then enter the six digits it shows.">
        {enrolment ? (
          <form className="space-y-3" onSubmit={verify}>
            <img src={enrolment.qr} alt="QR code for your authenticator" className="mx-auto h-44 w-44 bg-white p-2" />
            <p className="break-all text-center text-xs text-muted">Or enter this key: {enrolment.secret}</p>
            <Field label="Six-digit code" error={problem}><input className="field" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} /></Field>
            <button type="submit" className="btn btn-primary" disabled={code.trim().length !== 6}>Turn on</button>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}

function DeleteAccount() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [word, setWord] = useState('');
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(undefined);
    try {
      await invokeFunction('delete-account', { password, confirm: word });
      await signOut();
      navigate('/', { replace: true });
      toast.success('Your account and its contents have been deleted.');
    } catch (error) {
      setProblem(friendlyError(error).message);
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="btn btn-danger" onClick={() => { setPassword(''); setWord(''); setProblem(undefined); setOpen(true); }}>Delete my account</button>
      <Modal open={open} onOpenChange={setOpen} title="Delete your account" description="Every project, manuscript, image and record is removed. Database backups expire on their own schedule. This cannot be undone.">
        <form className="space-y-3" onSubmit={submit}>
          <Field label="Your password"><input className="field" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <Field label="Type DELETE to confirm" error={problem}><input className="field" value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" /></Field>
          <button type="submit" className="btn btn-danger" disabled={busy || !password || word !== 'DELETE'}>{busy ? 'Deleting…' : 'Delete everything'}</button>
        </form>
      </Modal>
    </>
  );
}

export function AccountPage() {
  const user = useUser();
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const profile = useProfile(user.id);
  const update = useUpdateProfile(user.id);
  const confirm = useConfirm();
  const [exporting, setExporting] = useState(false);
  if (profile.isPending) return <Loading />;
  const prefs = preferencesOf(profile.data);
  const set = (preferences: Partial<typeof prefs>) => update.mutate({ preferences });

  const exportAll = async () => {
    setExporting(true);
    try {
      downloadBlob(jsonBlob(await collectAccount(user.id)), 'story-weavers-export.json');
    } catch (error) {
      toast.error(friendlyError(error).message);
    } finally {
      setExporting(false);
    }
  };

  const clearAi = async () => {
    if (!(await confirm({ title: 'Delete AI history?', message: 'Removes the record of your AI requests. Prompts and replies were never stored.', danger: true, confirmLabel: 'Delete history' }))) return;
    try {
      unwrap(await supabase.from('ai_jobs').delete().eq('owner_id', user.id));
      toast.success('AI history deleted.');
    } catch (error) {
      toast.error(friendlyError(error).message);
    }
  };

  const endSessions = async (scope: 'others' | 'global') => {
    if (scope === 'global') { await signOut('global'); navigate('/auth/sign-in'); return; }
    const { error } = await supabase.auth.signOut({ scope: 'others' });
    if (error) toast.error(friendlyError(error).message);
    else toast.success('Other sessions have been signed out.');
  };

  return (
    <div className="page-enter">
      <PageHeader eyebrow="Your membership" title="Account settings" />

      <Section title="Profile" description="How the library addresses you.">
        <Field label="Display name"><input className="field" defaultValue={profile.data?.display_name ?? ''} maxLength={100} onBlur={(e) => { if (e.target.value.trim() !== (profile.data?.display_name ?? '')) update.mutate({ display_name: e.target.value.trim() }, { onSuccess: () => toast.success('Profile saved.') }); }} /></Field>
        <Field label="Email"><input className="field" value={user.email ?? ''} readOnly /></Field>
      </Section>

      <Section title="Appearance" description="Walnut for evenings, parchment for daylight.">
        <div role="radiogroup" aria-label="Theme" className="flex flex-wrap gap-2">
          {([['walnut', 'Dark walnut'], ['parchment', 'Parchment'], ['system', 'Follow system']] as [Theme, string][]).map(([value, label]) => (
            <button key={value} type="button" role="radio" aria-checked={prefs.theme === value} className="btn" data-active={prefs.theme === value} onClick={() => set({ theme: value })}>{label}</button>
          ))}
        </div>
      </Section>

      <Section title="Writing" description="Applies to the manuscript editor on every device.">
        <label className="block"><span className="label">Text size: {prefs.editorSize}px</span><input type="range" min={16} max={22} className="w-full accent-[var(--brass)]" defaultValue={prefs.editorSize} onPointerUp={(e) => set({ editorSize: Number(e.currentTarget.value) })} onKeyUp={(e) => set({ editorSize: Number(e.currentTarget.value) })} /></label>
        <Field label="Line spacing"><select className="field" value={prefs.editorLeading} onChange={(e) => set({ editorLeading: Number(e.target.value) })}><option value={1.65}>Compact</option><option value={1.75}>Comfortable</option><option value={1.85}>Airy</option></select></Field>
        <Field label="Daily word goal"><input className="field" type="number" min={0} max={100000} defaultValue={prefs.dailyGoal} onBlur={(e) => set({ dailyGoal: Math.max(0, Number(e.target.value) || 0) })} /></Field>
        <p className="hint">Manuscripts always save automatically, 0.7 seconds after you pause.</p>
      </Section>

      <Section title="Assistance" description="AI is optional. Nothing is sent without your consent each time.">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={prefs.aiEnabled} onChange={(e) => set({ aiEnabled: e.target.checked })} />Offer AI assistance in my projects</label>
        <button type="button" className="btn btn-sm" onClick={clearAi}>Delete AI history</button>
      </Section>

      <Section title="Security" description="Password, two-step verification and sessions.">
        <PasswordForm />
        <hr className="rule" />
        <TwoStep />
        <hr className="rule" />
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" onClick={() => void endSessions('others')}>Sign out other sessions</button>
          <button type="button" className="btn" onClick={() => void endSessions('global')}>Sign out everywhere</button>
        </div>
        <p className="hint">Access tokens already issued elsewhere remain valid until they expire, at most one hour.</p>
      </Section>

      <Section title="Your data" description="A complete, portable copy.">
        <button type="button" className="btn" disabled={exporting} onClick={exportAll}>{exporting ? 'Gathering…' : 'Export everything (JSON)'}</button>
      </Section>

      <Section title="Close account" description="Permanent removal of your account and work."><DeleteAccount /></Section>
    </div>
  );
}
