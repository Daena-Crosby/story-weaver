import { fileURLToPath } from 'node:url';

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

/** Code shared with Edge Functions lives in the backend; its bare imports resolve from here. */
export const aliases = {
  alias: { '@shared': path('../backend/supabase/functions/_shared') },
  dedupe: ['zod', 'react', 'react-dom'],
};
