-- Phone browser tasks in Romulus cloud: spending caps hold on every call, not only at the start.
-- Paste it all in the SQL editor and press Run. Needs 20261202_cloud_agent_browser.sql and
-- 20261122_cloud_agent_account_id.sql first, and goes after them if they are run again: 20261202 puts back a version
-- without these checks. Running it twice changes nothing. The cloud-agent function needs no change.
--   one call at a time  a job already being answered refuses a second call until the first has been counted
--   monthly caps        each call looks at the account's month: once it is used up, the call becomes the job's last
--   server cap          once the month's total for everyone is used up, no further call is answered
-- The account is found by the name the app gives it, as in 20261208_cloud_agent_round_account.sql.

alter table public.cloud_agent_jobs add column if not exists busy_at timestamptz;

create or replace function public.cloud_agent_round(p_sync_key text, p_job uuid, p_cents numeric, p_done boolean)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  a text := public.cloud_agent_account_of(p_sync_key);
  m date := date_trunc('month', now())::date;
  r public.cloud_agent_jobs;
  s public.cloud_agent_settings;
  st jsonb;
  add numeric := greatest(coalesce(p_cents, 0), 0);
  asking boolean := not coalesce(p_done, false) and coalesce(p_cents, 0) <= 0; -- before a call: may it go ahead?
  back numeric;
  cap numeric;
  spent numeric;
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
  cap := s.browse_cents;
  if asking then
    -- a call lives under two minutes, so an older mark is from one that died without being counted
    if r.busy_at > now() - interval '3 minutes' then return jsonb_build_object('ok', false, 'why', 'busy'); end if;
    st := public.cloud_agent_status(p_sync_key);
    if not coalesce((st->>'enabled')::boolean, false) then return jsonb_build_object('ok', false, 'why', 'off'); end if;
    select coalesce(sum(cents), 0) into spent from public.cloud_agent_usage where month = m;
    -- what this job reserved is already in both totals, so it doesn't count against itself
    if spent - coalesce(r.reserved, 0) >= s.server_cents then return jsonb_build_object('ok', false, 'why', 'server'); end if;
    if st->>'cent_limit' is not null then
      cap := least(cap, coalesce(r.cents, 0) + greatest((st->>'cent_limit')::numeric - (st->>'cents')::numeric + coalesce(r.reserved, 0), 0));
    end if;
    update public.cloud_agent_jobs set busy_at = now() where id = p_job;
    return jsonb_build_object('ok', true, 'cents', coalesce(r.cents, 0), 'cap', cap, 'model', s.model, 'effort', s.effort);
  end if;
  -- the reservation made when the job started is swapped for the real cost as it comes in
  back := case when p_done then coalesce(r.reserved, 0) else least(coalesce(r.reserved, 0), add) end;
  update public.cloud_agent_usage set cents = greatest(cents + add - back, 0) where account = a and month = m;
  if p_done then delete from public.cloud_agent_jobs where id = p_job;
  else update public.cloud_agent_jobs set cents = coalesce(cents, 0) + add, reserved = coalesce(reserved, 0) - back, busy_at = null where id = p_job;
  end if;
  return jsonb_build_object('ok', true, 'cents', coalesce(r.cents, 0) + add, 'cap', cap, 'model', s.model, 'effort', s.effort);
end $$;

revoke all on function public.cloud_agent_round(text, uuid, numeric, boolean) from public, anon, authenticated;
grant execute on function public.cloud_agent_round(text, uuid, numeric, boolean) to service_role;
