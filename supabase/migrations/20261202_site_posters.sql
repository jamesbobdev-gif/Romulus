-- Posters: each poster's QR code opens the download page as ?p=<its name> (scripts/poster-qr.js), and the page
-- counts the scan as 'poster:<name>' and a download later in that visit as 'posterdl:<name>', in the same private
-- tally as the buttons (20261116_site_counts.sql). This lets site_count take those two events; nothing else about
-- it changes: counts only, per day, the same hourly limit. Read them with supabase/site-counts.sql.
-- Paste it all in the SQL editor and press Run.

create or replace function public.site_count(p_event text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare cnt int;
begin
  if p_event is null
     or p_event !~ '^((view|download|plan|source)(:[a-z0-9-]{1,24})?|(poster|posterdl):[a-z0-9-]{1,24})$' then return; end if;
  delete from public.site_tries where hour < now() - interval '1 day';
  insert into public.site_tries as t (ip_hash, hour, n)
    values (coalesce(public.sync_caller_ip_hash(), 'none'), date_trunc('hour', now()), 1)
    on conflict (ip_hash, hour) do update set n = t.n + 1
    returning n into cnt;
  if cnt > 120 then return; end if;
  insert into public.site_counts as c (day, event, n) values (current_date, p_event, 1)
    on conflict (day, event) do update set n = c.n + 1;
end $$;

revoke all on function public.site_count(text) from public;
grant execute on function public.site_count(text) to anon, authenticated, service_role;
