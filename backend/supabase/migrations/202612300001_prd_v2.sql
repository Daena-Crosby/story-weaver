-- PRD v2.0 relational schema. Additive: the legacy public.books table is left untouched.

create schema if not exists private;
grant usage on schema private to authenticated, service_role;

---------------------------------------------------------------------------------------------------
-- Pure helpers
---------------------------------------------------------------------------------------------------

create or replace function private.doc_to_text(node jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare
  child jsonb;
  result text := '';
  kind text := node ->> 'type';
begin
  if node is null then return ''; end if;
  if kind = 'text' then return coalesce(node ->> 'text', ''); end if;
  if kind = 'hardBreak' then return E'\n'; end if;
  if jsonb_typeof(node -> 'content') = 'array' then
    for child in select value from jsonb_array_elements(node -> 'content') loop
      result := result || private.doc_to_text(child);
    end loop;
  end if;
  if kind in ('paragraph', 'heading', 'codeBlock', 'horizontalRule') then result := result || E'\n'; end if;
  return result;
end $$;

-- A word is a run between whitespace or en/em dashes containing a letter or digit.
-- Must stay in step with frontend/src/lib/wordCount.ts.
create or replace function private.count_words(value text) returns integer
language sql immutable set search_path = '' as $$
  select count(*)::integer
  from regexp_split_to_table(replace(coalesce(value, ''), U&'\00A0', ' '), U&'[\\s\2013\2014]+') as word
  where word ~ '[[:alnum:]]';
$$;

create or replace function private.tags_text(tags text[]) returns text
language sql immutable set search_path = '' as $$ select coalesce(array_to_string(tags, ' '), ''); $$;

create or replace function private.try_uuid(value text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  return value::uuid;
exception when others then
  return null;
end $$;

---------------------------------------------------------------------------------------------------
-- Tables
---------------------------------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 100),
  avatar_path text,
  preferences jsonb not null default '{}'::jsonb check (jsonb_typeof(preferences) = 'object'),
  onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.series (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  description text not null default '' check (char_length(description) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  genre text not null default 'Other' check (char_length(genre) <= 80),
  project_type text not null default 'novel' check (char_length(project_type) <= 40),
  synopsis text not null default '' check (char_length(synopsis) <= 5000),
  cover_asset_id uuid,
  target_word_count integer not null default 80000 check (target_word_count between 0 and 10000000),
  status text not null default 'drafting' check (status in ('planning', 'drafting', 'revising', 'complete', 'archived')),
  series_id uuid,
  last_opened_at timestamptz,
  last_chapter_id uuid,
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (series_id, owner_id) references public.series (id, owner_id) on delete set null (series_id)
);

create table public.assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  project_id uuid references public.projects (id) on delete cascade,
  bucket text not null check (bucket in ('project-covers', 'character-portraits', 'world-art', 'map-assets', 'manuscript-attachments', 'exports')),
  object_path text not null unique,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 20971520),
  width integer check (width > 0),
  height integer check (height > 0),
  checksum text not null,
  source text not null check (source in ('upload', 'generated')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (id, project_id)
);

create table public.chapters (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  number integer not null,
  title text not null default '' check (char_length(title) <= 300),
  content_doc jsonb not null default '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb
    check (content_doc ->> 'type' = 'doc' and pg_column_size(content_doc) <= 5242880),
  content_text text not null default '',
  word_count integer not null default 0,
  status text not null default 'draft' check (status in ('draft', 'revision', 'final')),
  notes text not null default '' check (char_length(notes) <= 20000),
  goal_words integer check (goal_words between 0 and 1000000),
  sort_order integer not null,
  revision integer not null default 1,
  last_modified_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (
    setweight(to_tsvector('simple', title), 'A') || to_tsvector('simple', left(content_text, 500000))
  ) stored,
  unique (id, project_id),
  unique (project_id, number) deferrable initially deferred
);

alter table public.projects
  add foreign key (cover_asset_id, id) references public.assets (id, project_id) on delete set null (cover_asset_id),
  add foreign key (last_chapter_id, id) references public.chapters (id, project_id) on delete set null (last_chapter_id);

create table public.chapter_versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  chapter_id uuid not null,
  version_number integer not null,
  content_doc jsonb not null check (content_doc ->> 'type' = 'doc'),
  content_text text not null default '',
  word_count integer not null default 0,
  label text not null default '' check (char_length(label) <= 200),
  kind text not null default 'manual' check (kind in ('manual', 'auto', 'pre-restore', 'conflict')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (chapter_id, project_id) references public.chapters (id, project_id) on delete cascade,
  unique (chapter_id, version_number)
);

create table public.characters (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  role text not null default 'supporting' check (char_length(role) <= 80),
  species text check (char_length(species) <= 120),
  age integer check (age between 0 and 1000000),
  status text not null default '' check (char_length(status) <= 80),
  summary text not null default '' check (char_length(summary) <= 2000),
  profile jsonb not null default '{}'::jsonb check (jsonb_typeof(profile) = 'object'),
  tags text[] not null default '{}',
  portrait_asset_id uuid,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (
    setweight(to_tsvector('simple', name), 'A') ||
    to_tsvector('simple', summary || ' ' || private.tags_text(tags) || ' ' || left(profile::text, 100000))
  ) stored,
  unique (id, project_id),
  foreign key (portrait_asset_id, project_id) references public.assets (id, project_id) on delete set null (portrait_asset_id)
);

create table public.character_relationships (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  source_character_id uuid not null,
  target_character_id uuid not null,
  relationship_type text not null check (char_length(relationship_type) between 1 and 80),
  description text not null default '' check (char_length(description) <= 2000),
  directionality text not null default 'mutual' check (directionality in ('mutual', 'directed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (source_character_id <> target_character_id),
  unique (source_character_id, target_character_id, relationship_type),
  foreign key (source_character_id, project_id) references public.characters (id, project_id) on delete cascade,
  foreign key (target_character_id, project_id) references public.characters (id, project_id) on delete cascade
);

create table public.world_categories (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description text not null default '' check (char_length(description) <= 2000),
  sort_order integer not null default 0,
  is_system_category boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, slug),
  unique (id, project_id)
);

create table public.world_entries (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  category_id uuid not null,
  name text not null check (char_length(name) between 1 and 200),
  summary text not null default '' check (char_length(summary) <= 2000),
  description text not null default '' check (char_length(description) <= 100000),
  attributes jsonb not null default '{}'::jsonb check (jsonb_typeof(attributes) = 'object'),
  tags text[] not null default '{}',
  research_notes text not null default '' check (char_length(research_notes) <= 20000),
  citations text not null default '' check (char_length(citations) <= 20000),
  status text not null default '' check (char_length(status) <= 80),
  asset_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (
    setweight(to_tsvector('simple', name), 'A') ||
    to_tsvector('simple', summary || ' ' || private.tags_text(tags) || ' ' || left(description, 100000))
  ) stored,
  unique (id, project_id),
  foreign key (category_id, project_id) references public.world_categories (id, project_id),
  foreign key (asset_id, project_id) references public.assets (id, project_id) on delete set null (asset_id)
);

create table public.scenes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  chapter_id uuid,
  title text not null check (char_length(title) between 1 and 300),
  summary text not null default '' check (char_length(summary) <= 10000),
  purpose text not null default '' check (char_length(purpose) <= 5000),
  conflict text not null default '' check (char_length(conflict) <= 5000),
  outcome text not null default '' check (char_length(outcome) <= 5000),
  content_notes text not null default '' check (char_length(content_notes) <= 20000),
  status text not null default 'idea' check (char_length(status) between 1 and 40),
  act integer check (act between 1 and 20),
  sort_order integer not null default 0,
  chronology_order integer,
  pov_character_id uuid,
  in_world_time text check (char_length(in_world_time) <= 200),
  location_entry_id uuid,
  threads jsonb not null default '[]'::jsonb check (jsonb_typeof(threads) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (
    setweight(to_tsvector('simple', title), 'A') ||
    to_tsvector('simple', summary || ' ' || purpose || ' ' || conflict || ' ' || outcome || ' ' || content_notes)
  ) stored,
  unique (id, project_id),
  foreign key (chapter_id, project_id) references public.chapters (id, project_id) on delete set null (chapter_id),
  foreign key (pov_character_id, project_id) references public.characters (id, project_id) on delete set null (pov_character_id),
  foreign key (location_entry_id, project_id) references public.world_entries (id, project_id) on delete set null (location_entry_id)
);

create table public.character_arc_milestones (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  character_id uuid not null,
  title text not null check (char_length(title) between 1 and 200),
  description text not null default '' check (char_length(description) <= 5000),
  sequence integer not null default 0,
  linked_scene_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (character_id, project_id) references public.characters (id, project_id) on delete cascade,
  foreign key (linked_scene_id, project_id) references public.scenes (id, project_id) on delete set null (linked_scene_id)
);

create table public.scene_characters (
  scene_id uuid not null,
  character_id uuid not null,
  project_id uuid not null references public.projects (id) on delete cascade,
  participation_type text check (char_length(participation_type) <= 80),
  primary key (scene_id, character_id),
  foreign key (scene_id, project_id) references public.scenes (id, project_id) on delete cascade,
  foreign key (character_id, project_id) references public.characters (id, project_id) on delete cascade
);

create table public.plot_points (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 300),
  description text not null default '' check (char_length(description) <= 10000),
  type text not null default 'beat' check (char_length(type) <= 60),
  sequence integer not null default 0,
  act integer check (act between 1 and 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, project_id)
);

create table public.plot_point_scenes (
  plot_point_id uuid not null,
  scene_id uuid not null,
  project_id uuid not null references public.projects (id) on delete cascade,
  primary key (plot_point_id, scene_id),
  foreign key (plot_point_id, project_id) references public.plot_points (id, project_id) on delete cascade,
  foreign key (scene_id, project_id) references public.scenes (id, project_id) on delete cascade
);

create table public.world_entry_links (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  source_entry_id uuid not null,
  target_entry_id uuid not null,
  relationship_type text not null default 'related' check (char_length(relationship_type) between 1 and 80),
  notes text not null default '' check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  check (source_entry_id <> target_entry_id),
  unique (source_entry_id, target_entry_id, relationship_type),
  foreign key (source_entry_id, project_id) references public.world_entries (id, project_id) on delete cascade,
  foreign key (target_entry_id, project_id) references public.world_entries (id, project_id) on delete cascade
);

create table public.entity_references (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  source_type text not null check (source_type in ('chapter', 'scene', 'character', 'world_entry', 'plot_point', 'map')),
  source_id uuid not null,
  target_type text not null check (target_type in ('chapter', 'scene', 'character', 'world_entry', 'plot_point', 'map')),
  target_id uuid not null,
  reference_type text not null default 'mentions' check (char_length(reference_type) <= 60),
  created_at timestamptz not null default now(),
  unique (source_type, source_id, target_type, target_id, reference_type)
);

create table public.maps (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  description text not null default '' check (char_length(description) <= 5000),
  document jsonb not null check (jsonb_typeof(document) = 'object' and pg_column_size(document) <= 5242880),
  background_asset_id uuid,
  generation_metadata jsonb not null default '{}'::jsonb,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, project_id),
  foreign key (background_asset_id, project_id) references public.assets (id, project_id) on delete set null (background_asset_id)
);

