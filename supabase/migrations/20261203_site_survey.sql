-- The short survey a poster's QR code opens (site/index.html): each answer is one more tick on that answer's
-- tally, 'survey:<answer>' (for example survey:help-school), and closing it unanswered is 'survey:skip'. Same
-- private tally as the buttons and posters (20261116_site_counts.sql, 20261202_site_posters.sql): counts only,
-- per day, the same hourly limit, nothing per person. Read them with supabase/site-counts.sql.
-- Paste it all in the SQL editor and press Run.

create or replace function public.site_count(p_event text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare cnt int;
begin
  if p_event is null
     or p_event !~ '^((view|download|plan|source)(:[a-z0-9-]{1,24})?|(poster|posterdl|survey):[a-z0-9-]{1,24})$' then return; end if;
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
