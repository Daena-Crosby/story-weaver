# Story Weavers

A private writing, planning and worldbuilding studio for fiction: a manuscript editor, character dossiers, a plot studio, a world archive and an editable map room.

It is for authors who want one quiet place to draft a book and keep its canon straight. Work is private to the account that made it, AI help is optional, and everything can be exported.

## Features

- **Accounts:** email and password with confirmation and reset, Google and Microsoft sign-in, two-step verification, session sign-out, account deletion.
- **Writing:** chapters, rich text, autosave with conflict handling and offline drafts, version history, focus mode, adjustable manuscript text size.
- **Planning:** characters, relationships, arcs, scenes, timeline, outline, world entries, links between records, search.
- **Maps:** layered, editable vector maps with PNG and SVG export.
- **Import and export:** import DOCX, Markdown and text; export manuscripts and a story bible to PDF, Word and Markdown, and all data to JSON.
- **Daily word goal:** progress per local day, optional browser notifications and in-app reminders.
- **AI (optional):** ideas for names, characters, plot, worldbuilding and maps, sent only with consent and never applied automatically.

## Technology

React 18, strict TypeScript, Vite, Tailwind CSS 4, Radix UI, React Router, TanStack Query, React Hook Form, Zod, TipTap, Konva. Supabase provides authentication, PostgreSQL with Row Level Security, private file storage and Edge Functions (Deno). Hugging Face is called only from the server. Tests use Vitest, PGlite and Playwright.

## Architecture

```
frontend/            React application, tests, development stack and helper scripts
backend/supabase/    SQL migrations, Edge Functions, email templates, one-time snippets
docs/ARCHITECTURE.md How the pieces fit together
```

The browser is untrusted: the database enforces who may read and write each row. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

| Edge Function | Purpose |
| --- | --- |
| `ai-generate` | Authorised, validated, rate-limited AI requests |
| `asset-finalize` | Inspects an uploaded image before it is recorded |
| `delete-account` | Removes files, then the account |
| `send-reminders` | Sends due word-goal notifications for the scheduler |

## Prerequisites

