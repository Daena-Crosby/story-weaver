// Deno wiring shared by the three functions.
import { createClient } from '@supabase/supabase-js';
import { InferenceClient } from '@huggingface/inference';
import type { FunctionDeps } from './http.ts';

declare const Deno: { env: { get(name: string): string | undefined } };

const env = (name: string) => Deno.env.get(name);
const options = { auth: { persistSession: false, autoRefreshToken: false } };
// Supabase injects these; either the newer key names or the legacy ones may be present.
const publicKey = () => (env('SUPABASE_PUBLISHABLE_KEY') || env('SUPABASE_ANON_KEY'))!;
const secretKey = () => (env('SUPABASE_SECRET_KEY') || env('SUPABASE_SERVICE_ROLE_KEY'))!;

export const deps: FunctionDeps = {
  env,
  fetch,
  userClient: (token) => createClient(env('SUPABASE_URL')!, publicKey(), { ...options, global: { headers: { Authorization: `Bearer ${token}` } } }),
  serviceClient: () => createClient(env('SUPABASE_URL')!, secretKey(), options),
  anonClient: () => createClient(env('SUPABASE_URL')!, publicKey(), options),
  generateImage: async ({ model, prompt, token, endpoint, provider, signal }) => {
    const client = endpoint ? new InferenceClient(token).endpoint(endpoint) : new InferenceClient(token);
    const image = await client.textToImage(
      { model, inputs: prompt, parameters: { width: 1024, height: 768 }, ...(provider && !endpoint ? { provider: provider as never } : {}) },
      { signal, outputType: 'blob' },
    );
    return new Uint8Array(await (image as Blob).arrayBuffer());
  },
  // Server faults are written as errors so they can be filtered and alerted on; ordinary outcomes are not.
  log: (entry) => (entry.failure || Number(entry.status) >= 500 || Number(entry.failed) > 0 ? console.error : console.log)(JSON.stringify(entry)),
};
