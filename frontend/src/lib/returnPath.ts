const KEY = 'story-weavers.return-to';

/** Only paths inside this application, so a stored value can never send someone to another site. */
export function safeReturnPath(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/')) return null;
  const base = 'http://app.invalid';
  const url = new URL(value, base);
  return url.origin === base && !url.pathname.startsWith('/auth') ? `${url.pathname}${url.search}${url.hash}` : null;
}

/** The provider redirect leaves the app, so the destination is kept for this tab. */
export function rememberReturnPath(value: unknown) {
  const path = safeReturnPath(value);
  if (path) sessionStorage.setItem(KEY, path);
  else sessionStorage.removeItem(KEY);
}

export const readReturnPath = () => safeReturnPath(sessionStorage.getItem(KEY));
export const clearReturnPath = () => sessionStorage.removeItem(KEY);
