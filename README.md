# Story Weavers

Story Weavers is a local-first writing, worldbuilding, and manuscript-planning workspace.

## Project Structure

- `frontend/`: React and Vite client application.
- `backend/`: Supabase migrations and authenticated Edge Functions.

## Run Locally

```powershell
cd frontend
npm install
npm run dev
```

Use `npm run build` for a production compile and `npm test` for the Vitest suite.

## Cloud setup

The frontend works without cloud configuration and stores projects in browser local storage. Backend deployment is optional until authentication and cloud sync are enabled in a configured Supabase project.

Apply [the initial migration](backend/supabase/migrations/202608070001_initial_schema.sql) to a Supabase project. It creates the owner-scoped `books` table and RLS policy.

Deploy the OpenAI proxy only from the Supabase CLI, after setting its secret in the Supabase project:

```powershell
cd backend
supabase secrets set OPENAI_API_KEY=your-key FRONTEND_ORIGIN=https://your-frontend.example
supabase functions deploy ai-assist
```

Do not place an OpenAI key in a Vite environment file; client-side `VITE_*` variables are public.