create table public.writing_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  chapter_id uuid,
  started_at timestamptz not null default now(),
  ended_at timestamptz not null default now(),
  words_added integer not null default 0,
  goal_words integer,
  foreign key (chapter_id, project_id) references public.chapters (id, project_id) on delete set null (chapter_id)
);

create table public.activity_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  actor_id uuid,
  event_type text not null check (event_type in ('created', 'updated', 'deleted', 'reordered', 'exported', 'duplicated')),
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.ai_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  feature text not null,
  provider text not null,
  model_id text not null,
  prompt_version text not null,
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  request_hash text not null,
  idempotency_key uuid not null,
  usage jsonb not null default '{}'::jsonb,
  latency_ms integer,
  error_code text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (owner_id, idempotency_key)
);

create table public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);

create index projects_owner_updated_idx on public.projects (owner_id, updated_at desc);
create index chapters_project_order_idx on public.chapters (project_id, sort_order);
create index chapter_versions_chapter_idx on public.chapter_versions (chapter_id, version_number desc);
create index characters_project_name_idx on public.characters (project_id, name);
create index relationships_project_idx on public.character_relationships (project_id);
create index relationships_target_idx on public.character_relationships (target_character_id);
create index milestones_character_idx on public.character_arc_milestones (character_id, sequence);
create index scenes_project_chapter_idx on public.scenes (project_id, chapter_id, sort_order);
create index scene_characters_character_idx on public.scene_characters (character_id);
create index plot_points_project_idx on public.plot_points (project_id, sequence);
create index world_entries_project_category_idx on public.world_entries (project_id, category_id);
create index world_entry_links_target_idx on public.world_entry_links (target_entry_id);
create index entity_references_target_idx on public.entity_references (project_id, target_type, target_id);
create index maps_project_idx on public.maps (project_id);
create index assets_project_idx on public.assets (project_id);
create index writing_sessions_project_idx on public.writing_sessions (project_id, ended_at desc);
create index activity_project_created_idx on public.activity_events (project_id, created_at desc);
create index ai_jobs_owner_idx on public.ai_jobs (owner_id, created_at desc);
create index chapters_search_idx on public.chapters using gin (search);
create index characters_search_idx on public.characters using gin (search);
create index scenes_search_idx on public.scenes using gin (search);
create index world_entries_search_idx on public.world_entries using gin (search);

