# Deployment

## Current state (2026-12-30)

| Item | State |
| --- | --- |
| Supabase project `story-weaver` (`qxupfavsbdorozglxhgb`, Postgres 17) | 3 migrations applied, 3 functions deployed, AI secrets set |
| `FRONTEND_ORIGIN` secret | `http://localhost:5173` only |
| Auth URL settings, custom SMTP | **Not configured** |
| Vercel | **Not deployed** |
| GitHub Actions | Workflow written; runs once it is pushed |

## Supabase

### Finish setting up the current project (dashboard)

1. **Authentication → URL Configuration.** Set the Site URL, and add redirect URLs:
   - `http://localhost:5173/**`
   - `https://your-domain/**`
   - your Vercel preview pattern, if previews should sign in

   Without this, confirmation and reset links go to the wrong place.
2. **Authentication → Emails → SMTP.** Configure your own sender. The built-in one is heavily rate-limited and only delivers to members of your Supabase organization.
3. **Authentication → Providers → Email.** Minimum length 10, require letters and digits, keep email confirmation on.
4. Optional: enable CAPTCHA (Turnstile) and set `VITE_TURNSTILE_SITE_KEY`.

Do not run `supabase config push` without reading `config.toml` first: it holds localhost settings.

### A new environment (staging or production)

Use a separate Supabase project for each.

```powershell
cd backend
supabase link --project-ref <ref>
supabase db push --dry-run      # read what will run
supabase db push
supabase secrets set --env-file .env
supabase functions deploy ai-generate asset-finalize delete-account --use-api
```

Set `FRONTEND_ORIGIN` to every origin that may call the functions, comma-separated.

## Vercel

1. Import the GitHub repository. Set **Root Directory** to `frontend`.
2. Keep **Include source files outside of the Root Directory** enabled: the build imports schemas from `backend/supabase/functions/_shared`.
3. Add environment variables for **Production** and, separately, **Preview** (pointing at a staging Supabase project):
   - `VITE_SUPABASE_URL` (the project URL, without `/rest/v1/`)
   - `VITE_SUPABASE_PUBLISHABLE_KEY`
   - optional `VITE_SENTRY_DSN`, `VITE_TURNSTILE_SITE_KEY`
4. Production branch: `main`. Pull requests get preview deployments.

`frontend/vercel.json` provides SPA rewrites, security headers and caching. If you use a custom Supabase domain, add it to `connect-src` and `img-src` there.

## CI/CD

`.github/workflows/ci.yml` runs on pull requests and on `main`:

| Job | Checks |
| --- | --- |
| `quality` | `npm ci`, audit, lint, typecheck, generated types, destructive-migration guard, tests, build, no secrets in the bundle |
| `edge-functions` | `deno check` |
| `e2e-local` | Playwright against the local stack |
| `supabase` | Fresh `supabase start` (applies every migration), `db lint`, isolation tests and Playwright against real Supabase |

It needs no repository secrets. Protect `main` by requiring these jobs.

**CI never touches a hosted database.** Apply production migrations by hand after review.

## Rollback

| Layer | How |
| --- | --- |
| Frontend | Vercel → Deployments → promote the previous one |
| Functions | Check out the previous commit and run `supabase functions deploy` again |
| Database | Migrations only go forward. Write a corrective migration. For lost data, restore a backup (see `RUNBOOK.md`) |

Keep migrations backward-compatible with the frontend that is still live: add first, remove in a later release.

## Railway and Redis

Not needed. See "Background jobs" in `ARCHITECTURE.md`.
