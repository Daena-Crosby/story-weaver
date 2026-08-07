# Story Weavers Backend

The backend is a Supabase project. It owns database migrations, row-level security policies, and Edge Functions. The frontend never receives the OpenAI API key.

## Deploy

1. Link a Supabase project from this directory with `supabase link`.
2. Apply the migration with `supabase db push`.
3. Set `OPENAI_API_KEY` and `FRONTEND_ORIGIN` as Supabase secrets.
4. Deploy the function with `supabase functions deploy ai-assist`.

`ai-assist` rejects requests that do not include a valid Supabase bearer token or originate from the configured frontend origin.