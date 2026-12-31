// Web Push delivery with VAPID keys from the environment. The library is passed in, because each
// runtime loads npm packages its own way.
import type { Env } from './provider.ts';
import type { PushSender, PushSubscriptionKeys } from './sendReminders.ts';

export type SendNotification = (subscription: PushSubscriptionKeys, payload: string, options: {
  vapidDetails: { subject: string; publicKey: string; privateKey: string };
  TTL: number;
  timeout: number;
}) => Promise<{ statusCode: number }>;

export function createPushSender(env: Env, send: SendNotification): PushSender {
  return async (subscription, payload) => {
    try {
      const result = await send(subscription, payload, {
        vapidDetails: {
          subject: env('VAPID_SUBJECT') || 'mailto:reminders@example.invalid',
          publicKey: env('VAPID_PUBLIC_KEY')!,
          privateKey: env('VAPID_PRIVATE_KEY')!,
        },
        TTL: 3600,
        timeout: 10_000,
      });
      return result.statusCode;
    } catch (error) {
      return (error as { statusCode?: number }).statusCode ?? 0;
    }
  };
}
