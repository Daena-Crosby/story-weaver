-- Security hardening: storage limits, verified images that stay verified, rate limits for costly
-- operations, bounded input, cheaper policies and the indexes that were missing.

---------------------------------------------------------------------------------------------------
-- Storage
---------------------------------------------------------------------------------------------------

-- Each account may hold 500 files or 250 MB; the check runs before an upload is accepted.
create or replace function private.storage_within_quota() returns boolean
language sql stable security definer set search_path = '' as $$
  select count(*) < 500 and coalesce(sum(coalesce((o.metadata ->> 'size')::bigint, 0)), 0) < 262144000
  from storage.objects o
  where o.bucket_id in ('project-covers', 'character-portraits', 'world-art', 'map-assets', 'manuscript-attachments', 'exports')
    and o.name like auth.uid()::text || '/%';
$$;
revoke execute on function private.storage_within_quota() from public, anon;
grant execute on function private.storage_within_quota() to authenticated, service_role;

-- Only the four image buckets the app uses accept uploads, and a path that has passed inspection
-- cannot be filled with a different file afterwards.
drop policy story_weavers_insert on storage.objects;
create policy story_weavers_insert on storage.objects for insert to authenticated
with check (bucket_id in ('project-covers', 'character-portraits', 'world-art', 'map-assets')
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and private.owns_project(private.try_uuid((storage.foldername(name))[2]))
  and (select private.mfa_satisfied())
  and (select private.storage_within_quota())
  and not exists (select 1 from public.assets a where a.bucket = objects.bucket_id and a.object_path = objects.name));

---------------------------------------------------------------------------------------------------
-- Rate limits for operations that are cheap to ask for and costly to serve
---------------------------------------------------------------------------------------------------

create or replace function private.enforce_rate_limit(p_action text, p_limit integer, p_window_seconds integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not public.consume_rate_limit(p_action || ':' || auth.uid(), p_limit, p_window_seconds) then
    -- PostgREST turns this code into HTTP 429.
    raise exception 'Too many requests' using errcode = 'PT429';
  end if;
end $$;
revoke execute on function private.enforce_rate_limit(text, integer, integer) from public, anon;
grant execute on function private.enforce_rate_limit(text, integer, integer) to authenticated, service_role;

-- The existing functions move out of the public API, behind a limited front door of the same name.
alter function public.search_workspace(text, uuid) set schema private;
alter function public.duplicate_project(uuid) set schema private;

create function public.search_workspace(p_query text, p_project_id uuid default null)
returns table (entity_type text, entity_id uuid, project_id uuid, project_title text, title text, snippet text, rank real)
language plpgsql volatile security invoker set search_path = '' as $$
begin
  perform private.enforce_rate_limit('search', 120, 60);
  return query select * from private.search_workspace(p_query, p_project_id);
end $$;

create function public.duplicate_project(p_project_id uuid) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
begin
  perform private.enforce_rate_limit('duplicate', 20, 3600);
  return private.duplicate_project(p_project_id);
end $$;

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth_key text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.mfa_satisfied() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform private.enforce_rate_limit('push', 30, 3600);
  -- A browser has one endpoint; whoever is signed in on it now owns it.
  delete from public.push_subscriptions s where s.endpoint = p_endpoint;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_key) values (auth.uid(), p_endpoint, p_p256dh, p_auth_key);
  delete from public.push_subscriptions s where s.user_id = auth.uid() and s.id not in (
    select k.id from public.push_subscriptions k where k.user_id = auth.uid() order by k.created_at desc, k.id limit 10);
end $$;

revoke execute on function public.search_workspace(text, uuid), public.duplicate_project(uuid) from public, anon;
grant execute on function public.search_workspace(text, uuid), public.duplicate_project(uuid) to authenticated;

---------------------------------------------------------------------------------------------------
-- Bounded input: no single record can be made arbitrarily large
---------------------------------------------------------------------------------------------------

alter table public.profiles add constraint profiles_preferences_size check (octet_length(preferences::text) <= 20000);
alter table public.projects add constraint projects_settings_size check (octet_length(settings::text) <= 200000);
alter table public.chapters add constraint chapters_content_size check (octet_length(content_doc::text) <= 5242880);
alter table public.chapter_versions add constraint chapter_versions_content_size check (octet_length(content_doc::text) <= 5242880);
alter table public.characters add constraint characters_profile_size check (octet_length(profile::text) <= 500000),
  add constraint characters_tags_size check (octet_length(private.tags_text(tags)) <= 5000);
alter table public.world_entries add constraint world_entries_attributes_size check (octet_length(attributes::text) <= 200000),
  add constraint world_entries_tags_size check (octet_length(private.tags_text(tags)) <= 5000);
alter table public.scenes add constraint scenes_threads_size check (octet_length(threads::text) <= 200000);

---------------------------------------------------------------------------------------------------
-- Policies evaluate the caller once per statement instead of once per row
---------------------------------------------------------------------------------------------------

alter policy own_profile on public.profiles using (id = (select auth.uid())) with check (id = (select auth.uid()));
alter policy own_series on public.series using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy own_projects on public.projects using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy own_assets_read on public.assets using (owner_id = (select auth.uid()));
alter policy own_assets_delete on public.assets using (owner_id = (select auth.uid()));
alter policy own_ai_jobs_read on public.ai_jobs using (owner_id = (select auth.uid()));
alter policy own_ai_jobs_delete on public.ai_jobs using (owner_id = (select auth.uid()));
alter policy own_totals_read on public.daily_word_totals using (user_id = (select auth.uid()));
alter policy own_reminder_settings on public.reminder_settings using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter policy own_push_read on public.push_subscriptions using (user_id = (select auth.uid()));
alter policy own_push_delete on public.push_subscriptions using (user_id = (select auth.uid()));

-- The first prototype's table is unused by the app.
revoke all on public.books from authenticated;

---------------------------------------------------------------------------------------------------
-- Indexes for listing a project's records and for cascading deletes
---------------------------------------------------------------------------------------------------

create index activity_events_owner_idx on public.activity_events (owner_id);
create index ai_jobs_project_idx on public.ai_jobs (project_id);
create index assets_owner_idx on public.assets (owner_id);
create index chapter_versions_project_idx on public.chapter_versions (project_id, created_at);
create index milestones_project_idx on public.character_arc_milestones (project_id);
create index milestones_scene_idx on public.character_arc_milestones (linked_scene_id);
create index characters_portrait_idx on public.characters (portrait_asset_id);
create index maps_background_idx on public.maps (background_asset_id);
create index plot_point_scenes_project_idx on public.plot_point_scenes (project_id);
create index plot_point_scenes_scene_idx on public.plot_point_scenes (scene_id);
create index projects_cover_idx on public.projects (cover_asset_id);
create index projects_last_chapter_idx on public.projects (last_chapter_id);
create index projects_series_idx on public.projects (series_id);
create index scene_characters_project_idx on public.scene_characters (project_id);
create index scenes_location_idx on public.scenes (location_entry_id);
create index scenes_pov_idx on public.scenes (pov_character_id);
create index series_owner_idx on public.series (owner_id);
create index world_entries_asset_idx on public.world_entries (asset_id);
create index world_entry_links_project_idx on public.world_entry_links (project_id);
create index writing_sessions_user_idx on public.writing_sessions (user_id, chapter_id, ended_at desc);
create index writing_sessions_chapter_idx on public.writing_sessions (chapter_id);
