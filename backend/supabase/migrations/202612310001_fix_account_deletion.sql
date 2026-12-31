-- Deleting an account failed for anyone who had projects. Hosted Supabase deletes users as
-- supabase_auth_admin, which has no privileges on public tables, and this cascade cleanup trigger
-- ran with the caller's rights. It only removes links belonging to the row just deleted.
alter function private.drop_entity_references() security definer;
