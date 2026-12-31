// E2E journeys. By default they run against the local development stack; set E2E_TARGET=supabase
// (with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY) to run them against a real Supabase stack.
import { defineConfig, devices } from '@playwright/test';

const real = process.env.E2E_TARGET === 'supabase';
const appPort = 5183;
const stackPort = 54329;
// Shared with the tests so they know where to read emailed links.
process.env.E2E_MAIL_URL ??= real ? 'http://127.0.0.1:54324' : `http://127.0.0.1:${stackPort}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://localhost:${appPort}`, trace: 'retain-on-failure', viewport: { width: 1440, height: 900 } },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: real ? `npx vite --port ${appPort} --strictPort` : 'npm run dev:local',
    url: `http://localhost:${appPort}`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: real ? {} : { PORT: String(appPort), LOCAL_STACK_PORT: String(stackPort), LOCAL_STACK_DATA: 'memory', LOCAL_STACK_PREVIEW: 'true', FRONTEND_ORIGIN: `http://localhost:${appPort}` },
  },
});
