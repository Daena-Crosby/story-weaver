# Story Weavers backend

A Supabase project: versioned SQL migrations with Row Level Security, and three Edge Functions.

| Function | Purpose |
| --- | --- |
| `ai-generate` | Authorised, validated, rate-limited AI requests |
| `asset-finalize` | Inspects an uploaded image before it is recorded |
| `delete-account` | Removes files, then the account |

Each entry point is a few lines of Deno; the logic in `functions/_shared/` is runtime-neutral and tested from `frontend/`.

Never edit an applied migration; add a new one. Setup and deployment: [../docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md).
