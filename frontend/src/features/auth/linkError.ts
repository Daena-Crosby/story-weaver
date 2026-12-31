const MESSAGES: Record<string, string> = {
  otp_expired: 'That link has expired or has already been used.',
  access_denied: 'Sign-in was cancelled. Nothing was changed.',
  provider_email_needs_verification: 'Your email address is not yet verified. Check your inbox for a confirmation link.',
  signup_disabled: 'New accounts are not being accepted at the moment.',
  user_banned: 'This account has been suspended.',
};

/** Reads an authentication failure from the address. The provider's own text is never shown. */
export function linkError(search: URLSearchParams, hash = window.location.hash): string | null {
  const fragment = new URLSearchParams(hash.slice(1));
  const read = (name: string) => search.get(name) ?? fragment.get(name);
  const code = read('error_code');
  const error = read('error');
  if (!code && !error) return null;
  return MESSAGES[code ?? ''] ?? MESSAGES[error ?? ''] ?? 'That sign-in could not be completed. Please try again.';
}