---------------------------------------------------------------------------------------------------
-- Authorization helpers
---------------------------------------------------------------------------------------------------

create or replace function private.owns_project(p_project_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.projects p where p.id = p_project_id and p.owner_id = auth.uid());
$$;

-- Users with a verified second factor must present an aal2 session.
create or replace function private.mfa_satisfied() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status::text = 'verified');
$$;

---------------------------------------------------------------------------------------------------
-- Triggers
---------------------------------------------------------------------------------------------------

create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 100))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger story_weavers_new_user after insert on auth.users
for each row execute function private.handle_new_user();

insert into public.profiles (id) select id from auth.users on conflict (id) do nothing;

create or replace function private.chapter_defaults() returns trigger
language plpgsql set search_path = '' as $$
declare
  next_position integer;
begin
  if tg_op = 'INSERT' then
    if new.number is null or new.sort_order is null then
      select coalesce(max(greatest(c.number, c.sort_order)), 0) + 1 into next_position
      from public.chapters c where c.project_id = new.project_id;
      new.number := coalesce(new.number, next_position);
      new.sort_order := coalesce(new.sort_order, next_position);
    end if;
    new.revision := 1;
    new.content_text := private.doc_to_text(new.content_doc);
    new.word_count := private.count_words(new.content_text);
  else
    new.project_id := old.project_id;
    if new.content_doc is distinct from old.content_doc then
      new.content_text := private.doc_to_text(new.content_doc);
      new.word_count := private.count_words(new.content_text);
      new.revision := old.revision + 1;
      new.last_modified_at := now();
    else
      new.content_text := old.content_text;
      new.word_count := old.word_count;
      new.revision := old.revision;
      new.last_modified_at := old.last_modified_at;
    end if;
  end if;
  return new;
end $$;

create trigger chapters_defaults before insert or update on public.chapters
for each row execute function private.chapter_defaults();

create or replace function private.map_revision() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.project_id := old.project_id;
  new.revision := case when new.document is distinct from old.document then old.revision + 1 else old.revision end;
  return new;
end $$;

create trigger maps_revision before update on public.maps
for each row execute function private.map_revision();

create or replace function private.version_defaults() returns trigger
language plpgsql set search_path = '' as $$
begin
  select coalesce(max(v.version_number), 0) + 1 into new.version_number
  from public.chapter_versions v where v.chapter_id = new.chapter_id;
  new.content_text := private.doc_to_text(new.content_doc);
  new.word_count := private.count_words(new.content_text);
  return new;
end $$;

create trigger chapter_versions_defaults before insert on public.chapter_versions
for each row execute function private.version_defaults();

create or replace function private.record_writing() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  delta integer := new.word_count - old.word_count;
  actor uuid := auth.uid();
  session_id uuid;
