import { useState } from 'react';
import { Link } from 'react-router';
import { reminderMessage } from '@shared/reminderMessage';
import { useUser } from '../features/auth/AuthProvider';
import { preferencesOf, useProfile } from '../services/profile';
import { browserTimeZone, localDate, useReminderSettings, useTodayWords, wordsStillDue } from '../services/reminders';

const dismissedKey = (userId: string) => `story-weavers.reminder-dismissed.${userId}`;

/** The in-app reminder, which works where browser notifications do not. */
export function ReminderBanner({ writeTo }: { writeTo?: string }) {
  const user = useUser();
  const profile = useProfile(user.id);
  const timeZone = profile.data?.timezone ?? browserTimeZone();
  const { settings } = useReminderSettings(user.id);
  const words = useTodayWords(user.id, timeZone);
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(dismissedKey(user.id)));

  if (!settings || words.data === undefined || dismissed === localDate(timeZone)) return null;
  const remaining = wordsStillDue({ enabled: settings.enabled, remindAt: settings.remind_at, goal: preferencesOf(profile.data).dailyGoal, words: words.data, timeZone });
  if (remaining === null) return null;
  const message = reminderMessage(remaining);

  const dismiss = () => {
    const today = localDate(timeZone);
    localStorage.setItem(dismissedKey(user.id), today);
    setDismissed(today);
  };

  return (
    <aside aria-label="Writing reminder" className="bookplate mb-6 flex flex-wrap items-center gap-3 p-4">
      <p className="min-w-0 flex-1 text-sm"><strong className="font-display text-xl">{message.title}.</strong> {message.body}</p>
      <div className="relative z-[1] flex gap-2">
        {writeTo ? <Link className="btn btn-sm btn-primary" to={writeTo}>Write now</Link> : null}
        <button type="button" className="btn btn-sm btn-quiet" onClick={dismiss}>Not today</button>
      </div>
    </aside>
  );
}
