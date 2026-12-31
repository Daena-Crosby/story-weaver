# Story Weavers

A private writing, planning and worldbuilding studio: manuscript editor, character dossiers, plot studio, world archive and an editable map room, on React, Vite and Supabase.

## Run it

You need Node 22.13 or later. This project uses **npm**.

**Without any cloud account** (recommended for trying it out):

```powershell
cd frontend
npm install
npm run dev:local
```

Open <http://localhost:5173>. Emails are not sent; follow confirmation links at <http://127.0.0.1:54321/__dev/mail>. Data is kept in `frontend/.local-stack`.

**Against your Supabase project:** put `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `frontend/.env.local` (or `.env.local` at the repository root), then `npm run dev`. See [deployment](docs/DEPLOYMENT.md) for the dashboard settings email sign-up needs.

## Scripts (in `frontend/`)

| Command | What it does |
| --- | --- |
| `npm run dev:local` / `dev:local:live-ai` | App plus local development stack (fixture AI / real AI) |
| `npm run dev` | App against the configured Supabase project |
| `npm run check` | Lint, types, DB checks, tests and build |
| `npm test` | Unit and integration tests |
| `npm run test:e2e` | Browser journeys and accessibility scans (first run: `npx playwright install chromium`) |
| `npm run db:types` | Regenerate database types after a migration |

## Layout

- `frontend/`: React application, tests and the development stack.
- `backend/supabase/`: SQL migrations and Edge Functions.
- `docs/`: [audit](docs/IMPLEMENTATION_AUDIT.md), [roadmap](docs/IMPLEMENTATION_ROADMAP.md), [architecture](docs/ARCHITECTURE.md), [security](docs/SECURITY.md), [deployment](docs/DEPLOYMENT.md), [AI configuration](docs/AI_MODEL_CONFIGURATION.md), [runbook](docs/RUNBOOK.md).

## Secrets

`.env` files are git-ignored everywhere. Only `VITE_*` values reach the browser; keep the Supabase secret key and the Hugging Face token in `backend/.env` and Supabase function secrets. Templates: [`frontend/.env.example`](frontend/.env.example), [`backend/.env.example`](backend/.env.example).
