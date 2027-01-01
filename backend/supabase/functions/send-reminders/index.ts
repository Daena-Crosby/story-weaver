import { createSendRemindersHandler } from '../_shared/sendReminders.ts';
import { deps } from '../_shared/runtime.ts';
import { createPushSender, type SendNotification } from '../_shared/webPush.ts';
import { sendNotification } from 'web-push';

declare const Deno: { serve(handler: (request: Request) => Promise<Response>): void };

Deno.serve(createSendRemindersHandler({ ...deps, sendPush: createPushSender(deps.env, sendNotification as SendNotification) }));
