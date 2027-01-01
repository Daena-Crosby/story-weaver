import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Field, Loading, PageHeader } from '../../components/ui';
import { useConfirm } from '../../components/ui/confirm';
import { supabase } from '../../services/supabase';
import { friendlyError, unwrap } from '../../services/errors';
import { preferencesOf, useProfile, useTextSize, useUpdateProfile, type Theme } from '../../services/profile';
import { collectAccount, jsonBlob } from '../../services/exportData';
import { downloadBlob } from '../../lib/format';
import { TextSizeControl } from '../../components/TextSizeControl';
import { useAuth, useUser } from '../auth/AuthProvider';
import { DeleteAccount } from './DeleteAccount';
import { PasswordSettings } from './PasswordSettings';
import { ReminderSettingsPanel } from './ReminderSettings';
import { TwoStepSettings } from './TwoStepSettings';

const Section = ({ title, description, children }: { title: string; description: string; children: ReactNode }) => (
  <section className="grid gap-4 border-b border-line py-8 lg:grid-cols-[260px_1fr]" aria-label={title}>
    <div><h2 className="section-title">{title}</h2><p className="mt-1 text-sm text-muted">{description}</p></div>
    <div className="max-w-xl min-w-0 space-y-4">{children}</div>
  </section>
);

export function AccountPage() {
  const user = useUser();
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const profile = useProfile(user.id);
  const update = useUpdateProfile(user.id);
  const [textSize, setTextSize] = useTextSize(user.id);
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
        <TextSizeControl value={textSize} onChange={setTextSize} />
        <Field label="Line spacing"><select className="field" value={prefs.editorLeading} onChange={(e) => set({ editorLeading: Number(e.target.value) })}><option value={1.65}>Compact</option><option value={1.75}>Comfortable</option><option value={1.85}>Airy</option></select></Field>
        <Field label="Daily word goal"><input className="field" type="number" min={0} max={100000} defaultValue={prefs.dailyGoal} onBlur={(e) => set({ dailyGoal: Math.max(0, Number(e.target.value) || 0) })} /></Field>
        <p className="hint">Manuscripts always save automatically, 0.7 seconds after you pause.</p>
      </Section>

      <Section title="Reminders" description="A nudge when the day’s words are not yet written. Off unless you turn it on.">
        <ReminderSettingsPanel goal={prefs.dailyGoal} timeZone={profile.data?.timezone ?? 'UTC'} />
      </Section>

      <Section title="Assistance" description="AI is optional. Nothing is sent without your consent each time.">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={prefs.aiEnabled} onChange={(e) => set({ aiEnabled: e.target.checked })} />Offer AI assistance in my projects</label>
        <button type="button" className="btn btn-sm" onClick={clearAi}>Delete AI history</button>
      </Section>

      <Section title="Security" description="Sign-in methods, password, two-step verification and sessions.">
        <PasswordSettings />
        <hr className="rule" />
        <TwoStepSettings />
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
