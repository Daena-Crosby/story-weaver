-- Run once in the hosted project's SQL editor, after deploying `send-reminders`.
-- Replace <PROJECT_REF> and <REMINDER_CRON_SECRET> (the same value as the function secret).
-- Free projects pause when inactive, and the schedule pauses with them.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('<REMINDER_CRON_SECRET>', 'reminder_cron_secret');

select cron.schedule('story-weavers-reminders', '*/15 * * * *', $job$
  select net.http_post(
    url := 'https://<PROJECT_REF>.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'reminder_cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000);
$job$);

-- Check runs:  select * from cron.job_run_details order by start_time desc limit 5;
-- Stop:        select cron.unschedule('story-weavers-reminders');