begin
  if actor is null or new.content_doc is not distinct from old.content_doc then return new; end if;
  select s.id into session_id from public.writing_sessions s
  where s.user_id = actor and s.chapter_id = new.id and s.ended_at > now() - interval '30 minutes'
  order by s.ended_at desc limit 1;
  if session_id is null then
    insert into public.writing_sessions (user_id, project_id, chapter_id, words_added, goal_words)
    values (actor, new.project_id, new.id, delta, new.goal_words);
  else
    update public.writing_sessions set words_added = words_added + delta, ended_at = now() where id = session_id;
  end if;
  return new;
end $$;

create trigger chapters_record_writing after update on public.chapters
for each row execute function private.record_writing();

create or replace function private.check_entity_reference() returns trigger
language plpgsql set search_path = '' as $$
declare
  pair record;
  found boolean;
begin
  for pair in select * from (values (new.source_type, new.source_id), (new.target_type, new.target_id)) as t(kind, id) loop
    execute format('select exists (select 1 from public.%I where id = $1 and project_id = $2)',
      case pair.kind
        when 'chapter' then 'chapters' when 'scene' then 'scenes' when 'character' then 'characters'
        when 'world_entry' then 'world_entries' when 'plot_point' then 'plot_points' else 'maps' end)
    into found using pair.id, new.project_id;
    if not found then
      raise exception 'Referenced % does not exist in this project', pair.kind using errcode = '23503';
    end if;
  end loop;
  return new;
end $$;

create trigger entity_references_check before insert or update on public.entity_references
for each row execute function private.check_entity_reference();

create or replace function private.drop_entity_references() returns trigger
language plpgsql set search_path = '' as $$
begin
  delete from public.entity_references r
  where r.project_id = old.project_id
    and ((r.source_type = tg_argv[0] and r.source_id = old.id) or (r.target_type = tg_argv[0] and r.target_id = old.id));
  return old;
end $$;

create trigger chapters_drop_refs after delete on public.chapters for each row execute function private.drop_entity_references('chapter');
create trigger scenes_drop_refs after delete on public.scenes for each row execute function private.drop_entity_references('scene');
create trigger characters_drop_refs after delete on public.characters for each row execute function private.drop_entity_references('character');
create trigger world_entries_drop_refs after delete on public.world_entries for each row execute function private.drop_entity_references('world_entry');
create trigger plot_points_drop_refs after delete on public.plot_points for each row execute function private.drop_entity_references('plot_point');
create trigger maps_drop_refs after delete on public.maps for each row execute function private.drop_entity_references('map');

-- The activity feed is written only here; clients have no insert privilege.
create or replace function private.log_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  row_data jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  project uuid;
  owner uuid;
  verb text := case tg_op when 'INSERT' then 'created' when 'DELETE' then 'deleted' else 'updated' end;
begin
  if current_setting('app.skip_activity', true) = 'on' then return null; end if;
  project := case when tg_table_name = 'projects' then (row_data ->> 'id')::uuid else (row_data ->> 'project_id')::uuid end;
  select p.owner_id into owner from public.projects p where p.id = project;
  if owner is null then return null; end if;

  if tg_op = 'UPDATE' then
    if to_jsonb(old) - array['updated_at', 'sort_order', 'number', 'last_opened_at', 'last_chapter_id', 'search', 'sequence']
       = to_jsonb(new) - array['updated_at', 'sort_order', 'number', 'last_opened_at', 'last_chapter_id', 'search', 'sequence'] then
      return null;
    end if;
    if exists (select 1 from public.activity_events e
               where e.project_id = project and e.entity_id = (row_data ->> 'id')::uuid
                 and e.event_type in ('created', 'updated') and e.created_at > now() - interval '1 hour') then
      return null;
    end if;
  end if;

  insert into public.activity_events (owner_id, project_id, actor_id, event_type, entity_type, entity_id, metadata)
  values (owner, project, auth.uid(), verb, tg_argv[0], (row_data ->> 'id')::uuid,
          jsonb_build_object('name', left(coalesce(row_data ->> 'title', row_data ->> 'name', ''), 200)));
  return null;
end $$;

create or replace function private.touch_project() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.projects set updated_at = now()
  where id = (to_jsonb(case when tg_op = 'DELETE' then old else new end) ->> 'project_id')::uuid
    and updated_at < now();
  return null;
end $$;

do $$
declare
  entry record;
begin
  for entry in select * from (values
    ('chapters', 'chapter'), ('characters', 'character'), ('scenes', 'scene'), ('plot_points', 'plot_point'),
    ('world_entries', 'world_entry'), ('maps', 'map')) as t(table_name, entity) loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.log_activity(%L)',
      entry.table_name || '_activity', entry.table_name, entry.entity);
  end loop;

  for entry in select unnest(array['chapters', 'characters', 'character_relationships', 'character_arc_milestones', 'scenes',
    'scene_characters', 'plot_points', 'plot_point_scenes', 'world_categories', 'world_entries', 'world_entry_links',
    'entity_references', 'maps']) as table_name loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.touch_project()',
      entry.table_name || '_touch_project', entry.table_name);
  end loop;

  for entry in select unnest(array['profiles', 'series', 'projects', 'chapters', 'characters', 'character_relationships',
    'character_arc_milestones', 'scenes', 'plot_points', 'world_categories', 'world_entries', 'maps']) as table_name loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
      entry.table_name || '_set_updated_at', entry.table_name);
  end loop;
end $$;

create trigger projects_activity after insert or update on public.projects
for each row execute function private.log_activity('project');

