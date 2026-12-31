import { useState, type ReactNode } from 'react';
import { Wordmark } from '../../components/layout/Wordmark';
import { isLocalStack } from '../../services/supabase';
import { Captcha, captchaEnabled } from './Captcha';

export function AuthLayout({ eyebrow, title, children, footer }: { eyebrow: string; title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="marble grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden flex-col justify-between border-r border-line-strong bg-surface/55 p-12 lg:flex">
        <Wordmark />
        <blockquote className="max-w-md">
          <p className="font-display text-4xl font-medium italic leading-tight">“A place for every story to become a world.”</p>
          <p className="meta mt-6">Private by default · Your words remain yours</p>
        </blockquote>
        <p className="meta">The writer’s private society</p>
      </aside>
      <main className="flex items-center justify-center p-5 sm:p-10">
        <div className="page-enter w-full max-w-sm">
          <div className="mb-8 lg:hidden"><Wordmark /></div>
          <p className="eyebrow mb-1">{eyebrow}</p>
          <h1 className="page-title mb-6">{title}</h1>
          {children}
          {footer ? <div className="mt-6 space-y-1 border-t border-line pt-4 text-sm text-muted">{footer}</div> : null}
          {isLocalStack ? (
            <p className="mt-6 border border-line-strong p-3 text-xs text-muted">
              Local development stack: emails are not sent. Open <a className="underline" href={`${import.meta.env.VITE_SUPABASE_URL}/__dev/mail`} target="_blank" rel="noreferrer">local mail</a> to follow confirmation and reset links.
            </p>
          ) : null}
        </div>
      </main>
    </div>
  );
}

export const FormError = ({ message }: { message?: string }) => message ? <p className="border border-oxblood p-3 text-sm text-danger" role="alert">{message}</p> : null;
export const Notice = ({ children }: { children: ReactNode }) => <div className="border border-line-strong p-4 text-sm" role="status">{children}</div>;

export const callbackUrl = () => `${window.location.origin}/auth/callback`;
export const resetPasswordUrl = () => `${window.location.origin}/auth/reset-password`;

export function useCaptcha() {
  const [token, setToken] = useState<string>();
  const [resetKey, setResetKey] = useState(0);
  return { token, ready: !captchaEnabled || Boolean(token), reset: () => setResetKey((n) => n + 1), widget: <Captcha onToken={setToken} resetKey={resetKey} /> };
}
