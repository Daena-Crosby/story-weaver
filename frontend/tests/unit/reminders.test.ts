import { describe, expect, it } from 'vitest';
import { isPushEndpoint, reminderMessage } from '../../../backend/supabase/functions/_shared/reminderMessage';
import { localDate, wordsStillDue } from '../../src/services/reminders';

describe('reminders in the app', () => {
  const base = { enabled: true, remindAt: '19:00', goal: 500, words: 120, timeZone: 'Asia/Tokyo', now: new Date('2030-03-05T10:00:00Z') };

  it('appear from the chosen local time while the goal is unmet', () => {
    expect(wordsStillDue(base)).toBe(380);
    expect(wordsStillDue({ ...base, now: new Date('2030-03-05T09:59:00Z') })).toBeNull();
    expect(wordsStillDue({ ...base, words: 500 })).toBeNull();
    expect(wordsStillDue({ ...base, enabled: false })).toBeNull();
    expect(wordsStillDue({ ...base, goal: 0 })).toBeNull();
  });

  it('use the writer\'s calendar day', () => {
    const at = new Date('2030-03-05T20:00:00Z');
    expect(localDate('Asia/Tokyo', at)).toBe('2030-03-06');
    expect(localDate('America/Los_Angeles', at)).toBe('2030-03-05');
  });

  it('are worded by how far there is to go', () => {
    expect(reminderMessage(40).body).toBe('You are only 40 words away from today’s writing goal.');
    expect(reminderMessage(1).body).toContain('1 word away');
    expect(reminderMessage(1500).body).toContain('1,500 words remain');
  });

  it('are only ever sent to browser push services', () => {
    expect(isPushEndpoint('https://wns2-par02p.notify.windows.com/w/?token=x')).toBe(true);
    expect(isPushEndpoint('https://localhost/push')).toBe(false);
    expect(isPushEndpoint('https://notify.windows.com.attacker.example/x')).toBe(false);
  });
});
