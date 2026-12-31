import { createAssetFinalizeHandler } from '../_shared/assetFinalize.ts';
import { deps } from '../_shared/runtime.ts';

declare const Deno: { serve(handler: (request: Request) => Promise<Response>): void };

Deno.serve(createAssetFinalizeHandler(deps));
