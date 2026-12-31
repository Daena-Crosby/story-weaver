# Architecture

## System overview

```
Browser (React SPA on Vercel) <-- Web Push -- browser vendor's push service
  |  supabase-js with the public key and the user's JWT                 ^
  v                                                                     |
Supabase                                                                |
  |- Auth            email, Google, Microsoft, TOTP MFA                 |
  |- Postgres        system of record; Row Level Security; pg_cron      |
  |- Storage         private buckets, signed URLs                       |
  '- Edge Functions  ai-generate, asset-finalize, delete-account, send-reminders
                        |
                        v
                     Hugging Face (server-side token only)
```

No Redis and no worker are deployed. See "Background jobs" below.

## Repository

```
frontend/
  src/app/           providers, router, guards
  src/components/    shared UI and layout
  src/features/      one folder per product area
  src/services/      shared Supabase access (some features also call Supabase directly)
  src/lib/           pure logic (autosave, document conversion, export renderers, story bible)
  src/types/         generated database types
  public/            service worker, web app manifest, icons, marble texture
  scripts/           development stack and generators (types, marble, icons, notices)
  e2e/               Playwright journeys
backend/supabase/
  migrations/        versioned SQL
  functions/         Deno entry points plus runtime-neutral logic in _shared/
  templates/         confirmation and password reset emails
  snippets/          one-time SQL run by hand (reminder schedule)
docs/
```

## Frontend and backend boundary

The browser is untrusted. It may read and write only what RLS allows.

| Concern | Where it is enforced |
| --- | --- |
| Ownership of every row | Postgres RLS |
| Links staying inside one project | Composite foreign keys `(id, project_id)`, and triggers for polymorphic references |
| Word counts | Computed in Postgres from the stored document; client values are ignored |
| Concurrent edits | `save_chapter` and `save_map` compare a revision number under a row lock |
| Activity feed | Written by triggers; clients cannot insert events |
| Upload validation | `asset-finalize` checks file signature, size and dimensions before an asset row exists |
| AI access, rate limits, job records | `ai-generate`, after checking ownership with the caller's JWT |

One deliberate deviation from PRD 8.2: exports are generated in the browser from rows the user can already read, which avoids sending manuscripts through another service. Every export becomes one document model (titled sections of rich text) with a renderer each for PDF, Word and Markdown.

The browser reaches Supabase from `src/services/` and also directly from several feature components (auth, account, inspector, maps, search and the chapter savers).

## Authentication and authorization

- `supabase-js` uses the PKCE flow. It stores the session in browser storage and refreshes it. This is **not** an HTTP-only cookie session.
- Google and Microsoft buttons appear when the project has them enabled. The destination page is kept for the tab across the redirect, and only paths inside the app are accepted.
- Emailed links carry a one-time token that is verified only when the reader presses a button, so they work on any device. It is verified on a separate in-memory client, so a link never signs a browser in or replaces its session. Emails contain no user-written text.
- Accounts without a password are deleted only within ten minutes of signing in with their provider.
- Route guards redirect signed-out users and preserve the return path. A `SIGNED_OUT` event clears cached data.
- Users who enrol TOTP must reach assurance level `aal2`. Restrictive RLS policies enforce this in the database, not only in the UI.

## Data model

`profiles`, `series`, `projects`, `chapters`, `chapter_versions`, `characters`, `character_relationships`, `character_arc_milestones`, `scenes`, `scene_characters`, `plot_points`, `plot_point_scenes`, `world_categories`, `world_entries`, `world_entry_links`, `entity_references`, `maps`, `assets`, `writing_sessions`, `daily_word_totals`, `reminder_settings`, `push_subscriptions`, `reminder_deliveries`, `activity_events`, `ai_jobs`, `rate_limits`.

- Ownership path: `projects.owner_id`; every child row carries `project_id`.
- JSONB holds only documents (manuscript, map) and open-ended attributes (character profile, world attributes, settings).
- The legacy `books` table remains, unused.

## Manuscript autosave

1. An edit marks the chapter dirty and writes a recovery draft to IndexedDB.
2. After 700 ms idle, one save is sent with the expected revision. Saves are serialized per chapter.
3. Success increments the revision and deletes the draft. Failure keeps the draft and retries with backoff and on reconnect.
4. A revision mismatch stops autosave and asks the author to choose. The version not chosen is kept as a snapshot.

## Storage

Private buckets: `project-covers`, `character-portraits`, `world-art`, `map-assets`, `manuscript-attachments`, `exports`. The last two are created but not used by the app. Object paths are `{user_id}/{project_id}/{uuid}.{ext}`. The database stores paths, never signed URLs.

## AI request lifecycle

1. The author opens an AI action, writes a request, selects context records and consents.
2. `ai-generate` authenticates, validates with Zod, loads the selected records under the caller's RLS and applies a per-user rate limit.
3. It records an `ai_jobs` row (with an idempotency key; no prompt or response is stored).
4. It builds a versioned prompt that marks project content as untrusted data, calls the provider with a timeout and bounded retries, and validates the output.
5. The author previews the result and chooses what to keep. The model cannot write to the database.

## Daily word goal reminders

Saving a chapter adds the change in words to `daily_word_totals` under the writer's local date (`profiles.timezone`). `pg_cron` calls `send-reminders` every 15 minutes with a shared secret. `claim_due_reminders` returns writers whose reminder time passed within the hour and whose goal is unmet, recording each in `reminder_deliveries` in the same statement so none is sent twice. Expired subscriptions are deleted.

## Background jobs

Apart from the reminder schedule, every operation fits within an Edge Function request. `ai_jobs` already models `queued`, `running`, `succeeded` and `failed`, so a worker (Railway, Node.js) can claim queued rows later without a schema change. Add it when image generation regularly exceeds the function time limit. Redis is not needed: rate limiting is a single Postgres upsert.

## Deployment

| Piece | Target |
| --- | --- |
| SPA | Intended: Vercel, root directory `frontend`. **Not yet deployed** |
| Database, auth, storage, functions | One hosted Supabase project today; a separate staging project is recommended |
| CI | GitHub Actions workflow written, not yet run; migrations are never applied automatically |

## Local development without cloud accounts

`npm run dev:local` starts a **development-only** emulator of the parts of the Supabase HTTP API the app uses, backed by PGlite. PGlite is pinned to its PostgreSQL 17 build to match hosted Supabase; newer PostgreSQL runs `AFTER` triggers under a different role, which once hid an account-deletion bug. The emulator applies the real migrations, so RLS and SQL functions behave as written, and it runs the same Edge Function logic. It is not Supabase: MFA, real email and Supabase's own rate limits are absent. CI repeats the integration and browser tests against a real Supabase stack.