-- Speculative-fiction categories are only added to speculative genres; authors can add any later.
create or replace function private.seed_world_categories() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_setting('app.skip_seed', true) = 'on' then return null; end if;
  insert into public.world_categories (project_id, name, slug, sort_order, is_system_category)
  select new.id, c.name, c.slug, c.position, true
  from (values
    ('History', 'history', 1, false), ('Geography', 'geography', 2, false), ('Flora & Fauna', 'flora-fauna', 3, true),
    ('Magic Systems', 'magic-systems', 4, true), ('Species', 'species', 5, true), ('Economy', 'economy', 6, false),
    ('Customs', 'customs', 7, false), ('Religion', 'religion', 8, true), ('Technology', 'technology', 9, false),
    ('Languages', 'languages', 10, false)) as c(name, slug, position, speculative)
  where not c.speculative or new.genre in ('Fantasy', 'Science Fiction', 'Horror', 'Young Adult', 'Adventure');
  return null;
end $$;

create trigger projects_seed_categories after insert on public.projects
for each row execute function private.seed_world_categories();

---------------------------------------------------------------------------------------------------
-- Row Level Security
---------------------------------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['profiles', 'series', 'projects', 'assets', 'chapters', 'chapter_versions', 'characters',
    'character_relationships', 'character_arc_milestones', 'scenes', 'scene_characters', 'plot_points',
    'plot_point_scenes', 'world_categories', 'world_entries', 'world_entry_links', 'entity_references', 'maps',
    'writing_sessions', 'activity_events', 'ai_jobs', 'rate_limits'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    if t <> 'rate_limits' then
      execute format('create policy require_mfa on public.%I as restrictive for all to authenticated using ((select private.mfa_satisfied())) with check ((select private.mfa_satisfied()))', t);
    end if;
  end loop;

  foreach t in array array['chapters', 'characters', 'character_relationships', 'character_arc_milestones', 'scenes',
    'scene_characters', 'plot_points', 'plot_point_scenes', 'world_categories', 'world_entries', 'world_entry_links',
    'entity_references', 'maps'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy owner_all on public.%I for all to authenticated using (private.owns_project(project_id)) with check (private.owns_project(project_id))', t);
  end loop;
end $$;

grant select, insert, update on public.profiles to authenticated;
create policy own_profile on public.profiles for all to authenticated using (id = auth.uid()) with check (id = auth.uid());

grant select, insert, update, delete on public.series, public.projects to authenticated;
create policy own_series on public.series for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy own_projects on public.projects for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- Asset rows are created only by the asset-finalize function after it has inspected the object.
grant select, delete on public.assets to authenticated;
create policy own_assets_read on public.assets for select to authenticated using (owner_id = auth.uid());
create policy own_assets_delete on public.assets for delete to authenticated using (owner_id = auth.uid());

grant select, insert on public.chapter_versions to authenticated;
create policy own_versions_read on public.chapter_versions for select to authenticated using (private.owns_project(project_id));
create policy own_versions_insert on public.chapter_versions for insert to authenticated with check (private.owns_project(project_id));

grant select on public.writing_sessions, public.activity_events to authenticated;
create policy own_sessions_read on public.writing_sessions for select to authenticated using (private.owns_project(project_id));
create policy own_activity_read on public.activity_events for select to authenticated using (private.owns_project(project_id));

grant select, delete on public.ai_jobs to authenticated;
create policy own_ai_jobs_read on public.ai_jobs for select to authenticated using (owner_id = auth.uid());
create policy own_ai_jobs_delete on public.ai_jobs for delete to authenticated using (owner_id = auth.uid());

revoke all on public.books from anon;

---------------------------------------------------------------------------------------------------
-- API functions
---------------------------------------------------------------------------------------------------

create view public.project_summaries with (security_invoker = true) as
select p.id as project_id,
  coalesce((select sum(c.word_count) from public.chapters c where c.project_id = p.id), 0)::integer as word_count,
  (select count(*) from public.chapters c where c.project_id = p.id)::integer as chapter_count,
  (select count(*) from public.scenes s where s.project_id = p.id)::integer as scene_count,
  (select count(*) from public.characters c where c.project_id = p.id)::integer as character_count,
  (select count(*) from public.world_entries w where w.project_id = p.id)::integer as world_entry_count
from public.projects p;

revoke all on public.project_summaries from anon, authenticated;
grant select on public.project_summaries to authenticated, service_role;

create or replace function private.prune_auto_versions(p_chapter_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.chapter_versions v
  where v.id in (
    select id from public.chapter_versions
    where chapter_id = p_chapter_id and kind = 'auto' and private.owns_project(project_id)
    order by version_number desc offset 50);
$$;

create or replace function public.save_chapter(p_chapter_id uuid, p_expected_revision integer, p_content_doc jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  current_row public.chapters%rowtype;
begin
  select * into current_row from public.chapters where id = p_chapter_id for update;
  if not found then raise exception 'Chapter not found' using errcode = 'P0002'; end if;

  -- Identical content is a successful save, which makes retrying a lost response safe.
  if current_row.content_doc = p_content_doc then
    return jsonb_build_object('status', 'saved', 'revision', current_row.revision,
      'word_count', current_row.word_count, 'saved_at', current_row.last_modified_at);
  end if;

  if current_row.revision <> p_expected_revision then
    return jsonb_build_object('status', 'conflict', 'revision', current_row.revision,
      'content_doc', current_row.content_doc, 'word_count', current_row.word_count, 'saved_at', current_row.last_modified_at);
  end if;

  if current_row.word_count > 0 and not exists (
    select 1 from public.chapter_versions v
    where v.chapter_id = p_chapter_id and v.created_at > now() - interval '10 minutes') then
    insert into public.chapter_versions (project_id, chapter_id, version_number, content_doc, kind, label)
    values (current_row.project_id, p_chapter_id, 0, current_row.content_doc, 'auto', 'Automatic snapshot');
    perform private.prune_auto_versions(p_chapter_id);
  end if;

  update public.chapters set content_doc = p_content_doc where id = p_chapter_id returning * into current_row;
  return jsonb_build_object('status', 'saved', 'revision', current_row.revision,
    'word_count', current_row.word_count, 'saved_at', current_row.last_modified_at);
end $$;

create or replace function public.create_chapter_version(p_chapter_id uuid, p_label text default '', p_kind text default 'manual')
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  version_id uuid;
begin
  insert into public.chapter_versions (project_id, chapter_id, version_number, content_doc, label, kind)
  select c.project_id, c.id, 0, c.content_doc, left(coalesce(p_label, ''), 200), p_kind
  from public.chapters c where c.id = p_chapter_id
  returning id into version_id;
  if version_id is null then raise exception 'Chapter not found' using errcode = 'P0002'; end if;
  return version_id;
end $$;

create or replace function public.restore_chapter_version(p_version_id uuid, p_expected_revision integer)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  version public.chapter_versions%rowtype;
  current_revision integer;
begin
  select * into version from public.chapter_versions where id = p_version_id;
  if not found then raise exception 'Version not found' using errcode = 'P0002'; end if;
  select revision into current_revision from public.chapters where id = version.chapter_id for update;
  if current_revision = p_expected_revision then
    perform public.create_chapter_version(version.chapter_id, 'Before restoring version ' || version.version_number, 'pre-restore');
  end if;
  return public.save_chapter(version.chapter_id, p_expected_revision, version.content_doc);
end $$;

create or replace function public.save_map(p_map_id uuid, p_expected_revision integer, p_document jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  current_row public.maps%rowtype;
begin
  select * into current_row from public.maps where id = p_map_id for update;
  if not found then raise exception 'Map not found' using errcode = 'P0002'; end if;
  if current_row.document <> p_document and current_row.revision <> p_expected_revision then
    return jsonb_build_object('status', 'conflict', 'revision', current_row.revision,
      'document', current_row.document, 'saved_at', current_row.updated_at);
  end if;
  update public.maps set document = p_document where id = p_map_id returning * into current_row;
  return jsonb_build_object('status', 'saved', 'revision', current_row.revision, 'saved_at', current_row.updated_at);
end $$;

create or replace function public.reorder_items(p_table text, p_project_id uuid, p_ids uuid[])
returns void language plpgsql security invoker set search_path = '' as $$
declare
  assignment text;
  changed integer;
begin
  assignment := case p_table
    when 'chapters' then 'sort_order = u.position, number = u.position'
    when 'scenes' then 'sort_order = u.position'
    when 'characters' then 'sort_order = u.position'
    when 'world_categories' then 'sort_order = u.position'
    when 'plot_points' then 'sequence = u.position'
    when 'character_arc_milestones' then 'sequence = u.position'
  end;
  if assignment is null then raise exception 'Unsupported table' using errcode = '22023'; end if;
  execute format('update public.%I t set %s from unnest($1) with ordinality as u(id, position) where t.id = u.id and t.project_id = $2', p_table, assignment)
  using p_ids, p_project_id;
  get diagnostics changed = row_count;
  if changed <> cardinality(p_ids) then
    raise exception 'The list to reorder is out of date' using errcode = '40001';
  end if;
end $$;

create or replace function public.delete_character(p_character_id uuid, p_reassign_to uuid default null)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  project uuid;
begin
  select project_id into project from public.characters where id = p_character_id for update;
  if project is null then raise exception 'Character not found' using errcode = 'P0002'; end if;

  if p_reassign_to is not null then
    if p_reassign_to = p_character_id or not exists (select 1 from public.characters where id = p_reassign_to and project_id = project) then
      raise exception 'Choose another character in this project' using errcode = '22023';
    end if;
    update public.scenes set pov_character_id = p_reassign_to where pov_character_id = p_character_id;
    insert into public.scene_characters (scene_id, character_id, project_id, participation_type)
    select scene_id, p_reassign_to, project_id, participation_type from public.scene_characters where character_id = p_character_id
    on conflict do nothing;
    insert into public.character_relationships (project_id, source_character_id, target_character_id, relationship_type, description, directionality)
    select project_id,
      case when source_character_id = p_character_id then p_reassign_to else source_character_id end,
      case when target_character_id = p_character_id then p_reassign_to else target_character_id end,
      relationship_type, description, directionality
    from public.character_relationships
    where (source_character_id = p_character_id and target_character_id <> p_reassign_to)
       or (target_character_id = p_character_id and source_character_id <> p_reassign_to)
    on conflict do nothing;
    update public.character_arc_milestones set character_id = p_reassign_to where character_id = p_character_id;
    insert into public.entity_references (project_id, source_type, source_id, target_type, target_id, reference_type)
    select project_id,
      source_type, case when source_type = 'character' and source_id = p_character_id then p_reassign_to else source_id end,
      target_type, case when target_type = 'character' and target_id = p_character_id then p_reassign_to else target_id end,
      reference_type
    from public.entity_references
    where (source_type = 'character' and source_id = p_character_id) or (target_type = 'character' and target_id = p_character_id)
    on conflict do nothing;
  end if;

  delete from public.characters where id = p_character_id;
end $$;

create or replace function public.duplicate_project(p_project_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  source public.projects%rowtype;
  new_id uuid := gen_random_uuid();
  ids jsonb;
  item record;
  doc_text text;
  old_id text;
  assets jsonb;
begin
  select * into source from public.projects where id = p_project_id;
  if not found then raise exception 'Project not found' using errcode = 'P0002'; end if;

  perform set_config('app.skip_activity', 'on', true);
  perform set_config('app.skip_seed', 'on', true);

  select coalesce(jsonb_object_agg(all_ids.id, gen_random_uuid()), '{}'::jsonb) into ids from (
    select id from public.chapters where project_id = p_project_id
    union all select id from public.characters where project_id = p_project_id
    union all select id from public.scenes where project_id = p_project_id
    union all select id from public.plot_points where project_id = p_project_id
    union all select id from public.world_categories where project_id = p_project_id
    union all select id from public.world_entries where project_id = p_project_id
    union all select id from public.maps where project_id = p_project_id
  ) as all_ids;

  insert into public.projects (id, title, genre, project_type, synopsis, target_word_count, status, series_id, settings)
  values (new_id, left(source.title || ' (Copy)', 200), source.genre, source.project_type, source.synopsis,
          source.target_word_count, source.status, source.series_id, source.settings);

  insert into public.chapters (id, project_id, number, sort_order, title, content_doc, status, notes, goal_words)
  select (ids ->> id::text)::uuid, new_id, number, sort_order, title, content_doc, status, notes, goal_words
  from public.chapters where project_id = p_project_id;

  insert into public.characters (id, project_id, name, role, species, age, status, summary, profile, tags, sort_order)
  select (ids ->> id::text)::uuid, new_id, name, role, species, age, status, summary, profile, tags, sort_order
  from public.characters where project_id = p_project_id;

  insert into public.character_relationships (project_id, source_character_id, target_character_id, relationship_type, description, directionality)
  select new_id, (ids ->> source_character_id::text)::uuid, (ids ->> target_character_id::text)::uuid, relationship_type, description, directionality
  from public.character_relationships where project_id = p_project_id;

  insert into public.world_categories (id, project_id, name, slug, description, sort_order, is_system_category)
  select (ids ->> id::text)::uuid, new_id, name, slug, description, sort_order, is_system_category
  from public.world_categories where project_id = p_project_id;

  insert into public.world_entries (id, project_id, category_id, name, summary, description, attributes, tags, research_notes, citations, status)
  select (ids ->> id::text)::uuid, new_id, (ids ->> category_id::text)::uuid, name, summary, description, attributes, tags, research_notes, citations, status
  from public.world_entries where project_id = p_project_id;

  insert into public.world_entry_links (project_id, source_entry_id, target_entry_id, relationship_type, notes)
  select new_id, (ids ->> source_entry_id::text)::uuid, (ids ->> target_entry_id::text)::uuid, relationship_type, notes
  from public.world_entry_links where project_id = p_project_id;

  insert into public.scenes (id, project_id, chapter_id, title, summary, purpose, conflict, outcome, content_notes, status, act,
    sort_order, chronology_order, pov_character_id, in_world_time, location_entry_id, threads)
  select (ids ->> id::text)::uuid, new_id, (ids ->> chapter_id::text)::uuid, title, summary, purpose, conflict, outcome, content_notes,
    status, act, sort_order, chronology_order, (ids ->> pov_character_id::text)::uuid, in_world_time,
    (ids ->> location_entry_id::text)::uuid, threads
  from public.scenes where project_id = p_project_id;

  insert into public.scene_characters (scene_id, character_id, project_id, participation_type)
  select (ids ->> scene_id::text)::uuid, (ids ->> character_id::text)::uuid, new_id, participation_type
  from public.scene_characters where project_id = p_project_id;

  insert into public.character_arc_milestones (project_id, character_id, title, description, sequence, linked_scene_id)
  select new_id, (ids ->> character_id::text)::uuid, title, description, sequence, (ids ->> linked_scene_id::text)::uuid
  from public.character_arc_milestones where project_id = p_project_id;

  insert into public.plot_points (id, project_id, title, description, type, sequence, act)
  select (ids ->> id::text)::uuid, new_id, title, description, type, sequence, act
  from public.plot_points where project_id = p_project_id;

  insert into public.plot_point_scenes (plot_point_id, scene_id, project_id)
  select (ids ->> plot_point_id::text)::uuid, (ids ->> scene_id::text)::uuid, new_id
  from public.plot_point_scenes where project_id = p_project_id;

  -- Map documents link to world entries by id, so those ids are rewritten inside the JSON.
  for item in select * from public.maps where project_id = p_project_id loop
    doc_text := item.document::text;
    for old_id in select jsonb_object_keys(ids) loop
      doc_text := replace(doc_text, old_id, ids ->> old_id);
    end loop;
    insert into public.maps (id, project_id, title, description, document, generation_metadata)
    values ((ids ->> item.id::text)::uuid, new_id, item.title, item.description, doc_text::jsonb, item.generation_metadata);
  end loop;

  insert into public.entity_references (project_id, source_type, source_id, target_type, target_id, reference_type)
  select new_id, source_type, (ids ->> source_id::text)::uuid, target_type, (ids ->> target_id::text)::uuid, reference_type
  from public.entity_references where project_id = p_project_id;

  -- Stored files cannot be copied from SQL; the caller copies these and attaches them.
  select coalesce(jsonb_agg(jsonb_build_object('bucket', a.bucket, 'object_path', a.object_path, 'target', t.target,
    'target_id', t.target_id)), '[]'::jsonb) into assets
  from (
    select cover_asset_id as asset_id, 'cover' as target, new_id as target_id from public.projects where id = p_project_id
    union all select portrait_asset_id, 'character', (ids ->> id::text)::uuid from public.characters where project_id = p_project_id
    union all select asset_id, 'world_entry', (ids ->> id::text)::uuid from public.world_entries where project_id = p_project_id
    union all select background_asset_id, 'map', (ids ->> id::text)::uuid from public.maps where project_id = p_project_id
  ) as t join public.assets a on a.id = t.asset_id;

  perform set_config('app.skip_activity', 'off', true);
  perform set_config('app.skip_seed', 'off', true);

  return jsonb_build_object('project_id', new_id, 'assets', assets);
end $$;

create or replace function public.search_workspace(p_query text, p_project_id uuid default null)
returns table (entity_type text, entity_id uuid, project_id uuid, project_title text, title text, snippet text, rank real)
language plpgsql stable security invoker set search_path = '' as $$
#variable_conflict use_column
declare
  terms text;
  query tsquery;
begin
  select string_agg(word || ':*', ' & ') into terms
  from regexp_split_to_table(lower(left(p_query, 200)), '[^[:alnum:]]+') as word where word <> '';
  if terms is null then return; end if;
  query := to_tsquery('simple', terms);

  return query
  with matches as (
    select 'project'::text as entity_type, p.id as entity_id, p.id as project_id, p.title,
      p.synopsis || ' ' || p.genre as body,
      setweight(to_tsvector('simple', p.title), 'A') || to_tsvector('simple', p.synopsis || ' ' || p.genre) as vector
    from public.projects p
    union all select 'chapter', c.id, c.project_id, c.title, c.content_text, c.search from public.chapters c
    union all select 'character', c.id, c.project_id, c.name, c.summary, c.search from public.characters c
    union all select 'scene', s.id, s.project_id, s.title, s.summary, s.search from public.scenes s
    union all select 'world_entry', w.id, w.project_id, w.name, w.summary || ' ' || w.description, w.search from public.world_entries w
  )
  select m.entity_type, m.entity_id, m.project_id, p.title, m.title,
    ts_headline('simple', left(m.body, 20000), query, 'MaxWords=20, MinWords=8, StartSel=«, StopSel=»'),
    ts_rank(m.vector, query)
  from matches m join public.projects p on p.id = m.project_id
  where m.vector @@ query and (p_project_id is null or m.project_id = p_project_id)
  order by 7 desc, 5
  limit 40;
end $$;

create or replace function public.log_export(p_project_id uuid, p_format text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.owns_project(p_project_id) or not private.mfa_satisfied() then
    raise exception 'Project not found' using errcode = 'P0002';
  end if;
  insert into public.activity_events (owner_id, project_id, actor_id, event_type, entity_type, entity_id, metadata)
  values (auth.uid(), p_project_id, auth.uid(), 'exported', 'project', p_project_id, jsonb_build_object('format', left(p_format, 20)));
end $$;

create or replace function public.consume_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  bucket timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  total integer;
begin
  delete from public.rate_limits where key = p_key and window_start < bucket;
  insert into public.rate_limits (key, window_start, hits) values (p_key, bucket, 1)
  on conflict (key, window_start) do update set hits = public.rate_limits.hits + 1
  returning hits into total;
  return total <= p_limit;
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.save_chapter(uuid, integer, jsonb), public.create_chapter_version(uuid, text, text),
  public.restore_chapter_version(uuid, integer), public.save_map(uuid, integer, jsonb), public.reorder_items(text, uuid, uuid[]),
  public.delete_character(uuid, uuid), public.duplicate_project(uuid), public.search_workspace(text, uuid),
  public.log_export(uuid, text) to authenticated;
revoke execute on function public.consume_rate_limit(text, integer, integer) from authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;
revoke execute on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated, service_role;

---------------------------------------------------------------------------------------------------
-- Storage: private buckets, objects namespaced as {user_id}/{project_id}/{file}
---------------------------------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
select b, b, false, 10485760,
  case when b in ('exports', 'manuscript-attachments') then null else array['image/png', 'image/jpeg', 'image/webp'] end
from unnest(array['project-covers', 'character-portraits', 'world-art', 'map-assets', 'manuscript-attachments', 'exports']) as b
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy story_weavers_read on storage.objects for select to authenticated
using (bucket_id in ('project-covers', 'character-portraits', 'world-art', 'map-assets', 'manuscript-attachments', 'exports')
  and (storage.foldername(name))[1] = auth.uid()::text and (select private.mfa_satisfied()));

create policy story_weavers_insert on storage.objects for insert to authenticated
with check (bucket_id in ('project-covers', 'character-portraits', 'world-art', 'map-assets', 'manuscript-attachments', 'exports')
  and (storage.foldername(name))[1] = auth.uid()::text
  and private.owns_project(private.try_uuid((storage.foldername(name))[2]))
  and (select private.mfa_satisfied()));

create policy story_weavers_delete on storage.objects for delete to authenticated
using (bucket_id in ('project-covers', 'character-portraits', 'world-art', 'map-assets', 'manuscript-attachments', 'exports')
  and (storage.foldername(name))[1] = auth.uid()::text and (select private.mfa_satisfied()));
