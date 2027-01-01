import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPushSender } from '../../../backend/supabase/functions/_shared/webPush';
import { recoverFromStaleChunks } from '../../src/app/staleChunks';
import { sessionMethods } from '../../src/services/authProviders';

describe('recovering after a deployment', () => {
  beforeEach(() => sessionStorage.clear());

  it('reloads once when a page file has gone, then lets the error show', () => {
    const reload = vi.fn();
    recoverFromStaleChunks(reload);
    const first = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(first);
    const second = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(second);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(first.defaultPrevented).toBe(true);
    expect(second.defaultPrevented).toBe(false);
  });
});

describe('push delivery', () => {
  const env = (name: string) => ({ VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', VAPID_SUBJECT: 'mailto:a@b.test' })[name];
  const target = { endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'p', auth: 'a' } };

  it('reports the push service\'s answer, including failures', async () => {
    const send = vi.fn().mockResolvedValueOnce({ statusCode: 201 }).mockRejectedValueOnce({ statusCode: 410 }).mockRejectedValueOnce(new Error('offline'));
    const deliver = createPushSender(env, send);
    expect([await deliver(target, '{}'), await deliver(target, '{}'), await deliver(target, '{}')]).toEqual([201, 410, 0]);
    expect(send.mock.calls[0]![2]).toMatchObject({ vapidDetails: { subject: 'mailto:a@b.test', publicKey: 'pub', privateKey: 'priv' } });
  });
});

describe('session methods', () => {
  it('reads how a session was authenticated, and tolerates rubbish', () => {
    const token = `x.${btoa(JSON.stringify({ amr: [{ method: 'email/signup' }] }))}.y`;
    expect(sessionMethods(token)).toEqual(['email/signup']);
    expect(sessionMethods('not-a-token')).toEqual([]);
  });
});
