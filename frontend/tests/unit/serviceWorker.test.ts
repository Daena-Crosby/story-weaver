// The real public/sw.js, run against a stand-in for the service worker global.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ORIGIN = 'https://app.example';
type Client = { url: string; focus: () => void };

let handlers: Record<string, (event: unknown) => void>;
let shown: { title: string; options: { body: string; tag: string; data: { url: string } } }[];
let open: Client[];
const openWindow = vi.fn();

beforeEach(() => {
  handlers = {};
  shown = [];
  open = [];
  openWindow.mockReset();
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, handler: (event: unknown) => void) => { handlers[type] = handler; },
    registration: { showNotification: async (title: string, options: never) => { shown.push({ title, options }); } },
    clients: { matchAll: async () => open, openWindow },
  };
  new Function('self', readFileSync('public/sw.js', 'utf8'))(self);
});

async function dispatch(type: string, event: Record<string, unknown>) {
  const waiting: Promise<unknown>[] = [];
  handlers[type]!({ ...event, waitUntil: (promise: Promise<unknown>) => waiting.push(promise) });
  await Promise.all(waiting);
}
const click = (url: string) => dispatch('notificationclick', { notification: { close: vi.fn(), data: { url } } });

describe('service worker', () => {
  it('shows the reminder that was pushed, replacing any earlier one', async () => {
    await dispatch('push', { data: { json: () => ({ title: 'Your story is waiting', body: '40 words to go', url: '/library' }) } });
    expect(shown[0]).toMatchObject({ title: 'Your story is waiting', options: { body: '40 words to go', tag: 'daily-word-goal', data: { url: '/library' } } });
  });

  it('still shows something if the message cannot be read', async () => {
    await dispatch('push', { data: null });
    expect(shown[0]).toMatchObject({ title: 'Story Weavers', options: { body: 'Your story is waiting.' } });
  });

  it('focuses an open library tab, or opens one', async () => {
    const focus = vi.fn();
    open = [{ url: `${ORIGIN}/library`, focus }];
    await click('/library');
    expect(focus).toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();

    open = [];
    await click('/library');
    expect(openWindow).toHaveBeenCalledWith(`${ORIGIN}/library`);
  });

  it('never opens another site', async () => {
    await click('https://evil.example/');
    await click('//evil.example/');
    expect(openWindow).not.toHaveBeenCalled();
  });
});
