-- The survey a poster's QR code opens (site/index.html) has a write-in box under its first question, "What
-- would you want Romulus to help with most?". What someone types there is kept here with the day and the poster
-- scanned, and nothing else: no IP address (the hourly limit keeps a one-day hash of it, as site_count does), no
-- cookie, nothing linking it to their other answers. 300 characters at most; kept a year. Not public: only the
-- service role reads it (supabase/site-counts.sql). Paste it all in the SQL editor and press Run.

create table if not exists public.site_notes (
  id     bigserial primary key,
  day    date not null default current_date,
  poster text not null,
  note   text not null
);
alter table public.site_notes enable row level security; -- no policies: only the function below reaches it

create or replace function public.site_note(p_poster text, p_note text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare cnt int; t text;
begin
  if p_poster is null or p_poster !~ '^[a-z0-9-]{1,24}$' then return; end if;
  -- control characters out, runs of space squeezed, 300 characters at most
  t := btrim(regexp_replace(regexp_replace(coalesce(p_note, ''), '[[:cntrl:]]', ' ', 'g'), '\s+', ' ', 'g'));
  if t = '' then return; end if;
  t := left(t, 300);
  -- the same hourly limit as the counter, shared with it
  delete from public.site_tries where hour < now() - interval '1 day';
  insert into public.site_tries as s (ip_hash, hour, n)
    values (coalesce(public.sync_caller_ip_hash(), 'none'), date_trunc('hour', now()), 1)
    on conflict (ip_hash, hour) do update set n = s.n + 1
    returning n into cnt;
  if cnt > 120 then return; end if;
  -- 500 a day in all, so a flood can't fill the table
  if (select count(*) from public.site_notes where day = current_date) >= 500 then return; end if;
  delete from public.site_notes where day < current_date - 365;
  insert into public.site_notes (poster, note) values (p_poster, t);
end $$;

revoke all on table public.site_notes from anon, authenticated;
revoke all on function public.site_note(text, text) from public;
grant execute on function public.site_note(text, text) to anon, authenticated, service_role;
