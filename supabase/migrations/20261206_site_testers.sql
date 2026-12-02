-- The survey a poster's QR code opens (site/index.html) asks someone on Android for an email, to invite them to
-- the Google Play test. Kept here with the day and the poster scanned, nothing else: no IP address (the hourly
-- limit keeps a one-day hash of it, as site_count does), no cookie, nothing linking it to their survey answers.
-- One row per address. Not public: only the service role reads it (supabase/site-counts.sql). Delete the rows
-- once the Play listing is public. Paste it all in the SQL editor and press Run.

create table if not exists public.site_testers (
  id     bigserial primary key,
  day    date not null default current_date,
  poster text not null,
  email  text not null unique
);
alter table public.site_testers enable row level security; -- no policies: only the function below reaches it

create or replace function public.site_tester(p_poster text, p_email text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare cnt int; e text;
begin
  if p_poster is null or p_poster !~ '^[a-z0-9-]{1,24}$' then return; end if;
  e := lower(btrim(coalesce(p_email, '')));
  if length(e) > 120 or e !~ '^[^[:space:][:cntrl:]@]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$' then return; end if;
  -- the same hourly limit as the counter, shared with it
  delete from public.site_tries where hour < now() - interval '1 day';
  insert into public.site_tries as s (ip_hash, hour, n)
    values (coalesce(public.sync_caller_ip_hash(), 'none'), date_trunc('hour', now()), 1)
    on conflict (ip_hash, hour) do update set n = s.n + 1
    returning n into cnt;
  if cnt > 120 then return; end if;
  -- 500 a day in all, so a flood can't fill the table
  if (select count(*) from public.site_testers where day = current_date) >= 500 then return; end if;
  insert into public.site_testers (poster, email) values (p_poster, e) on conflict (email) do nothing;
end $$;

revoke all on table public.site_testers from anon, authenticated;
revoke all on function public.site_tester(text, text) from public;
grant execute on function public.site_tester(text, text) to anon, authenticated, service_role;
