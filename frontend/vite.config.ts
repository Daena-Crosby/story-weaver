import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { aliases } from './vite.aliases.ts';
import { thirdPartyNotices } from './scripts/third-party-notices.ts';

// Public VITE_ values may live in frontend/.env.local or in a .env.local at the repository root.
const local = fileURLToPath(new URL('.', import.meta.url));
const envDir = ['.env', '.env.local'].some((file) => existsSync(`${local}${file}`)) ? local : fileURLToPath(new URL('..', import.meta.url));

// A deployment without these would build but show only a configuration error, so fail it instead.
if (process.env.VERCEL && !(process.env.VITE_SUPABASE_URL && (process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY))) {
  throw new Error('Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY for this Vercel environment.');
}

export default defineConfig({
  plugins: [react(), tailwindcss(), thirdPartyNotices(local)],
  envDir,
  resolve: aliases,
  // Pre-bundled so the dev server does not reload the page when a lazy route first needs them.
  optimizeDeps: {
    include: ['konva', 'react-konva', 'mammoth', 'jspdf', 'docx', '@tiptap/react', '@tiptap/starter-kit', '@tiptap/extension-placeholder', '@tiptap/pm/state', '@tiptap/pm/view'],
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/, priority: 3 },
            { name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/, priority: 2 },
            { name: 'forms', test: /node_modules[\\/](zod|react-hook-form|@hookform)[\\/]/, priority: 1 },
          ],
        },
      },
    },
  },
});

