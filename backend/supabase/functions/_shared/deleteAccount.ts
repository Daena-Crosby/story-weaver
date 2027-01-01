import { z } from 'zod';
import { ALL_BUCKETS } from './assetFinalize.ts';
import { createHandler, enforceRateLimit, HttpError, readJson, type FunctionDeps } from './http.ts';

const schema = z.object({ password: z.string().min(1).max(200).optional(), confirm: z.literal('DELETE') });

const RECENT_SIGN_IN_SECONDS = 10 * 60;

export function createDeleteAccountHandler(deps: FunctionDeps) {
  return createHandler('delete-account', deps, async (request, caller) => {
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, 'invalid_request', 'Type DELETE to confirm.');
    if (caller.hasMfa && caller.aal !== 'aal2') throw new HttpError(403, 'mfa_required', 'Complete two-step verification first.');
    await enforceRateLimit(deps, `delete-account:${caller.userId}`, 5, 900);

    if (caller.providers.includes('email')) {
      const { password } = parsed.data;
      const { error } = password ? await deps.anonClient().auth.signInWithPassword({ email: caller.email, password }) : { error: true };
      if (error) throw new HttpError(403, 'wrong_password', 'That password is not correct.');
    } else if (!caller.signedInAt || Date.now() / 1000 - caller.signedInAt > RECENT_SIGN_IN_SECONDS) {
      // Accounts without a password prove identity by having just signed in with their provider.
      throw new HttpError(403, 'reauthentication_required', 'For your security, sign in again and then delete the account within ten minutes.');
    }

    // Files first: if this fails the account still exists and the author can retry.
    const service = deps.serviceClient();
    for (const bucket of ALL_BUCKETS) {
      const storage = service.storage.from(bucket);
      const { data: folders, error } = await storage.list(caller.userId, { limit: 1000 });
      if (error) throw new Error('storage listing failed');
      for (const folder of folders ?? []) {
        for (;;) {
          const prefix = `${caller.userId}/${folder.name}`;
          const { data: files, error: listError } = await storage.list(prefix, { limit: 100 });
          if (listError) throw new Error('storage listing failed');
          if (!files?.length) break;
          const { error: removeError } = await storage.remove(files.map((file) => `${prefix}/${file.name}`));
          if (removeError) throw new Error('storage removal failed');
        }
      }
    }

    const { error } = await service.auth.admin.deleteUser(caller.userId);
    if (error) throw new Error('user deletion failed');
    deps.log?.({ function: 'delete-account', event: 'account_deleted', userId: caller.userId });
    return { deleted: true };
  });
}
