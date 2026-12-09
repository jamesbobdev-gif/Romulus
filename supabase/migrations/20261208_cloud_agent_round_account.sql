-- Romulus cloud's browser tasks: cloud_agent_round finds the account the way the other cloud-agent functions do.
-- The app names the account by a hash ('tk_acct_' + 64 hex, 20261122_cloud_agent_account_id.sql) and the job is
-- stored under it, but cloud_agent_round (20261202_cloud_agent_browser.sql) looked the job up under another name,
-- so a browser task's first call found no job. 20261202 is corrected too; this is for a project that already ran it.
-- Needs 20261122_cloud_agent_account_id.sql and 20261202_cloud_agent_browser.sql first. Paste it all in the SQL
-- editor and press Run. Running it twice changes nothing.
-- A job left 'working' by a try that failed this way ends, and its reservation goes back, the next time that
-- account runs a browser task (cloud_agent_round ends an account's jobs left over an hour).

do $$
declare
  d text := pg_get_functiondef('public.cloud_agent_round(text,uuid,numeric,boolean)'::regprocedure);
begin
  if position('cloud_agent_account_of(' in d) = 0 then
    execute replace(d, 'public.sync_account_of(', 'public.cloud_agent_account_of(');
  end if;
end $$;

revoke all on function public.cloud_agent_round(text, uuid, numeric, boolean) from public, anon, authenticated;
grant execute on function public.cloud_agent_round(text, uuid, numeric, boolean) to service_role;
