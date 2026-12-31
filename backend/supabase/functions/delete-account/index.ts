import { createDeleteAccountHandler } from '../_shared/deleteAccount.ts';
import { deps } from '../_shared/runtime.ts';

declare const Deno: { serve(handler: (request: Request) => Promise<Response>): void };

Deno.serve(createDeleteAccountHandler(deps));
