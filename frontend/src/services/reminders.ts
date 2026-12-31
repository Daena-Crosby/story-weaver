// The writer's local calendar, daily progress and reminder preferences.
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from './supabase';
import { friendlyError, unwrap } from './errors';
import type { Profile } from './profile';

export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

const parts = (timeZone: string, at: Date) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).formatToParts(at).map((part) => [part.type, part.value]));

/** `YYYY-MM-DD` as the calendar reads in that time zone. */
export function localDate(timeZone: string, at = new Date()) {
  const p = parts(timeZone, at);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Words still wanted if the reminder time has passed today, otherwise null. */
export function wordsStillDue(input: { enabled: boolean; remindAt: string; goal: number; words: number; timeZone: string; now?: Date }): number | null {
  if (!input.enabled || input.goal <= 0 || input.words >= input.goal) return null;
  const p = parts(input.timeZone, input.now ?? new Date());
  return `${p.hour}:${p.minute}` >= input.remindAt.slice(0, 5) ? input.goal - Math.max(0, input.words) : null;
}

export function useTodayWords(userId: string, timeZone: string) {
  const date = localDate(timeZone);
  return useQuery({
    queryKey: ['today-words', userId, date],
    refetchOnMount: 'always',
    queryFn: async () => {
      const { data, error } = await supabase.from('daily_word_totals').select('words').eq('local_date', date).maybeSingle();
      if (error) throw friendlyError(error);
      return Math.max(0, data?.words ?? 0);
    },
  });
}

export type ReminderSettings = { enabled: boolean; remind_at: string };
const DEFAULTS: ReminderSettings = { enabled: false, remind_at: '19:00' };

export function useReminderSettings(userId: string) {
  const client = useQueryClient();
  const key = ['reminder-settings', userId];
  // Held here until saved, so a controlled checkbox or time field never jumps back while waiting.
  const [edit, setEdit] = useState<ReminderSettings>();
  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await supabase.from('reminder_settings').select('enabled, remind_at').maybeSingle();
      if (error) throw friendlyError(error);
      return data ? { enabled: data.enabled, remind_at: data.remind_at.slice(0, 5) } : DEFAULTS;
    },
  });
  const mutation = useMutation({
    mutationFn: async (next: ReminderSettings) => {
      unwrap(await supabase.from('reminder_settings').upsert({ user_id: userId, ...next }).select('user_id').single());
    },
    onSuccess: (_result, next) => client.setQueryData(key, next),
    onError: (error) => { toast.error(friendlyError(error).message); void client.invalidateQueries({ queryKey: key }); },
    onSettled: (_result, _error, next) => setEdit((current) => current === next ? undefined : current),
  });
  const settings = edit ?? query.data;
  const save = (change: Partial<ReminderSettings>) => {
    const next = { ...(settings ?? DEFAULTS), ...change };
    setEdit(next);
    mutation.mutate(next);
  };
  return { settings, save };
}

/** Keeps the stored time zone matching this device, so "today" and reminder times are the writer's own. */
export function useSyncTimeZone(profile: Profile | null | undefined) {
  const client = useQueryClient();
  useEffect(() => {
    const zone = browserTimeZone();
    if (!profile || profile.timezone === zone) return;
    void supabase.from('profiles').update({ timezone: zone }).eq('id', profile.id).select('*').single().then(({ data }) => {
      if (data) client.setQueryData(['profile', profile.id], data);
    });
  }, [profile, client]);
}
