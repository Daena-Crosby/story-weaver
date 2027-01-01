// This browser's Web Push subscription. Permission is only ever requested from a direct action.
import { supabase } from './supabase';
import { AppError, friendlyError } from './errors';

const publicKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim();

export type PushSupport = 'supported' | 'not-configured' | 'needs-install' | 'unsupported';

export function pushSupport(): PushSupport {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  if (ios && !installed) return 'needs-install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  return publicKey ? 'supported' : 'not-configured';
}

/** Which accounts asked for notifications on this browser, so they can be restored after signing in again. */
const wanted = (userId: string) => `story-weavers.push.${userId}`;

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!('serviceWorker' in navigator)) return null;
  const registration = await navigator.serviceWorker.getRegistration('/');
  return registration?.pushManager?.getSubscription() ?? null;
}

const decodeKey = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function subscribe(userId: string) {
  await navigator.serviceWorker.register('/sw.js');
  const registration = await navigator.serviceWorker.ready;
  // A fresh subscription also covers a changed server key.
  await (await registration.pushManager.getSubscription())?.unsubscribe();
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(publicKey!) });
  const { endpoint, keys } = subscription.toJSON();
  const { error } = await supabase.rpc('save_push_subscription', { p_endpoint: endpoint!, p_p256dh: keys!.p256dh!, p_auth_key: keys!.auth! });
  if (error) {
    await subscription.unsubscribe();
    throw error.code === '23514' ? new AppError('This browser’s notification service is not supported.') : friendlyError(error);
  }
  localStorage.setItem(wanted(userId), '1');
}

export async function enablePush(userId: string): Promise<'on' | 'denied'> {
  if (await Notification.requestPermission() !== 'granted') return 'denied';
  await subscribe(userId);
  return 'on';
}

export async function disablePush(userId: string) {
  localStorage.removeItem(wanted(userId));
  await removeSubscription();
}

/** On sign-out: whoever uses this browser next must not receive this writer's reminders. */
export async function removeSubscription() {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await supabase.from('push_subscriptions').delete().eq('endpoint', subscription.endpoint);
  await subscription.unsubscribe();
}

/** Ends the browser's subscription when the session is already gone; the server drops it on its next send. */
export const forgetSubscription = async () => { await (await currentSubscription())?.unsubscribe(); };

/** Restores notifications for an account that enabled them here, without prompting. */
export async function restorePush(userId: string) {
  if (pushSupport() !== 'supported' || Notification.permission !== 'granted' || !localStorage.getItem(wanted(userId))) return;
  if (!(await currentSubscription())) await subscribe(userId);
}

export async function isPushOn(): Promise<boolean> {
  const subscription = await currentSubscription();
  if (!subscription || Notification.permission !== 'granted') return false;
  const { data } = await supabase.from('push_subscriptions').select('id').eq('endpoint', subscription.endpoint).maybeSingle();
  return Boolean(data);
}

export async function previewNotification(title: string, body: string) {
  await navigator.serviceWorker.register('/sw.js');
  await (await navigator.serviceWorker.ready).showNotification(title, { body, icon: '/icon-192.png', tag: 'daily-word-goal' });
}
