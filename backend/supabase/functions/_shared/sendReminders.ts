// Called by the database scheduler, never by a browser: a shared secret replaces a signed-in user.
import type { FunctionDeps } from './http.ts';
import { sha256 } from './images.ts';
import { isPushEndpoint, reminderMessage } from './reminderMessage.ts';

export type PushSubscriptionKeys = { endpoint: string; keys: { p256dh: string; auth: string } };
/** Delivers one message and reports the push service's HTTP status (0 when unreachable). */
export type PushSender = (subscription: PushSubscriptionKeys, payload: string) => Promise<number>;

type Due = { user_id: string; remaining: number; subscription_id: string; endpoint: string; p256dh: string; auth_key: string };

const BATCH = 20;

const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function matches(given: string, expected: string) {
  const digest = (value: string) => sha256(new TextEncoder().encode(value));
  return (await digest(given)) === (await digest(expected));
}

export function createSendRemindersHandler(deps: FunctionDeps & { sendPush: PushSender }) {
  return async (request: Request): Promise<Response> => {
    const secret = deps.env('REMINDER_CRON_SECRET') ?? '';
    if (secret.length < 32 || !deps.env('VAPID_PUBLIC_KEY') || !deps.env('VAPID_PRIVATE_KEY')) {
      return respond(503, { error: { code: 'not_configured', message: 'Reminders have not been configured.' } });
    }
    if (request.method !== 'POST' || !(await matches(request.headers.get('x-cron-secret') ?? '', secret))) {
      return respond(401, { error: { code: 'unauthenticated', message: 'Not allowed.' } });
    }

    const service = deps.serviceClient();
    const { data, error } = await service.rpc('claim_due_reminders');
    if (error) {
      deps.log?.({ function: 'send-reminders', failure: 'claim_failed' });
      return respond(500, { error: { code: 'internal_error', message: 'Reminders could not be read.' } });
    }

    const totals = { sent: 0, removed: 0, failed: 0 };
    const deliver = async (due: Due) => {
      const status = isPushEndpoint(due.endpoint)
        ? await deps.sendPush({ endpoint: due.endpoint, keys: { p256dh: due.p256dh, auth: due.auth_key } }, JSON.stringify(reminderMessage(due.remaining))).catch(() => 0)
        : 410;
      // 404 and 410 mean the browser has dropped the subscription for good.
      if (status === 404 || status === 410) {
        await service.from('push_subscriptions').delete().eq('id', due.subscription_id);
        totals.removed += 1;
      } else if (status >= 200 && status < 300) totals.sent += 1;
      else totals.failed += 1;
    };

    const all = (data ?? []) as Due[];
    for (let i = 0; i < all.length; i += BATCH) await Promise.all(all.slice(i, i + BATCH).map(deliver));
    deps.log?.({ function: 'send-reminders', ...totals });
    return respond(200, totals);
  };
}
