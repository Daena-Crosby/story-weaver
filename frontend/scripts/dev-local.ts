// Starts the development-only local stack and the Vite dev server pointed at it.
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { build, createServer, preview as startPreview } from 'vite';
import { startLocalStack } from './local-stack';

const memory = process.env.LOCAL_STACK_DATA === 'memory';
const dataDir = memory ? undefined : fileURLToPath(new URL('../.local-stack/db', import.meta.url));
if (dataDir) mkdirSync(dataDir, { recursive: true });

// Opt-in: use the real Hugging Face settings from backend/.env instead of the labelled fixture.
const env: Record<string, string | undefined> = { ...process.env };
if (process.argv.includes('--live-ai')) {
  const file = parseEnv(readFileSync(new URL('../../backend/.env', import.meta.url), 'utf8'));
  for (const [name, value] of Object.entries(file)) if (/^(HF_|AI_)/.test(name)) env[name] ??= value;
}

const stack = await startLocalStack({ port: Number(process.env.LOCAL_STACK_PORT ?? 54321), dataDir, env, quiet: false });

// Set both key names so values from an env file can never point the local app at a hosted project.
process.env.VITE_SUPABASE_URL = stack.url;
process.env.VITE_SUPABASE_ANON_KEY = stack.anonKey;
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = stack.anonKey;
process.env.VITE_LOCAL_STACK = 'true';
process.env.VITE_SENTRY_DSN = '';
process.env.VITE_TURNSTILE_SITE_KEY = '';
process.env.VITE_VAPID_PUBLIC_KEY = stack.vapidPublicKey;

// Stands in for the scheduled job, so reminders can be tried locally.
const scheduler = memory ? undefined : setInterval(() => {
  void fetch(`${stack.url}/functions/v1/send-reminders`, { method: 'POST', headers: { 'x-cron-secret': stack.cronSecret } }).catch(() => undefined);
}, 60_000);

const preview = process.env.LOCAL_STACK_PREVIEW === 'true';
const server = { port: Number(process.env.PORT ?? 5173), strictPort: true };
let close: () => Promise<void>;
let appUrl: string | undefined;

if (preview) {
  // Serves a production build under the deployed security headers, so browser tests exercise what ships.
  const outDir = 'dist-local';
  await build({ build: { outDir }, logLevel: 'warn' });
  const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
  const headers = Object.fromEntries(vercel.headers.find((h) => h.source === '/(.*)')!.headers.map((h) => [h.key, h.value]));
  // The only change: allow the local stack's address alongside the hosted Supabase one.
  headers['Content-Security-Policy'] = headers['Content-Security-Policy']!.replace(/(connect-src|img-src) /g, `$1 ${stack.url} `);
  delete headers['Strict-Transport-Security'];
  const served = await startPreview({ build: { outDir }, preview: { ...server, headers } });
  appUrl = served.resolvedUrls?.local[0];
  close = () => served.close();
} else {
  const vite = await createServer({ server });
  await vite.listen();
  appUrl = vite.resolvedUrls?.local[0];
  close = () => vite.close();
}

console.log(`\nStory Weavers (local development stack)\n  App:        ${appUrl}\n  Local mail: ${stack.url}/__dev/mail\n  Data:       ${memory ? 'in memory' : 'frontend/.local-stack (delete to start over)'}\n`);

const stop = async () => {
  clearInterval(scheduler);
  await close();
  await stack.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
