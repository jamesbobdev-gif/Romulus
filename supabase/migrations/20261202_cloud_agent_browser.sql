-- Romulus cloud with the browser inside the phone app (the 'browse' action of supabase/functions/cloud-agent;
-- renderer/js/phone-browser.js). Paste it all in the SQL editor and press Run. Needs 20261121_cloud_agent_limits.sql
-- and 20261122_cloud_agent_account_id.sql first. Running it twice changes nothing.
-- A browser task is answered over many short calls (the AI asks for a step, the phone takes it and calls again),
-- so its cost comes in a piece at a time instead of once at the end:
--   browse_cents       one browser task stops near this (it reads whole pages, so it costs more than a lookup)
--   cloud_agent_round  counts one call's cost against the job and the account's month, and says how far the job is

alter table public.cloud_agent_settings add column if not exists browse_cents int not null default 150;

-- → {ok, cents (this job so far), cap, model, effort} | {ok: false, why: 'gone'}
-- p_done: the answer is in (or the run failed): the job row goes, and what is left of its reservation is given back
create or replace function public.cloud_agent_round(p_sync_key text, p_job uuid, p_cents numeric, p_done boolean)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  a text := public.cloud_agent_account_of(p_sync_key); -- the app names the account by its hash (20261122)
  r public.cloud_agent_jobs;
  s public.cloud_agent_settings;
  add numeric := greatest(coalesce(p_cents, 0), 0);
  back numeric;
begin
  -- this account's runs left behind over an hour ago (a phone closed mid-run): they end, and what is left of their
  -- reservation goes back to the month it was taken from
  with stale as (
    delete from public.cloud_agent_jobs
      where account = a and state = 'working' and created_at < now() - interval '1 hour'
      returning reserved, created_at)
  update public.cloud_agent_usage u set cents = greatest(u.cents - x.r, 0)
    from (select date_trunc('month', created_at)::date as m, sum(coalesce(reserved, 0)) as r from stale group by 1) x
    where u.account = a and u.month = x.m;
  select * into r from public.cloud_agent_jobs where id = p_job and account = a and state = 'working' for update;
  -- a run is over well inside an hour: an older job was left behind by a phone that went away
  if not found or r.created_at < now() - interval '1 hour' then return jsonb_build_object('ok', false, 'why', 'gone'); end if;
  select * into s from public.cloud_agent_settings where id;
  -- the reservation made when the job started is swapped for the real cost as it comes in
  back := case when p_done then coalesce(r.reserved, 0) else least(coalesce(r.reserved, 0), add) end;
  update public.cloud_agent_usage set cents = greatest(cents + add - back, 0)
    where account = a and month = date_trunc('month', now())::date;
  if p_done then delete from public.cloud_agent_jobs where id = p_job;
  else update public.cloud_agent_jobs set cents = coalesce(cents, 0) + add, reserved = coalesce(reserved, 0) - back where id = p_job;
  end if;
  return jsonb_build_object('ok', true, 'cents', coalesce(r.cents, 0) + add, 'cap', s.browse_cents, 'model', s.model, 'effort', s.effort);
end $$;

revoke all on function public.cloud_agent_round(text, uuid, numeric, boolean) from public, anon, authenticated;
grant execute on function public.cloud_agent_round(text, uuid, numeric, boolean) to service_role;
