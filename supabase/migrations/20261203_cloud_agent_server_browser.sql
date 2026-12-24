-- Romulus cloud's own browser for scheduled runs (supabase/functions/cloud-agent/server-browser.mjs; askWithBrowser
-- in index.ts). Paste it all in the SQL editor and press Run. Needs 20261126_cloud_agent_schedules.sql first.
-- Running it twice changes nothing.
-- A repeating task that runs with every device off has no phone to hold a browser, so the function may rent one by
-- the minute from a hosted browser service, to read pages as a logged-out visitor. It does that only when its
-- BROWSER_API_KEY secret is set AND the switch below is on. Three settings, changed here any time:
--   sched_browser         the switch (off here = scheduled runs work as they did, whatever the secret says)
--   sched_browse_cents    one scheduled run that opened the browser stops near this, the AI and the browser together
--                         (a run that never opens it keeps the smaller task_cents)
--   browser_minute_cents  what one browser minute is counted at against the account's allowance. The service bills
--                         whole minutes, one at least. 0.4 covers Browserbase's $20 plan (100 hours) with room.
-- The cost itself needs nothing new: it reaches the account's month through cloud_schedule_done, like the AI's.

alter table public.cloud_agent_settings add column if not exists sched_browser boolean not null default true;
alter table public.cloud_agent_settings add column if not exists sched_browse_cents int not null default 100;
alter table public.cloud_agent_settings add column if not exists browser_minute_cents numeric not null default 0.4;

-- → {on, cap, minute_cents}: what the function needs to know before a scheduled run
create or replace function public.cloud_sched_browser()
returns jsonb
language sql stable security definer
set search_path = public
as $$
  select jsonb_build_object('on', s.enabled and s.sched_browser, 'cap', s.sched_browse_cents, 'minute_cents', s.browser_minute_cents)
    from public.cloud_agent_settings s where s.id
$$;

revoke all on function public.cloud_sched_browser() from public, anon, authenticated;
grant execute on function public.cloud_sched_browser() to service_role;
