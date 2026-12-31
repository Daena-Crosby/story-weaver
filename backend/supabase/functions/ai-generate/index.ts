import { createAiGenerateHandler } from '../_shared/aiGenerate.ts';
import { deps } from '../_shared/runtime.ts';

declare const Deno: { serve(handler: (request: Request) => Promise<Response>): void };

Deno.serve(createAiGenerateHandler(deps));
