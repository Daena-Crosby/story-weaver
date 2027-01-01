type SupabaseLikeError = { code?: string; message?: string; status?: number; name?: string };

export class AppError extends Error {
  readonly code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'That email and password do not match an account.',
  email_not_confirmed: 'Please confirm your email first. Check your inbox for the link.',
  weak_password: 'Choose a password of at least 10 characters with letters and numbers.',
  over_email_send_rate_limit: 'Too many emails have been requested. Please wait a few minutes.',
  over_request_rate_limit: 'Too many attempts. Please wait a few minutes and try again.',
  same_password: 'Choose a password you are not already using.',
  user_already_exists: 'An account with that email already exists.',
  captcha_failed: 'The verification challenge failed. Please try again.',
  otp_expired: 'That link has expired or has already been used.',
  mfa_verification_failed: 'That code was not accepted. Check your authenticator and try again.',
  '23505': 'Something with that name or number already exists.',
  '23503': 'This is linked to something that no longer exists, or is still in use.',
  '23514': 'One of the values is outside the allowed range or too long.',
  '42501': 'You do not have permission to do that.',
  PT429: 'Too many requests. Please wait a moment and try again.',
  PGRST116: 'That record could not be found.',
  P0002: 'That record could not be found.',
  PGRST301: 'Your session has expired. Please sign in again.',
};

/** Turns provider errors into plain language without leaking internals. */
export function friendlyError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  const value = (error ?? {}) as SupabaseLikeError;
  if (value.name === 'AuthRetryableFetchError' || value.message === 'Failed to fetch' || value.message?.includes('fetch failed')) {
    return new AppError('We could not reach the server. Check your connection and try again.', 'network');
  }
  return new AppError(MESSAGES[value.code ?? ''] ?? 'Something went wrong. Please try again.', value.code);
}

export function unwrap<T>(result: { data: T; error: unknown }): NonNullable<T> {
  if (result.error) throw friendlyError(result.error);
  return result.data as NonNullable<T>;
}
