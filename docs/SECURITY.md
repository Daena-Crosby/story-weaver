# Security

## Threats considered

Cross-account access, over-permissive storage, leaked provider keys, script injection through rich text, malicious uploads, prompt injection, abuse of AI and uploads, stolen or stale sessions, and accidental destruction.

## Controls

### Authentication and sessions

- Supabase Auth with email verification, password reset (PKCE), optional TOTP MFA and optional Turnstile CAPTCHA.
- Passwords need 10 or more characters with letters and numbers. **Set the same rule in the hosted dashboard**; `config.toml` only configures local stacks.
- `supabase-js` keeps the session in browser storage. **It is not an HTTP-only cookie.** Script running on the page could read it, which is why the Content Security Policy allows no inline or third-party script (except Turnstile).
- Account settings can sign out other sessions or all sessions. Access tokens already issued stay valid until they expire (one hour by default).

### Authorization

- RLS is enabled on every user-owned table. Policies check `projects.owner_id` through the parent project.
- Composite foreign keys stop records from linking across projects, including between one user's own projects.
- Accounts with a verified second factor must present an `aal2` token. This is a restrictive policy on tables and storage, so it cannot be skipped by calling the API directly.
- Clients cannot write assets, activity events, writing sessions or AI job records.
- `SECURITY DEFINER` functions all set an empty `search_path`: `owns_project`, `mfa_satisfied`, `handle_new_user`, `record_writing`, `log_activity`, `touch_project`, `drop_entity_references`, `prune_auto_versions`, `log_export`, `consume_rate_limit`. Only the server role can call `consume_rate_limit`.

### Storage and uploads

- Six private buckets; objects live under `{user_id}/{project_id}/`. Access is by signed URL (10 minutes).
- `asset-finalize` checks the file's signature, dimensions and size; a file that fails is deleted. SVG is not accepted.

### Content, AI and logging

- Manuscripts are stored as ProseMirror JSON. The editor and importer drop unknown markup and non-`http(s)`/`mailto` links; exports re-check links.
- AI requires consent for every request. Selected records are read under the caller's RLS, wrapped as untrusted data, and the model has no tools or write access. Output is schema-validated and previewed.
- Prompts and replies are not stored; `ai_jobs` keeps metadata only.
- Function logs record request ID, user ID, function, status and duration. Sentry, when enabled, has user info, cookies, headers, bodies, query strings and local variables switched off.

### Rate limits

| Action | Default | Setting |
| --- | --- | --- |
| AI requests per user | 20 per hour | `AI_MAX_REQUESTS_PER_USER`, `AI_RATE_WINDOW_SECONDS` |
| Image registrations per user | 120 per hour | `UPLOAD_MAX_PER_HOUR` |
| Account deletion attempts | 5 per 15 minutes | fixed |
| Sign-in, sign-up, email | Supabase Auth limits | Dashboard → Auth → Rate Limits |

### Deletion

Deleting a project removes its files, then its rows. Deleting an account needs the password (and `aal2` if MFA is on), removes all files, then the user; every row cascades. Database backups keep copies until they expire.

## Verification

- Isolation tests cover every project table, storage, RPCs and search (`tests/integration/`).
- On 2026-12-30 two temporary accounts were used to check isolation, uploads, function access and account deletion on the hosted `story-weaver` project. All checks passed, and both accounts were deleted.

## Remaining risks

- A cross-site scripting flaw would expose the session token.
- No per-user storage quota: a user can upload until the project's limit. Unregistered uploads stay (private to their owner) until the project is deleted.
- No malware scanning of uploads.
- Normal data reads and writes are limited only by Supabase's platform limits.
- **Recovery drafts** of unsaved text stay in the browser's IndexedDB after sign-out, keyed by account. On a shared computer, someone with access to the browser profile could read them.
- The CSP allows inline styles (React style attributes).
- The legacy `books` table still exists with its owner-only policy and no MFA requirement. It is unused and can be dropped in a later, reviewed migration.
- No external penetration test has been done.