- Node.js 22.13 or later, with npm.
- For a hosted setup: a [Supabase](https://supabase.com) project. The CLI runs through `npx supabase`.
- Optional: Docker (for a full local Supabase), a Hugging Face account, Google and Microsoft developer accounts, Vercel.

## Run it locally

Commands are for PowerShell.

**Without any accounts.** A development stack imitates Supabase, including provider sign-in and email.

```powershell
cd frontend
npm install
npm run dev:local
```

Open <http://localhost:5173>. Emails are not sent; follow links at <http://127.0.0.1:54321/__dev/mail>. Data is kept in `frontend\.local-stack`; delete it to start again. AI replies are labelled fixtures. `npm run dev:local:live-ai` uses your Hugging Face settings from `backend\.env`.

**Against your Supabase project:**

```powershell
cd frontend
Copy-Item .env.example .env.local    # then fill in the two Supabase values
npm install
npm run dev
```

A `.env.local` at the repository root also works.

## Environment variables

Templates: [`frontend/.env.example`](frontend/.env.example) and [`backend/.env.example`](backend/.env.example). Real `.env` files are git-ignored.

**Frontend.** Every `VITE_` value is public.

| Variable | Needed | Purpose |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | yes | Project URL, such as `https://abc.supabase.co` (without `/rest/v1/`) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` or `VITE_SUPABASE_ANON_KEY` | yes | Publishable key |
| `VITE_VAPID_PUBLIC_KEY` | for notifications | Public half of the push key pair |
| `VITE_SENTRY_DSN` | no | Error monitoring |
| `VITE_TURNSTILE_SITE_KEY` | no | CAPTCHA; also enable it in Supabase Auth |

**Function secrets** (set in Supabase, never in the frontend): `FRONTEND_ORIGIN` (comma-separated allowed origins), the `HF_*` and `AI_*` settings below, `UPLOAD_MAX_SIZE_MB`, `UPLOAD_MAX_PER_HOUR`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` and `REMINDER_CRON_SECRET`.

## Supabase configuration

```powershell
cd backend
npx supabase login
npx supabase link --project-ref <ref>
npx supabase db push --dry-run    # read what will run
npx supabase db push
npx supabase secrets set --env-file .env
npx supabase functions deploy ai-generate asset-finalize delete-account send-reminders --use-api
```

Then, in the dashboard:

1. **Authentication → URL Configuration:** set the Site URL, and allow `http://localhost:5173/**` and `https://your-domain/**`. Without this, email and sign-in links go to the wrong place.
2. **Authentication → Providers → Email:** require confirmation, minimum length 10 with letters and digits, and turn on *secure password change* and *require current password*.
3. **Authentication → Emails → SMTP:** use your own sender. The built-in one delivers only to your Supabase team and is heavily rate-limited. A branded sender needs a domain.
4. **Authentication → Emails → Templates:** paste [`confirmation.html`](backend/supabase/templates/confirmation.html) into *Confirm sign up* (subject "Confirm your email for Story Weavers") and [`recovery.html`](backend/supabase/templates/recovery.html) into *Reset password* (subject "Reset your Story Weavers password"). Free projects created on or after 3 June 2026 need custom SMTP before templates can be edited.

`config.toml` configures local Supabase stacks only; do not `supabase config push` it without reading it, because it holds localhost settings.

### Email with Resend

Resend only delivers the messages; their design and subjects are the Supabase templates from step 4.

1. In [Resend](https://resend.com), add your domain under **Domains** and create the DNS records it shows.
2. Under **API Keys**, create a key with *Sending access*.
3. In Supabase, **Authentication → Emails → SMTP Settings**, enable custom SMTP and fill in:

| Supabase field | Value |
| --- | --- |
| Sender email address | `hello@your-domain` |
| Sender name | `Story Weavers` |
| Host | `smtp.resend.com` |
| Port number | `465` |
| Username | `resend` |
| Password | your Resend API key (enter it only here; never commit it) |

4. Under **Authentication → Rate Limits**, raise the email limit if you expect many sign-ups.

**Without a domain** you can test with `onboarding@resend.dev` as the sender, but Resend then delivers only to your own Resend account address. A verified domain is required before other people can receive sign-up or reset emails.

## Sign-in with Google and Microsoft

A button appears only once its provider is enabled in Supabase. Credentials are entered in the Supabase dashboard; the app needs no new variables. The callback for both is `https://<project-ref>.supabase.co/auth/v1/callback`.

**Google**

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and configure the OAuth consent screen (app name, support email, scopes `openid`, `email`, `profile`). Publish it so people outside your test list can sign in.
2. Create **Credentials → OAuth client ID → Web application** with the callback above as an authorised redirect URI.
3. In Supabase, **Authentication → Providers → Google**, enable it and enter the client ID and secret.

**Microsoft (including Outlook.com accounts)**

1. In [Microsoft Entra](https://entra.microsoft.com/), **App registrations → New registration**. Choose *Accounts in any organizational directory and personal Microsoft accounts*, and add the callback as a **Web** redirect URI. A free Azure account provides the directory.
2. **Certificates & secrets → New client secret.** Note its expiry date: sign-in stops when it lapses.
3. Recommended: add the optional `xms_edov` claim so Supabase can tell whether an address is verified ([Supabase guide](https://supabase.com/docs/guides/auth/social-login/auth-azure)).
4. In Supabase, **Providers → Azure**, enter the application (client) ID and secret value. Leave the tenant URL empty.

**Accounts and linking.** Supabase links identities that share a verified email address into one account. An account without a password can add one through an emailed link, and is deleted after signing in again with its provider.

## Word-goal reminders

```powershell
cd frontend
npx web-push generate-vapid-keys
```

Put the public key in `VITE_VAPID_PUBLIC_KEY` and `VAPID_PUBLIC_KEY`, the private key in `VAPID_PRIVATE_KEY`, set `VAPID_SUBJECT` to `mailto:` your address and `REMINDER_CRON_SECRET` to 32 or more random characters. After deploying, run [`schedule_reminders.sql`](backend/supabase/snippets/schedule_reminders.sql) once in the SQL editor.

Reminders are off until a writer turns them on, at most one a day, within 15 minutes of the chosen time, and only while the goal is unmet. Desktop browsers usually must be running; iPhone and iPad need the site added to the Home Screen (iOS 16.4 or later). Where notifications are unavailable, the app shows the reminder when opened. Free Supabase projects pause when idle, and the schedule with them.

## Hugging Face

Set as function secrets. Leave `HF_TOKEN` empty to keep AI off.

| Variable | Default | Purpose |
| --- | --- | --- |
| `HF_TOKEN` | none | Token allowed to call Inference Providers |
| `HF_TEXT_MODEL`, `HF_IMAGE_MODEL`, `HF_EMBEDDING_MODEL` | none | Model IDs (embeddings are not used yet) |
| `HF_CHAT_BASE_URL` | `https://router.huggingface.co/v1` | Router or dedicated endpoint |
| `HF_IMAGE_PROVIDER`, `HF_IMAGE_ENDPOINT`, `HF_EMBEDDING_ENDPOINT` | automatic | Overrides |
| `AI_ENABLED` | on if a token is set | `false` switches AI off |
| `AI_REQUEST_TIMEOUT_MS`, `AI_MAX_RETRIES` | 60000, 1 | Retries only for rate limits and server errors |
| `AI_DEFAULT_TEMPERATURE`, `AI_MAX_OUTPUT_TOKENS`, `AI_JSON_MODE` | 0.8, 1500, false | Generation |
| `AI_MAX_REQUESTS_PER_USER`, `AI_RATE_WINDOW_SECONDS` | 20, 3600 | Quota |

Text uses an OpenAI-compatible chat endpoint and must reply with one JSON object, validated against [`aiSchemas.ts`](backend/supabase/functions/_shared/aiSchemas.ts). Images use `@huggingface/inference`. Prompts and replies are not stored.

Configured models, checked 2026-12-30: `Qwen/Qwen3.5-27B` (Apache-2.0), `black-forest-labs/FLUX.1-schnell` (Apache-2.0, gated page), `BAAI/bge-m3` (MIT). Live calls returned HTTP 402 (no credit), so output quality is untested: add credit at <https://huggingface.co/settings/billing>. Check each licence and provider's data terms before commercial use.

## Database migrations

SQL lives in `backend/supabase/migrations`. Never edit an applied migration; add a new one, then regenerate types with `npm run db:types`. `npm run db:guard` fails on unreviewed destructive statements. CI never touches a hosted database.

## Testing

In `frontend\`:

```powershell
npm run check       # lint, types, database checks, unit and integration tests, build
npx playwright install chromium    # once
npm run test:e2e    # browser journeys, accessibility and four screen widths
```

Tests run against the development stack; no accounts are needed. GitHub Actions repeats them, type-checks the Edge Functions and runs isolation tests against a real local Supabase.

**Check by hand** before a release; automated tests cannot cover these:

- [ ] Sign in with a real Google account and a real Microsoft account; cancel once; link one to an existing email account.
- [ ] Confirmation and reset emails in Gmail and Outlook, including the buttons, opened on a different device.
- [ ] A real push notification on your computer, and on a phone with the site added to the Home Screen.
- [ ] Writing on a real phone: keyboard, toolbar scrolling, menus.
- [ ] A PDF and a Word export opened in Word or another word processor.
- [ ] A screen-reader pass through sign-in and the editor; Safari and Firefox.

## Build and deploy

`npm run build` writes `frontend\dist`, including `THIRD_PARTY_NOTICES.txt`.

**Vercel:** import the repository with **Root Directory** `frontend`, keep *Include source files outside of the Root Directory* on (the build shares code with `backend/`), and add the frontend variables separately for Preview and Production. Use a separate Supabase project for previews. [`vercel.json`](frontend/vercel.json) sets rewrites, security headers and caching; add a custom Supabase domain to its Content Security Policy. Then add your domain to `FRONTEND_ORIGIN` and to Supabase's redirect URLs.

**Rollback**

| Layer | How |
| --- | --- |
| Frontend | Vercel → Deployments → promote the previous one |
| Functions | Check out the previous commit and deploy again |
| Database | Write a corrective migration; for lost data, restore a backup |

**Backups.** Supabase's Free plan has no automatic backups, and database backups never include stored files. Back up with `npx supabase db dump --linked` (and `--data-only`), treat dumps as private manuscripts, and restore into a new project first.

**Monitoring.** Function, database and auth logs are in the Supabase dashboard; set `VITE_SENTRY_DSN` for browser errors, and point an uptime monitor at the site. Alerts are not configured.

## Security

- Row Level Security on every user-owned table; composite foreign keys keep links inside one project. Accounts with two-step verification must complete it before the database releases anything.
- Server secrets stay in Edge Functions. Functions check the caller, origin and input, and rate-limit sensitive operations.
- Uploaded images are inspected before being recorded and cannot be swapped afterwards; files are private and reached by short-lived signed links. Each account is limited to 500 files or 250 MB.
- Emailed links are handled on a separate, in-memory session: opening one never signs a browser in, and confirming an address requires the password afterwards.
- Search, project duplication, notification set-up, AI and uploads are rate-limited, and record sizes are capped.
- Rich text is parsed through the editor's schema; exports keep only web and mail links. AI output is validated and previewed.
- Push messages go only to browser vendors' push services and contain a word count, never manuscript text.
- A strict Content Security Policy applies. The session is kept in browser storage (not an HTTP-only cookie), and unsaved drafts stay on the device until saved.
- There is no malware scanning, and no external security review has been done.

Please report security problems privately to the repository owner rather than in a public issue.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Every request is 404 | `VITE_SUPABASE_URL` has a path such as `/rest/v1/` |
| Email or sign-in link opens the wrong place | Redirect URLs not allowed in Supabase |
| No confirmation email | Built-in mail limits; set up SMTP |
| Uploads or AI say the origin is not allowed | Add the site to `FRONTEND_ORIGIN` |
| "Provider account has no credit" | Hugging Face billing |
| Password refused right after confirming an email | Someone else may have registered the address first; reset the password |
| Lost text in a chapter | Editor → Notes → Version history |

## Licensing and attribution

Copyright © 2026 Daena Crosby. All rights reserved. No licence is granted to copy, modify or distribute this code.

Third-party software keeps its own licences, listed in `THIRD_PARTY_NOTICES.txt` in every build. Fonts: Cormorant Garamond, Inter and Literata (SIL Open Font License). Icons: Lucide (ISC). The marble texture and app icon were made for this project. Google and Microsoft names and logos are their owners' trademarks.
