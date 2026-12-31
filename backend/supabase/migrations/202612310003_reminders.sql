-- Daily word goal reminders: the author's time zone, words per local day, preferences, browser push
-- subscriptions and a record of what has been sent.

create or replace function private.is_push_endpoint(p_endpoint text) returns boolean
language sql immutable set search_path = '' as $$
  -- Only the browser vendors' push services, so the sender can never be pointed anywhere else.
  select char_length(p_endpoint) <= 2000 and
    p_endpoint ~ '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)(:443)?/';
$$;

alter table public.profiles add column timezone text not null default 'UTC' check (char_length(timezone) <= 64);

create or replace function private.check_timezone() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = new.timezone) then
    raise exception 'Unknown time zone' using errcode = '22023';
  end if;
  return new;
end $$;

create trigger profiles_timezone before insert or update of timezone on public.profiles
for each row execute function private.check_timezone();

create table public.daily_word_totals (
  user_id uuid not null references auth.users (id) on delete cascade,
  local_date date not null,
  words integer not null default 0,
  primary key (user_id, local_date)
);

create table public.reminder_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  enabled boolean not null default false,
  remind_at time not null default '19:00',
  updated_at timestamptz not null default now()
);

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique check (private.is_push_endpoint(endpoint)),
  p256dh text not null check (char_length(p256dh) between 1 and 200),
  auth_key text not null check (char_length(auth_key) between 1 and 100),
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

create table public.reminder_deliveries (
  user_id uuid not null references auth.users (id) on delete cascade,
  local_date date not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, local_date)
);

create trigger reminder_settings_set_updated_at before update on public.reminder_settings
for each row execute function public.set_updated_at();

-- Words are now also totalled per local day, so progress no longer depends on when a session began.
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
  if delta <> 0 then
    insert into public.daily_word_totals as t (user_id, local_date, words)
    values (actor, (now() at time zone coalesce((select p.timezone from public.profiles p where p.id = actor), 'UTC'))::date, delta)
    on conflict (user_id, local_date) do update set words = t.words + excluded.words;
  end if;
  return new;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array['daily_word_totals', 'reminder_settings', 'push_subscriptions', 'reminder_deliveries'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create policy require_mfa on public.%I as restrictive for all to authenticated using ((select private.mfa_satisfied())) with check ((select private.mfa_satisfied()))', t);
  end loop;
end $$;

grant select on public.daily_word_totals to authenticated;
create policy own_totals_read on public.daily_word_totals for select to authenticated using (user_id = auth.uid());

grant select, insert, update on public.reminder_settings to authenticated;
create policy own_reminder_settings on public.reminder_settings for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Subscriptions are added through save_push_subscription.
grant select, delete on public.push_subscriptions to authenticated;
create policy own_push_read on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
create policy own_push_delete on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth_key text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.mfa_satisfied() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  -- A browser has one endpoint; whoever is signed in on it now owns it.
  delete from public.push_subscriptions s where s.endpoint = p_endpoint;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_key) values (auth.uid(), p_endpoint, p_p256dh, p_auth_key);
  delete from public.push_subscriptions s where s.user_id = auth.uid() and s.id not in (
    select k.id from public.push_subscriptions k where k.user_id = auth.uid() order by k.created_at desc, k.id limit 10);
end $$;

-- Returns the reminders due now and records them in the same statement, so overlapping runs cannot
-- send twice. A reminder is due for one hour after its time, once per local day, while the goal is unmet.
create or replace function public.claim_due_reminders(p_now timestamptz default now())
returns table (user_id uuid, remaining integer, subscription_id uuid, endpoint text, p256dh text, auth_key text)
language sql security definer set search_path = '' as $$
  with candidates as (
    select s.user_id as uid, s.remind_at,
      p_now at time zone p.timezone as local_now,
      case when jsonb_typeof(p.preferences -> 'dailyGoal') = 'number'
        then least(greatest((p.preferences ->> 'dailyGoal')::numeric, 0), 1000000)::integer else 1000 end as goal
    from public.reminder_settings s
    join public.profiles p on p.id = s.user_id
    where s.enabled and exists (select 1 from public.push_subscriptions x where x.user_id = s.user_id)
  ), scheduled as (
    -- The latest scheduled moment, which just after midnight belongs to the previous day.
    select c.uid, c.local_now, c.remind_at, c.goal,
      c.local_now::date - case when c.local_now::time < c.remind_at then 1 else 0 end as for_date
    from candidates c
  ), due as (
    select s.uid, s.for_date, s.goal - greatest(coalesce(t.words, 0), 0) as words_left
    from scheduled s
    left join public.daily_word_totals t on t.user_id = s.uid and t.local_date = s.for_date
    where s.local_now - (s.for_date + s.remind_at) < interval '1 hour' and coalesce(t.words, 0) < s.goal
  ), claimed as (
    insert into public.reminder_deliveries (user_id, local_date)
    select d.uid, d.for_date from due d
    on conflict do nothing
    returning reminder_deliveries.user_id as uid, reminder_deliveries.local_date as for_date
  )
  select d.uid, d.words_left, x.id, x.endpoint, x.p256dh, x.auth_key
  from claimed c
  join due d on d.uid = c.uid and d.for_date = c.for_date
  join public.push_subscriptions x on x.user_id = d.uid;
$$;

revoke execute on function public.save_push_subscription(text, text, text), public.claim_due_reminders(timestamptz) from public, anon, authenticated;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
grant execute on function public.claim_due_reminders(timestamptz) to service_role;
revoke execute on function private.is_push_endpoint(text), private.check_timezone() from public, anon;
grant execute on function private.is_push_endpoint(text) to authenticated, service_role;
