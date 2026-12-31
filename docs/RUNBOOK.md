# Runbook

## Backups

- **Check your Supabase plan.** The Free plan has no automatic database backups. Pro keeps daily backups; point-in-time recovery is an add-on.
- Database backups **do not include files in Storage**. Copy the buckets separately if portraits and artwork matter.
- Without automatic backups, dump regularly (needs Docker):

  ```powershell
  cd backend
  supabase db dump --linked -f backup-schema.sql
  supabase db dump --linked --data-only -f backup-data.sql
  ```

  Treat dumps as sensitive: they contain manuscripts. Never commit them.
- Authors can export everything from Account settings at any time.

Restore into a **new** project first, check it, then switch over.

## Recovering an author's work

| Situation | Path |
| --- | --- |
| Text overwritten or deleted inside a chapter | Notes → Version history → Restore |
| Edit never reached the server | Reopen the chapter in the same browser; the app offers the local draft |
| Edited in two places | The conflict dialog keeps both; the other copy is in version history |
| Chapter or project deleted | Database backup only |

Automatic snapshots are taken before an overwrite when none exists from the last 10 minutes. The latest 50 per chapter are kept, plus all checkpoints.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Every request is 404 | `VITE_SUPABASE_URL` has a path such as `/rest/v1/`. The app strips it, but check the value |
| Confirmation link opens the wrong site | Auth redirect URLs not set |
| No confirmation email | Built-in SMTP limits; configure your own |
| Uploads or AI fail with "origin not allowed" | Add the site to `FRONTEND_ORIGIN` |
| "AI has not been configured" | Missing model or token secret |
| "Provider account has no credit" | Hugging Face billing |
| "Not saved — retrying" | Check network and function or database logs; text stays on the device |

## Monitoring

- Function logs: Dashboard → Edge Functions → Logs (structured JSON with a request ID).
- Database and auth logs: Dashboard → Logs.
- Frontend errors: set `VITE_SENTRY_DSN`.
- **Not yet set up:** alerting on repeated save, sign-in or AI failures, and uptime checks. Point an uptime monitor at the site and at `https://<ref>.supabase.co/auth/v1/health`.

## Maintenance

- After changing the schema, add a new migration (never edit an applied one), then `npm run db:types`.
- Rotate a leaked key in Supabase or Hugging Face, then update function secrets and Vercel.
