import { useEffect, useRef } from 'react';

const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined;
export const captchaEnabled = Boolean(SITE_KEY);

type Turnstile = { render: (element: HTMLElement, options: Record<string, unknown>) => string; remove: (id: string) => void };
declare global { interface Window { turnstile?: Turnstile } }

let script: Promise<void> | null = null;
function loadScript() {
  script ??= new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    tag.onload = () => resolve();
    tag.onerror = () => { script = null; reject(new Error('captcha unavailable')); };
    document.head.appendChild(tag);
  });
  return script;
}

/** Bot protection, shown only when a Turnstile site key is configured (and enabled in Supabase). */
export function Captcha({ onToken, resetKey }: { onToken: (token: string | undefined) => void; resetKey: number }) {
  const host = useRef<HTMLDivElement>(null);
  const callback = useRef(onToken);
  callback.current = onToken;

  useEffect(() => {
    if (!SITE_KEY) return;
    let id: string | undefined;
    let cancelled = false;
    void loadScript().then(() => {
      if (cancelled || !host.current || !window.turnstile) return;
      id = window.turnstile.render(host.current, {
        sitekey: SITE_KEY,
        callback: (token: string) => callback.current(token),
        'expired-callback': () => callback.current(undefined),
      });
    });
    return () => {
      cancelled = true;
      if (id) window.turnstile?.remove(id);
      callback.current(undefined);
    };
  }, [resetKey]);

  return SITE_KEY ? <div ref={host} className="min-h-[65px]" /> : null;
}
