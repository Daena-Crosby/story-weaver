import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn(async (_name: string, _args: unknown) => ({ error: null as null | { code: string } }));
vi.mock('../../src/services/supabase', () => ({ supabase: { rpc, from: () => ({ delete: () => ({ eq: async () => ({ error: null }) }) }) } }));

const subscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  unsubscribe: vi.fn(async () => true),
  toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'p', auth: 'a' } }),
};
let current: typeof subscription | null;
const subscribe = vi.fn(async () => { current = subscription; return subscription; });
const requestPermission = vi.fn();

function browser(options: { userAgent?: string; permission?: string } = {}) {
  const registration = { pushManager: { subscribe, getSubscription: async () => current } };
  vi.stubGlobal('Notification', { permission: options.permission ?? 'default', requestPermission });
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('navigator', {
    userAgent: options.userAgent ?? 'Chrome', platform: 'Win32', maxTouchPoints: 0,
    serviceWorker: { register: vi.fn(async () => registration), ready: Promise.resolve(registration), getRegistration: async () => registration },
  });
}

const load = async (key: string | undefined = 'BPubKey_-12') => {
  vi.resetModules();
  vi.stubEnv('VITE_VAPID_PUBLIC_KEY', key ?? '');
  return import('../../src/services/push');
};

beforeEach(() => { current = null; localStorage.clear(); vi.clearAllMocks(); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('browser notifications', () => {
  it('says why they are unavailable', async () => {
    browser();
    expect((await load()).pushSupport()).toBe('supported');
    expect((await load('')).pushSupport()).toBe('not-configured');
    browser({ userAgent: 'Mozilla/5.0 (iPhone)' });
    expect((await load()).pushSupport()).toBe('needs-install');
  });

  it('subscribes only after the permission the reader grants', async () => {
    browser();
    const push = await load();
    requestPermission.mockResolvedValueOnce('denied');
    expect(await push.enablePush('u1')).toBe('denied');
    expect(subscribe).not.toHaveBeenCalled();

    requestPermission.mockResolvedValueOnce('granted');
    expect(await push.enablePush('u1')).toBe('on');
    expect(rpc).toHaveBeenCalledWith('save_push_subscription', { p_endpoint: subscription.endpoint, p_p256dh: 'p', p_auth_key: 'a' });
  });

  it('drops the browser subscription if the server will not accept it', async () => {
    browser();
    const push = await load();
    requestPermission.mockResolvedValueOnce('granted');
    rpc.mockResolvedValueOnce({ error: { code: '23514' } });
    await expect(push.enablePush('u1')).rejects.toThrow('not supported');
    expect(subscription.unsubscribe).toHaveBeenCalled();
  });

  it('restores notifications without prompting, only for an account that chose them here', async () => {
    browser({ permission: 'granted' });
    const push = await load();
    await push.restorePush('u1');
    expect(subscribe).not.toHaveBeenCalled();

    localStorage.setItem('story-weavers.push.u1', '1');
    await push.restorePush('u1');
    expect(subscribe).toHaveBeenCalledTimes(1);
    expect(requestPermission).not.toHaveBeenCalled();

    await push.disablePush('u1');
    current = null;
    await push.restorePush('u1');
    expect(subscribe).toHaveBeenCalledTimes(1);
  });
});
