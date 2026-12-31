import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { reminderMessage } from '@shared/reminderMessage';
import { Field } from '../../components/ui';
import { friendlyError } from '../../services/errors';
import { disablePush, enablePush, isPushOn, previewNotification, pushSupport } from '../../services/push';
import { useReminderSettings } from '../../services/reminders';
import { useUser } from '../auth/AuthProvider';

const UNAVAILABLE = {
  'needs-install': 'On iPhone and iPad, first add Story Weavers to your Home Screen (Share, then Add to Home Screen) and open it from there. Notifications need iOS 16.4 or later.',
  unsupported: 'This browser cannot receive notifications.',
  'not-configured': 'Browser notifications are not set up on this installation yet.',
};

function DeviceNotifications() {
  const user = useUser();
  const client = useQueryClient();
  const support = pushSupport();
  const [busy, setBusy] = useState(false);
  const status = useQuery({ queryKey: ['push-status', user.id], queryFn: isPushOn, enabled: support === 'supported', staleTime: 0 });

  if (support !== 'supported') return <p className="text-sm text-muted">{UNAVAILABLE[support]} You will still see a reminder inside the app.</p>;

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast.error(friendlyError(error).message);
    } finally {
      setBusy(false);
      await client.invalidateQueries({ queryKey: ['push-status', user.id] });
    }
  };

  const turnOn = () => run(async () => {
    if (await enablePush(user.id) === 'denied') toast.error('Notifications are blocked. Allow them for this site in your browser settings.');
  });

  return (
    <div className="space-y-2">
      <p className="text-sm">Notifications on this browser are <strong>{status.data ? 'on' : 'off'}</strong>.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" disabled={busy} onClick={status.data ? () => run(() => disablePush(user.id)) : turnOn}>{status.data ? 'Turn off on this browser' : 'Turn on for this browser'}</button>
        {status.data ? <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => run(() => { const m = reminderMessage(250); return previewNotification(m.title, m.body); })}>Preview a notification</button> : null}
      </div>
    </div>
  );
}

export function ReminderSettingsPanel({ goal, timeZone }: { goal: number; timeZone: string }) {
  const user = useUser();
  const client = useQueryClient();
  const { settings, save } = useReminderSettings(user.id);
  if (!settings) return <p className="text-sm text-muted">Loading…</p>;

  const toggle = async (enabled: boolean) => {
    // The permission prompt must follow straight from the click, before anything else is awaited.
    const push = enabled && pushSupport() === 'supported' ? enablePush(user.id) : null;
    save({ enabled });
    try {
      if (await push === 'denied') toast.info('Notifications are blocked, so reminders will appear inside the app only.');
      if (!enabled) await disablePush(user.id);
    } catch (error) {
      toast.error(friendlyError(error).message);
    }
    await client.invalidateQueries({ queryKey: ['push-status', user.id] });
  };

  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.enabled} onChange={(e) => void toggle(e.target.checked)} />Remind me when I have not reached my daily word goal</label>
      {settings.enabled ? (
        <>
          <Field label="Remind me at" hint={`Your time zone: ${timeZone}.`}>
            <input type="time" className="field max-w-40" value={settings.remind_at} onChange={(e) => { if (e.target.value) save({ remind_at: e.target.value }); }} />
          </Field>
          {goal <= 0 ? <p className="hint">Set a daily word goal above to receive reminders.</p> : null}
          <DeviceNotifications />
        </>
      ) : null}
      <p className="hint">At most one reminder a day, only while you are short of your goal of {goal.toLocaleString()} words. It may arrive up to 15 minutes after the time you choose. Delivery depends on your browser and operating system: on a computer the browser usually has to be running, though it can be in the background. Signing out turns notifications off on that browser until you sign in again.</p>
    </div>
  );
}
