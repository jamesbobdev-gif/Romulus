-- The survey a poster's QR code opens (site/index.html) now also asks someone on an iPhone for an email, to tell
-- them when the iPhone app is out. Same table as the Google Play test (20261206_site_testers.sql), with a column
-- saying which list: 'play' or 'iphone'. One row per address per list; the same limits. Delete a list's rows once
-- it has been used (the Play listing public, the iPhone app out). Paste it all in the SQL editor and press Run.

alter table public.site_testers add column if not exists list text not null default 'play';
alter table public.site_testers drop constraint if exists site_testers_list_check;
alter table public.site_testers add constraint site_testers_list_check check (list in ('play', 'iphone'));
alter table public.site_testers drop constraint if exists site_testers_email_key;
alter table public.site_testers drop constraint if exists site_testers_email_list_key;
alter table public.site_testers add constraint site_testers_email_list_key unique (email, list);

drop function if exists public.site_tester(text, text);

create or replace function public.site_tester(p_poster text, p_email text, p_list text default 'play')
returns void
language plpgsql security definer
set search_path = public
as $$
declare cnt int; e text;
begin
  if p_poster is null or p_poster !~ '^[a-z0-9-]{1,24}$' then return; end if;
  if p_list is null or p_list not in ('play', 'iphone') then return; end if;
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
  insert into public.site_testers (poster, email, list) values (p_poster, e, p_list)
    on conflict (email, list) do nothing;
end $$;

revoke all on function public.site_tester(text, text, text) from public;
grant execute on function public.site_tester(text, text, text) to anon, authenticated, service_role;
