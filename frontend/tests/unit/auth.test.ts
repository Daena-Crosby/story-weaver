import { describe, expect, it } from 'vitest';
import { linkError } from '../../src/features/auth/linkError';
import { safeReturnPath } from '../../src/lib/returnPath';
import { signInMethods } from '../../src/services/authProviders';

describe('return path after a provider redirect', () => {
  it('keeps paths inside the app', () => {
    expect(safeReturnPath('/projects/abc/write?x=1')).toBe('/projects/abc/write?x=1');
    expect(safeReturnPath('/account?delete=1')).toBe('/account?delete=1');
  });

  it('refuses other sites and the auth pages themselves', () => {
    for (const value of ['https://evil.example', '//evil.example/x', '/\\evil.example', 'javascript:alert(1)', '', null, '/auth/sign-in']) {
      expect(safeReturnPath(value)).toBeNull();
    }
  });
});

describe('provider failures', () => {
  it('explains a cancellation without repeating provider text', () => {
    expect(linkError(new URLSearchParams('error=access_denied&error_description=<b>x</b>'), '')).toBe('Sign-in was cancelled. Nothing was changed.');
    expect(linkError(new URLSearchParams(), '#error=server_error&error_description=internal+detail')).toBe('That sign-in could not be completed. Please try again.');
    expect(linkError(new URLSearchParams('code=abc'), '')).toBeNull();
  });
});

describe('sign-in methods', () => {
  it('distinguishes accounts with and without a password', () => {
    expect(signInMethods([{ provider: 'google' }])).toEqual({ hasPassword: false, oauth: ['google'] });
    expect(signInMethods([{ provider: 'email' }, { provider: 'azure' }])).toEqual({ hasPassword: true, oauth: ['azure'] });
  });
});
