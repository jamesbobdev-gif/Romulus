-- Romulus: everything a new sync project needs, in one paste.
-- Supabase dashboard → SQL Editor → New query → paste this whole file → Run.
-- Safe to run again: it only creates what is missing and re-applies the same functions and rights.
--
-- How it works: one table, tasks_sync, holds every list as a JSON document under its sync key (the key is
-- the password to the list). The table itself is closed to the app's anon key; lists are reached only through
-- the functions below, each of which needs the row's key. The service role (edge functions) reads the table
-- directly. supabase/migrations/*.sql is the history of how the live project got here; this file is the
-- current state, assembled by hand, so a fresh project needs nothing else.

-- ───────────── tables ─────────────
create table if not exists public.tasks_sync (
  sync_key   text primary key,
  doc        jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.tasks_sync enable row level security;

-- secrets the edge functions read (their access tokens, the lists' keys for the MCP server). Row-level
-- security with no policies: only the service role can read it.
create table if not exists public.app_secrets (
  name  text primary key,
  value text not null
);
alter table public.app_secrets enable row level security;

-- per-account storage allowance, write rate and new-account counts (supabase/migrations/20261030_sync_account_limits.sql):
-- an account is the id part of a key, so tk_<id>, tk_work_/tk_agent_/tk_school_<id> and their side rows count as one
create table if not exists public.sync_settings (
  id                       boolean primary key default true check (id),
  free_quota_bytes         bigint not null default 25 * 1024 * 1024,
  writes_per_minute        int    not null default 120,
  new_accounts_per_ip_hour int    not null default 10,
  max_total_bytes          bigint not null default 6 * 1024 * 1024 * 1024::bigint,
  ip_pepper                text   not null default md5(random()::text || clock_timestamp()::text || random()::text) -- so a stored IP hash can't be reversed
);
insert into public.sync_settings (id) values (true) on conflict (id) do nothing;
alter table public.sync_settings add column if not exists ip_pepper text;
update public.sync_settings set ip_pepper = md5(random()::text || clock_timestamp()::text || random()::text) where ip_pepper is null;
alter table public.sync_settings alter column ip_pepper set not null;
alter table public.sync_settings enable row level security;

create table if not exists public.sync_accounts (
  account          text primary key,          -- sha256 of the key's id part (sync_account_of)
  used_bytes       bigint not null default 0, -- kept by the tasks_sync_count_bytes trigger
  quota_bytes      bigint,                    -- null = the free allowance in sync_settings
  window_start     timestamptz not null default now(),
  writes_in_window int not null default 0,
  refused          text,                      -- 'full' | 'rate' | 'server_full': the last refusal and when
  refused_at       timestamptz,
  created_at       timestamptz not null default now()
);
alter table public.sync_accounts enable row level security;

create table if not exists public.sync_new_accounts (
  ip_hash text not null,
  hour    timestamptz not null,
  n       int not null default 0,
  primary key (ip_hash, hour)
);
alter table public.sync_new_accounts enable row level security;

-- photo uploads per network and hour: no longer used (upload_limits below)
create table if not exists public.sync_upload_tries (
  ip_hash text not null,
  hour    timestamptz not null,
  n       int not null default 0,
  primary key (ip_hash, hour)
);
alter table public.sync_upload_tries enable row level security;

-- ───────────── reading and writing a list ─────────────
-- a list's live-update channel: a hash of its key, so hearing "changed" needs the key but never shows it
create or replace function public.sync_topic_of(p_sync_key text)
returns text
language sql immutable
set search_path = public
as $$ select 'sync:' || encode(sha256(convert_to(p_sync_key, 'UTF8')), 'hex') $$;

-- ───────────── device passes (supabase/migrations/20261210_sync_device_passes.sql) ─────────────
-- Each device sends a pass of its own with every request (the "x-romulus-pass" header; only its SHA-256 is kept
-- here). Settings → Devices → Remove cancels one device's pass, so that device is refused and the sync key stays.
-- An account asks for passes from its first Remove on; until then a device needs only the key, as before.
alter table public.sync_accounts add column if not exists passes_on boolean not null default false;

create table if not exists public.sync_passes (
  account     text not null references public.sync_accounts(account) on delete cascade,
  id          text not null,                       -- 16 hex characters, not secret: the device list names it
  secret_hash text not null,                       -- SHA-256 of the secret; the secret itself never rests here
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz,
  primary key (account, id)
);
alter table public.sync_passes enable row level security;
revoke all on table public.sync_passes from anon, authenticated;

-- the id of the live pass this request carries for the account, or null
create or replace function public.sync_pass_mine(p_account text)
returns text
language plpgsql stable security definer
set search_path = public
as $$
declare h json; raw text;
begin
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then h := null; end;
  raw := h->>'x-romulus-pass';
  if raw is null or raw !~ '^[0-9a-f]{16}\.[A-Za-z0-9_-]{32,64}$' then return null; end if;
  return (select p.id from public.sync_passes p
           where p.account = p_account and p.id = split_part(raw, '.', 1) and p.revoked_at is null
             and p.secret_hash = encode(sha256(convert_to(split_part(raw, '.', 2), 'UTF8')), 'hex'));
end $$;

-- may this request read or write under this key? Always, until the account's first Remove.
create or replace function public.sync_pass_ok(p_sync_key text)
returns boolean
language plpgsql stable security definer
set search_path = public
as $$
declare a text := public.sync_account_of(p_sync_key); who text;
begin
  if not exists (select 1 from public.sync_accounts x where x.account = a and x.passes_on) then return true; end if;
  if nullif(current_setting('request.headers', true), '') is null then return true; end if; -- not through the API
  begin who := nullif(current_setting('request.jwt.claims', true), '')::json->>'role'; exception when others then who := null; end;
  if who = 'service_role' then return true; end if;
  return public.sync_pass_mine(a) is not null;
end $$;

-- the same question for a function written in plain SQL, which can't refuse in words itself: true, or the refusal
create or replace function public.sync_pass_need(p_sync_key text)
returns boolean
language plpgsql stable security definer
set search_path = public
as $$
begin
  if not public.sync_pass_ok(p_sync_key) then raise exception 'device_removed' using hint = 'this device was taken off sync'; end if;
  return true;
end $$;

-- 'ok' (this request's pass is live), 'open' (no pass, and none is asked for yet: make one), 'off' (passes are
-- on and this device has none: it was removed, or never paired on this version), 'none' (no such account yet)
create or replace function public.sync_pass_state(p_sync_key text)
returns text
language plpgsql stable security definer
set search_path = public
as $$
declare a text := public.sync_account_of(p_sync_key); acc public.sync_accounts;
begin
  if p_sync_key is null or not (p_sync_key ~ '^tk_[A-Za-z0-9_-]{13,}$') then return null; end if;
  select * into acc from public.sync_accounts where account = a;
  if not found then return 'none'; end if;
  if public.sync_pass_mine(a) is not null then return 'ok'; end if;
  return case when acc.passes_on then 'off' else 'open' end;
end $$;

-- a new pass for the account. Before the first Remove anyone who holds the key may make one (that is how the
-- devices already syncing get theirs); after it, only a device that has a live pass.
create or replace function public.sync_pass_add(p_sync_key text, p_id text, p_hash text)
returns text
language plpgsql security definer
set search_path = public
as $$
declare a text := public.sync_account_of(p_sync_key); acc public.sync_accounts;
begin
  if p_sync_key is null or not (p_sync_key ~ '^tk_[A-Za-z0-9_-]{13,}$')
     or p_id is null or p_id !~ '^[0-9a-f]{16}$' or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return 'bad'; end if;
  select * into acc from public.sync_accounts where account = a for update;
  if not found then return 'none'; end if;
  if acc.passes_on and public.sync_pass_mine(a) is null then return 'off'; end if;
  delete from public.sync_passes where account = a and revoked_at < now() - interval '30 days';
  if (select count(*) from public.sync_passes where account = a and revoked_at is null) >= 40 then return 'full'; end if;
  insert into public.sync_passes (account, id, secret_hash) values (a, p_id, p_hash) on conflict (account, id) do nothing;
  return case when found then 'ok' else 'bad' end;
end $$;

-- Remove: every pass of the account that is not in p_keep is cancelled, and passes are asked for from now on.
-- The caller's own pass has to be live and in the list. → how many were cancelled, or -1 when refused.
create or replace function public.sync_pass_keep(p_sync_key text, p_keep text[])
returns int
language plpgsql security definer
set search_path = public
as $$
declare a text := public.sync_account_of(p_sync_key); mine text; n int;
begin
  if p_sync_key is null or not (p_sync_key ~ '^tk_[A-Za-z0-9_-]{13,}$') or p_keep is null then return -1; end if;
  perform 1 from public.sync_accounts where account = a for update;
  if not found then return -1; end if;
  mine := public.sync_pass_mine(a);
  if mine is null or not (mine = any(p_keep)) then return -1; end if;
  update public.sync_passes set revoked_at = now() where account = a and revoked_at is null and not (id = any(p_keep));
  get diagnostics n = row_count;
  update public.sync_accounts set passes_on = true where account = a;
  return n;
end $$;

revoke all on function public.sync_pass_mine(text), public.sync_pass_ok(text), public.sync_pass_need(text), public.sync_pass_state(text),
  public.sync_pass_add(text, text, text), public.sync_pass_keep(text, text[]) from public;
revoke execute on function public.sync_pass_mine(text), public.sync_pass_ok(text), public.sync_pass_need(text) from anon, authenticated;
grant execute on function public.sync_pass_state(text), public.sync_pass_add(text, text, text),
  public.sync_pass_keep(text, text[]) to anon, authenticated, service_role;

-- one row always: doc and updated_at are null when the list doesn't exist yet. p_since = when the caller
-- last pulled: a row unchanged since then comes back without its document (unchanged = true), so a poll
-- of an unchanged list costs ~100 bytes, not the whole list (supabase/migrations/20261029_sync_get_since.sql)
create or replace function public.sync_get(p_sync_key text, p_since timestamptz default null)
returns table(doc jsonb, updated_at timestamptz, topic text, unchanged boolean)
language sql stable security definer
set search_path = public
as $$
  select case when p_since is not null and s.updated_at = p_since then null else s.doc end,
         s.updated_at,
         public.sync_topic_of(p_sync_key),
         (p_since is not null and s.updated_at = p_since)
  from (select 1) x left join public.tasks_sync s on s.sync_key = p_sync_key
  where public.sync_pass_need(p_sync_key) -- a device taken off sync is refused (device passes, above)
    and p_sync_key ~ '^tk_[A-Za-z0-9_-]{13,}(:[a-z-]+)?$'; -- the side rows too (:files-gone has a hyphen)
$$;

-- End-to-end encrypted sync (renderer/js/sync-crypto.js): a device that moves its lists to v2 leaves {"moved":"v2"}
-- under the old key, and from then on that row takes no write but another moved marker, so an older build can't
-- put the list back in the clear on top of it.
create or replace function public.sync_is_moved(p_sync_key text)
returns boolean
language sql stable
set search_path = public
as $$ select coalesce((select doc->>'moved' = 'v2' from public.tasks_sync where sync_key = p_sync_key), false) $$;

-- ───────────── limits per account ─────────────
create or replace function public.sync_account_of(p_sync_key text)
returns text
language sql immutable
set search_path = public
as $$ select encode(sha256(convert_to(regexp_replace(p_sync_key, '^tk_(work_|agent_|school_)?([^:]+)(:.*)?$', '\2'), 'UTF8')), 'hex') $$;

create or replace function public.sync_doc_size(p_doc jsonb)
returns bigint
language sql immutable
set search_path = public
as $$ select coalesce(octet_length(p_doc::text), 0)::bigint $$;

-- hash of the caller's IP from the request PostgREST is answering; null when there is none (SQL editor, service role).
-- Only headers the edge sets are trusted: cf-connecting-ip (overwritten by the edge whatever the client sent) or the
-- LAST x-forwarded-for entry (the one the nearest trusted hop appended; earlier ones are the client's own claim).
-- Never x-real-ip or the first entry: a client could pick those and so look like a new network on every request.
-- Peppered with a per-project secret, so the stored hash can't be turned back into the address.
create or replace function public.sync_caller_ip_hash()
returns text
language plpgsql stable
set search_path = public
as $$
declare h json; ip text; xff text; pepper text;
begin
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then h := null; end;
  xff := h->>'x-forwarded-for';
  ip := nullif(trim(coalesce(h->>'cf-connecting-ip', case when xff is null then null else split_part(xff, ',', array_length(string_to_array(xff, ','), 1)) end)), '');
  if ip is null then return null; end if;
  select s.ip_pepper into pepper from public.sync_settings s where s.id;
  return encode(sha256(convert_to(coalesce(pepper, '') || '|' || ip, 'UTF8')), 'hex');
end $$;

-- every write to tasks_sync, from any path (the functions, the edge functions' service role), keeps the
-- account's used_bytes right
create or replace function public.tasks_sync_count_bytes()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and old.doc = new.doc and old.sync_key = new.sync_key then return null; end if;
  if tg_op in ('UPDATE', 'DELETE') then
    update public.sync_accounts set used_bytes = greatest(0, used_bytes - public.sync_doc_size(old.doc))
     where account = public.sync_account_of(old.sync_key);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    insert into public.sync_accounts as a (account, used_bytes)
      values (public.sync_account_of(new.sync_key), public.sync_doc_size(new.doc))
      on conflict (account) do update set used_bytes = a.used_bytes + excluded.used_bytes;
  end if;
  return null;
end $$;

-- null = the write may go ahead; otherwise why not ('weak_key' | 'new_accounts' | 'rate' | 'full' | 'server_full')
create or replace function public.sync_guard(p_sync_key text, p_doc jsonb)
returns text
language plpgsql security definer
set search_path = public
as $$
declare
  s public.sync_settings;
  a text := public.sync_account_of(p_sync_key);
  acc public.sync_accounts;
  ip text;
  old_size bigint;
  new_size bigint := public.sync_doc_size(p_doc);
  cnt int;
  why text;
begin
  if not public.sync_pass_ok(p_sync_key) then return 'removed'; end if; -- this device was taken off sync (device passes)
  select * into s from public.sync_settings where id;
  select * into acc from public.sync_accounts where account = a for update;
  if not found then
    -- someone new: refused accounts leave no row behind, so a flood of them costs nothing to keep. A new
    -- account needs a key id of 32+ characters (the app's keys are 36, encrypted lists' lookup ids 32), so a
    -- short hand-typed key someone else on the project could guess can't start one
    -- (supabase/migrations/20261031_sync_key_hardening.sql)
    if length(regexp_replace(p_sync_key, '^tk_(work_|agent_|school_)?([^:]+)(:.*)?$', '\2')) < 32 then return 'weak_key'; end if;
    if pg_database_size(current_database()) > s.max_total_bytes then return 'server_full'; end if;
    ip := public.sync_caller_ip_hash();
    if ip is not null then
      delete from public.sync_new_accounts where hour < now() - interval '1 day';
      insert into public.sync_new_accounts as x (ip_hash, hour, n) values (ip, date_trunc('hour', now()), 1)
        on conflict (ip_hash, hour) do update set n = x.n + 1
        returning x.n into cnt;
      if cnt > s.new_accounts_per_ip_hour then return 'new_accounts'; end if;
    end if;
    insert into public.sync_accounts (account) values (a) on conflict (account) do nothing;
    select * into acc from public.sync_accounts where account = a for update;
  end if;

  update public.sync_accounts set
      writes_in_window = case when window_start > now() - interval '1 minute' then writes_in_window + 1 else 1 end,
      window_start     = case when window_start > now() - interval '1 minute' then window_start else now() end
    where account = a
    returning writes_in_window into cnt;
  if cnt > s.writes_per_minute then
    why := 'rate';
  else
    select public.sync_doc_size(doc) into old_size from public.tasks_sync where sync_key = p_sync_key;
    if new_size > coalesce(old_size, 0) then -- only growth is checked: a smaller list always saves
      if acc.used_bytes - coalesce(old_size, 0) + new_size > coalesce(acc.quota_bytes, s.free_quota_bytes) then
        why := 'full';
      elsif pg_database_size(current_database()) > s.max_total_bytes then
        why := 'server_full';
      end if;
    end if;
  end if;
  if why is not null then
    update public.sync_accounts set refused = why, refused_at = now() where account = a;
  end if;
  return why;
end $$;

-- ───────────── the two writes ─────────────
-- Both writes take only a key shaped like one the app makes (tk_<id>, tk_work_/tk_agent_/tk_school_<id>, each
-- optionally with one of the side rows the app keeps next to a list: :prefs, :locked, :routing, :standing, :ideas, :hours, :worker, :updates, :finance, :files, :files-gone, :devices, :health, :macros, :kitchen;
-- the id is 13+ characters of letters, digits, - and _) and a document of at most 4 MB, so the anon key alone
-- can't fill the table (supabase/migrations/20261028_sync_limits.sql), and sync_guard has to let the write through:
-- false is also the answer for an account that is full or saving too often (sync_usage says which).
-- A device that moves its lists to end-to-end encryption (renderer/js/sync-crypto.js) leaves {"moved":"v2"}
-- under the old key; from then on that row takes no write but another moved marker, so an older build that
-- only knows the old key can't upload its copy in the clear on top (supabase/migrations/20261031_sync_moved_v2.sql).
create or replace function public.sync_is_moved(p_sync_key text)
returns boolean
language sql stable
set search_path = public
as $$ select coalesce((select doc->>'moved' = 'v2' from public.tasks_sync where sync_key = p_sync_key), false) $$;

-- compare-and-swap write: p_prev null = make the row (false if it exists); else replace it only if it is
-- still the version read (updated_at unchanged). false = someone else wrote in between: read and merge again.
create or replace function public.sync_put(p_sync_key text, p_doc jsonb, p_prev timestamptz)
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare n int;
begin
  if p_sync_key is null or p_sync_key !~ '^tk_[A-Za-z0-9_-]{13,}(:(prefs|locked|routing|standing|ideas|hours|worker|updates|finance|files|files-gone|devices|health|macros|kitchen|settings|learned|review|forms|screen|asks))?$' then return false; end if;
  if p_doc is null or pg_column_size(p_doc) > 4 * 1024 * 1024 then return false; end if;
  if public.sync_is_moved(p_sync_key) and coalesce(p_doc->>'moved', '') <> 'v2' then return false; end if;
  if public.sync_guard(p_sync_key, p_doc) is not null then return false; end if;
  if p_prev is null then
    insert into public.tasks_sync (sync_key, doc, updated_at) values (p_sync_key, p_doc, now()) on conflict (sync_key) do nothing;
  else
    update public.tasks_sync set doc = p_doc, updated_at = now() where sync_key = p_sync_key and updated_at = p_prev;
  end if;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- plain write (the settings pages: routing rules, the Locked profile, which the app encrypts before it comes here)
create or replace function public.sync_set(p_sync_key text, p_doc jsonb)
returns boolean
language plpgsql security definer
set search_path = public
as $$
begin
  if p_sync_key is null or p_sync_key !~ '^tk_[A-Za-z0-9_-]{13,}(:(prefs|locked|routing|standing|ideas|hours|worker|updates|finance|files|files-gone|devices|health|macros|kitchen|settings|learned|review|forms|screen|asks))?$' then return false; end if;
  if p_doc is null or pg_column_size(p_doc) > 4 * 1024 * 1024 then return false; end if;
  if public.sync_is_moved(p_sync_key) and coalesce(p_doc->>'moved', '') <> 'v2' then return false; end if;
  if public.sync_guard(p_sync_key, p_doc) is not null then return false; end if;
  insert into public.tasks_sync (sync_key, doc, updated_at) values (p_sync_key, p_doc, now())
    on conflict (sync_key) do update set doc = excluded.doc, updated_at = now();
  return true;
end $$;

-- how full the key's account is, and why its last write was refused if that was in the last 30 seconds
create or replace function public.sync_usage(p_sync_key text)
returns table(used_bytes bigint, quota_bytes bigint, refused text)
language plpgsql stable security definer
set search_path = public
as $$
declare s public.sync_settings; acc public.sync_accounts; ip text; cnt int;
begin
  if p_sync_key is null or p_sync_key !~ '^tk_[A-Za-z0-9_-]{13,}(:(prefs|locked|routing|standing|ideas|hours|worker|updates|finance|files|files-gone|devices|health|macros|kitchen|settings|learned|review|forms|screen|asks))?$' then return; end if;
  select * into s from public.sync_settings where id;
  select * into acc from public.sync_accounts where account = public.sync_account_of(p_sync_key);
  if found then
    return query select acc.used_bytes, coalesce(acc.quota_bytes, s.free_quota_bytes),
      case when acc.refused_at > now() - interval '30 seconds' then acc.refused end;
    return;
  end if;
  -- no account yet: say whether making one would be refused right now
  ip := public.sync_caller_ip_hash();
  select x.n into cnt from public.sync_new_accounts x where x.ip_hash = ip and x.hour = date_trunc('hour', now());
  return query select 0::bigint, s.free_quota_bytes,
    case when pg_database_size(current_database()) > s.max_total_bytes then 'server_full'
         when coalesce(cnt, 0) >= s.new_accounts_per_ip_hour then 'new_accounts' end;
end $$;

-- the phone widget ticks a task off by its id (a key shaped like the app's, an existing row, and the same rate guard)
create or replace function public.widget_complete_task(p_sync_key text, p_task_id text)
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare n int; d jsonb;
begin
  if p_sync_key is null or p_sync_key !~ '^tk_[A-Za-z0-9_-]{13,}$' or p_task_id is null or length(p_task_id) > 80 then return false; end if;
  select doc into d from public.tasks_sync where sync_key = p_sync_key;
  if not found or public.sync_guard(p_sync_key, d) is not null then return false; end if;
  update public.tasks_sync
     set doc = jsonb_set(doc, '{tasks}', (
           select jsonb_agg(case when t->>'id' = p_task_id
             then t || jsonb_build_object('done', true,
                                          'updatedAt', (extract(epoch from clock_timestamp()) * 1000)::bigint)
                    || case when p_sync_key like 'tk_agent_%' then '{"status":"done"}'::jsonb else '{}'::jsonb end
             else t end)
           from jsonb_array_elements(doc->'tasks') t)),
         updated_at = now()
   where sync_key = p_sync_key
     and exists (select 1 from jsonb_array_elements(doc->'tasks') t where t->>'id' = p_task_id);
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- A worker (the home PC's Claude runner, or the mini PC's local lane) claims a queued Agent task before
-- starting it. Atomic: the row lock + re-checked WHERE mean only one worker can win. p_lane: the lane the
-- worker serves ('claude' | 'local'). A task with no lane yet is claimable by either and gets stamped with
-- the claimer's lane.
create or replace function public.agent_claim_task(p_sync_key text, p_task_id text, p_worker text, p_lane text)
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare n int; d jsonb;
begin
  if p_sync_key is null or p_sync_key !~ '^tk_agent_[A-Za-z0-9_-]{13,}$' or p_lane not in ('claude', 'local')
     or p_task_id is null or length(p_task_id) > 80 then return false; end if;
  select doc into d from public.tasks_sync where sync_key = p_sync_key;
  if not found or public.sync_guard(p_sync_key, d) is not null then return false; end if;
  update public.tasks_sync
     set doc = jsonb_set(doc, '{tasks}', (
           select jsonb_agg(case when t->>'id' = p_task_id
             then t || jsonb_build_object('status', 'working', 'lane', p_lane,
                                          'claimedBy', left(p_worker, 60),
                                          'claimedAt', (extract(epoch from clock_timestamp()) * 1000)::bigint,
                                          'updatedAt', (extract(epoch from clock_timestamp()) * 1000)::bigint)
             else t end)
           from jsonb_array_elements(doc->'tasks') t)),
         updated_at = now()
   where sync_key = p_sync_key
     and exists (select 1 from jsonb_array_elements(doc->'tasks') t
                  where t->>'id' = p_task_id
                    and coalesce((t->>'done')::boolean, false) = false
                    and coalesce(t->>'status', 'queued') = 'queued'
                    and coalesce(t->>'lane', p_lane) = p_lane);
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- ───────────── live updates ─────────────
-- every write says "changed" on the list's channel (renderer/js/sync.js listens). No data goes with it: the
-- app syncs the normal way when it hears this. The table itself is not in the realtime publication, so no
-- row ever reaches a client that way.
create or replace function public.tasks_sync_broadcast()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  perform realtime.send('{}'::jsonb, 'changed', public.sync_topic_of(new.sync_key), false);
  return new;
end $$;
drop trigger if exists tasks_sync_changed on public.tasks_sync;
create trigger tasks_sync_changed after insert or update on public.tasks_sync
  for each row execute function public.tasks_sync_broadcast();

-- used_bytes per account, kept by every write whatever path it takes; the insert counts what is already there
insert into public.sync_accounts (account, used_bytes)
  select public.sync_account_of(sync_key), sum(public.sync_doc_size(doc)) from public.tasks_sync group by 1
  on conflict (account) do update set used_bytes = excluded.used_bytes;
drop trigger if exists tasks_sync_count_bytes on public.tasks_sync;
create trigger tasks_sync_count_bytes after insert or update or delete on public.tasks_sync
  for each row execute function public.tasks_sync_count_bytes();

-- ───────────── who may do what ─────────────
-- no policy and no table rights for the API roles: the anon key reaches lists only through the functions
drop policy if exists "sync read write" on public.tasks_sync;
revoke all on table public.tasks_sync from anon, authenticated;
revoke all on table public.app_secrets from anon, authenticated;

revoke all on function public.sync_topic_of(text) from public;
revoke all on function public.sync_is_moved(text) from public;
revoke execute on function public.sync_is_moved(text) from anon, authenticated;
revoke all on function public.sync_get(text, timestamptz) from public;
revoke all on function public.sync_put(text, jsonb, timestamptz) from public;
revoke all on function public.sync_set(text, jsonb) from public;
revoke all on function public.widget_complete_task(text, text) from public;
revoke all on function public.agent_claim_task(text, text, text, text) from public;
revoke all on function public.tasks_sync_broadcast() from public;
-- (new functions in public get execute for the API roles by default: take it back from the two helpers)
revoke execute on function public.tasks_sync_broadcast(), public.sync_topic_of(text) from anon, authenticated;
grant execute on function public.sync_get(text, timestamptz), public.sync_put(text, jsonb, timestamptz), public.sync_set(text, jsonb),
  public.widget_complete_task(text, text), public.agent_claim_task(text, text, text, text) to anon, authenticated, service_role;

revoke all on table public.sync_settings, public.sync_accounts, public.sync_new_accounts, public.sync_upload_tries from anon, authenticated;
revoke all on function public.sync_account_of(text), public.sync_doc_size(jsonb), public.sync_caller_ip_hash(),
  public.tasks_sync_count_bytes(), public.sync_guard(text, jsonb), public.sync_usage(text) from public;
revoke execute on function public.sync_account_of(text), public.sync_doc_size(jsonb), public.sync_caller_ip_hash(),
  public.tasks_sync_count_bytes(), public.sync_guard(text, jsonb) from anon, authenticated;
grant execute on function public.sync_usage(text) to anon, authenticated, service_role;

-- ───────────── photo attachments ─────────────
-- Photos attached to Agent tasks (renderer/js/agent-chat.js) and the mini PC's "I'm stuck" screenshots
-- (agent/qwen-browser.js) go in a public bucket, small images only. Uploads land in a folder named by a hash
-- of the agent key (tk_agent_att_<40 hex>), never the key itself: the addresses end up in task history.
-- The anon key alone can't use the bucket as free hosting: the name must be shaped like the app's, and there has to be
-- room (upload_limits below).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('agent-attachments', 'agent-attachments', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do nothing;
-- Room for uploads in this bucket and the next (supabase/migrations/20261229_storage_upload_room.sql). The storage server
-- asks a policy whether an upload may go ahead and then writes the file's row itself, so a policy can only look, not
-- keep a count: these checks read storage.objects and nothing else. The numbers are in the table, to change any time.
create table if not exists public.upload_limits (
  bucket          text primary key,
  folder_files    int    not null, -- files in one folder
  folder_bytes    bigint not null, -- and their size together
  folder_hour     int    not null, -- files one folder takes in an hour
  bucket_files    int    not null, -- everyone's together: files, size, files an hour
  bucket_bytes    bigint not null,
  bucket_hour     int    not null,
  new_folders_day int    not null  -- folders that got their first file in the last day
);
alter table public.upload_limits enable row level security;
revoke all on table public.upload_limits from anon, authenticated;
insert into public.upload_limits (bucket, folder_files, folder_bytes, folder_hour, bucket_files, bucket_bytes, bucket_hour, new_folders_day)
  values ('agent-attachments', 300, 100 * 1024 * 1024, 60, 20000, 1024 * 1024 * 1024, 300, 200),
         ('agent-files', 300, 100 * 1024 * 1024, 120, 20000, 1024 * 1024 * 1024, 400, 200)
  on conflict (bucket) do nothing;

-- is there room for one more file under this name? The file's own size isn't known here, so a limit on size is passed
-- by one file at most. A folder whose oldest file is under a day old gets half of what everyone shares, so a rush of
-- new folders can't use up the room of people who were already here.
create or replace function public.upload_room(p_bucket text, p_name text)
returns boolean
language plpgsql stable security definer
set search_path = public
as $$
declare
  l public.upload_limits;
  folder text := split_part(p_name, '/', 1);
  files int; bytes bigint; hour int; first timestamptz;
  share numeric := 1;
begin
  select * into l from public.upload_limits where bucket = p_bucket;
  if not found or coalesce(folder, '') = '' then return false; end if;
  -- the folder's own files, by the index on (bucket_id, name): from 'folder/' up to 'folder0', the character after '/'
  select count(*), coalesce(sum(case when o.metadata->>'size' ~ '^\d{1,15}$' then (o.metadata->>'size')::bigint end), 0), count(*) filter (where o.created_at > now() - interval '1 hour'), min(o.created_at)
    into files, bytes, hour, first
    from storage.objects o
    where o.bucket_id = p_bucket and o.name collate "C" >= folder || '/' and o.name collate "C" < folder || '0';
  if files >= l.folder_files or bytes >= l.folder_bytes or hour >= l.folder_hour then return false; end if;
  if first is null or first > now() - interval '1 day' then share := 0.5; end if;
  -- everyone's together; bucket_files keeps this a short read
  select count(*), coalesce(sum(case when o.metadata->>'size' ~ '^\d{1,15}$' then (o.metadata->>'size')::bigint end), 0), count(*) filter (where o.created_at > now() - interval '1 hour')
    into files, bytes, hour
    from storage.objects o where o.bucket_id = p_bucket;
  if files >= l.bucket_files * share or bytes >= l.bucket_bytes * share or hour >= l.bucket_hour * share then return false; end if;
  if first is null then
    select count(*) into files from (
      select 1 from storage.objects o where o.bucket_id = p_bucket
        group by split_part(o.name, '/', 1) having min(o.created_at) > now() - interval '1 day') x;
    if files >= l.new_folders_day then return false; end if;
  end if;
  return true;
end $$;
revoke all on function public.upload_room(text, text) from public, anon, authenticated;

-- a well-formed name in a 40-hex hashed folder, and room for it
create or replace function public.attachment_upload_allowed(p_name text)
returns boolean
language plpgsql stable security definer
set search_path = public
as $$
begin
  if p_name is null or p_name !~ '^tk_agent_att_[0-9a-f]{40}/[A-Za-z0-9_-]{1,64}\.(jpg|jpeg|png|webp)$' then return false; end if;
  return public.upload_room('agent-attachments', p_name);
end $$;
revoke all on function public.attachment_upload_allowed(text) from public;
grant execute on function public.attachment_upload_allowed(text) to anon, authenticated, service_role;
drop policy if exists "agent attachments: app can upload" on storage.objects;
create policy "agent attachments: app can upload" on storage.objects for insert to anon
  with check (bucket_id = 'agent-attachments' and public.attachment_upload_allowed(name));

-- ───────────── the local model's downloads ─────────────
-- Files the local model's browser downloaded on its own computer (a worksheet off Blackboard) reach the other
-- computers through this bucket (agent/worker-files.js), so no device has to reach the mini PC. Documents up to
-- 10 MB, in a folder named by a hash of the agent key (never the key). The bucket is public, so a file is served by
-- its exact address without any policy; everything else (adding, listing, removing) is allowed only to a request
-- that proves the agent key in an x-romulus-proof header (a hash of the key, never the key), and only for that key's own folder. Without the proof the
-- bucket lists nothing: a folder name was all it took to read or remove everything in it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('agent-files', 'agent-files', true, 10485760, array['application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.oasis.opendocument.text',
    'application/rtf', 'text/csv', 'text/plain', 'text/markdown', 'application/json', 'application/zip',
    'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/octet-stream'])
  on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- the request proves it holds the agent key without showing it (the storage server hands request headers to Postgres
-- as request.headers, like PostgREST does): the proof is sha256('romulus-files-v1|' || key) and the folder is the hash
-- of the proof (agent/worker-files.js proofFor, folderFor), so a request sees, adds to and removes from its own folder
-- only, and the key itself (what the lists are sealed under, end to end) never reaches the server or its logs
create or replace function public.agent_folder_proved(p_name text)
returns boolean
language plpgsql stable security definer
set search_path = public
as $$
declare k text;
begin
  begin k := (nullif(current_setting('request.headers', true), '')::json)->>'x-romulus-proof'; exception when others then k := null; end;
  if k is null or k !~ '^[0-9a-f]{64}$' then return false; end if;
  return split_part(coalesce(p_name, ''), '/', 1) = 'tk_agent_att_' || left(encode(sha256(convert_to(k, 'UTF8')), 'hex'), 40);
end $$;
revoke all on function public.agent_folder_proved(text) from public;
grant execute on function public.agent_folder_proved(text) to anon, authenticated, service_role;

-- A plain file name (no page that a browser would render from this address), and room for it.
create or replace function public.agent_file_upload_allowed(p_name text)
returns boolean
language plpgsql stable security definer
set search_path = public
as $$
begin
  if p_name is null or p_name !~ '^tk_agent_att_[0-9a-f]{40}/[A-Za-z0-9][A-Za-z0-9 ._()-]{0,119}$' then return false; end if;
  if p_name ~* '\.(html?|xhtml|svg|xml|js|mjs)$' then return false; end if;
  return public.upload_room('agent-files', p_name);
end $$;
revoke all on function public.agent_file_upload_allowed(text) from public;
grant execute on function public.agent_file_upload_allowed(text) to anon, authenticated, service_role;
drop policy if exists "agent files: app can upload" on storage.objects;
create policy "agent files: app can upload" on storage.objects for insert to anon
  with check (bucket_id = 'agent-files' and public.agent_folder_proved(name) and public.agent_file_upload_allowed(name));
drop policy if exists "agent files: app can see" on storage.objects;
create policy "agent files: app can see" on storage.objects for select to anon
  using (bucket_id = 'agent-files' and public.agent_folder_proved(name));
drop policy if exists "agent files: app can remove" on storage.objects;
create policy "agent files: app can remove" on storage.objects for delete to anon
  using (bucket_id = 'agent-files' and public.agent_folder_proved(name));

-- ───────────── photos and files on any task ─────────────
-- Encrypted on the device before they go up (renderer/js/task-files.js): the bucket holds only ciphertext under
-- random names, in a folder named by a hash of the key's id part ('acct_' + sync_account_of). Up to 10 MB a
-- file. A project of your own is yours alone, so the app may also remove files here directly; the shared Romulus
-- server does that through a function instead (supabase/migrations/20261109_task_files.sql).
insert into storage.buckets (id, name, public, file_size_limit)
  values ('task-files', 'task-files', true, 10485760)
  on conflict (id) do nothing;
drop policy if exists "task files: app can upload" on storage.objects;
create policy "task files: app can upload" on storage.objects for insert to anon
  with check (bucket_id = 'task-files' and (storage.foldername(name))[1] ~ '^acct_[0-9a-f]{64}$');
drop policy if exists "task files: app can see" on storage.objects;
create policy "task files: app can see" on storage.objects for select to anon
  using (bucket_id = 'task-files' and (storage.foldername(name))[1] ~ '^acct_[0-9a-f]{64}$');
drop policy if exists "task files: app can remove" on storage.objects;
create policy "task files: app can remove" on storage.objects for delete to anon
  using (bucket_id = 'task-files' and (storage.foldername(name))[1] ~ '^acct_[0-9a-f]{64}$');

-- ───────────── pairing codes (supabase/migrations/20261101_sync_pairing.sql) ─────────────
-- Pairing codes (renderer/js/pair.js). A device that already syncs shows a 12-character code (60 random
-- bits) and leaves its sync code here, sealed; the new device types the code and takes it. The code itself
-- never reaches the server: both devices stretch it (PBKDF2-SHA256, 600,000 rounds) into a lookup id and an
-- AES-256-GCM key, and only the id and the sealed sync code are stored. So the database, its logs and
-- whoever runs it can't open one, and a guess costs the stretching every time.
-- A code lasts 10 minutes and works once (the sealed text is wiped as it's handed out). Guesses and new
-- codes are limited per network, so a code can't be searched for from outside in the time it lives. The
-- device that made a code can see whether it was taken, and withdraw it, with a watch token only it has.
-- Everything is reached only through the functions below; the tables are closed to the API roles.

create table if not exists public.sync_pairs (
  id text primary key check (id ~ '^[0-9a-f]{64}$'),
  sealed text check (sealed is null or length(sealed) <= 8192),
  watch_hash text not null,
  created_at timestamptz not null default now(),
  taken_at timestamptz
);
alter table public.sync_pairs enable row level security;

create table if not exists public.sync_pair_tries (
  ip_hash text not null,
  kind text not null check (kind in ('put', 'take')),
  hour timestamptz not null,
  n int not null default 0,
  primary key (ip_hash, kind, hour)
);
alter table public.sync_pair_tries enable row level security;

revoke all on table public.sync_pairs, public.sync_pair_tries from anon, authenticated;

-- counts one more p_kind from the caller's network this hour; true while it's within p_max
create or replace function public.sync_pair_allow(p_kind text, p_max int)
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare cnt int;
begin
  delete from public.sync_pair_tries where hour < now() - interval '1 day';
  insert into public.sync_pair_tries as t (ip_hash, kind, hour, n)
    values (coalesce(public.sync_caller_ip_hash(), 'none'), p_kind, date_trunc('hour', now()), 1)
    on conflict (ip_hash, kind, hour) do update set n = t.n + 1
    returning n into cnt;
  return cnt <= p_max;
end $$;

-- a new code: null when it's stored, else why not ('bad' | 'rate' | 'busy')
create or replace function public.sync_pair_put(p_id text, p_sealed text, p_watch text)
returns text
language plpgsql security definer
set search_path = public
as $$
begin
  if p_id is null or p_id !~ '^[0-9a-f]{64}$' or p_watch is null or p_watch !~ '^[0-9a-f]{64}$'
     or p_sealed is null or length(p_sealed) > 8192 then return 'bad'; end if;
  if not public.sync_pair_allow('put', 20) then return 'rate'; end if;
  delete from public.sync_pairs where created_at < now() - interval '1 hour';
  if (select count(*) from public.sync_pairs where created_at > now() - interval '10 minutes') >= 5000 then return 'busy'; end if; -- each network makes at most 20 an hour
  insert into public.sync_pairs (id, sealed, watch_hash) values (p_id, p_sealed, encode(sha256(convert_to(p_watch, 'UTF8')), 'hex'))
    on conflict (id) do nothing;
  return case when found then null else 'bad' end;
end $$;

-- the new device takes a code: the sealed sync code once, while it's fresh; refused = 'rate' when this
-- network has guessed too often. A wrong, used or run-out code all look the same (nothing).
create or replace function public.sync_pair_take(p_id text)
returns table(sealed text, refused text)
language plpgsql security definer
set search_path = public
as $$
declare s text;
begin
  if p_id is null or p_id !~ '^[0-9a-f]{64}$' then return; end if;
  if not public.sync_pair_allow('take', 30) then return query select null::text, 'rate'::text; return; end if;
  select p.sealed into s from public.sync_pairs p
   where p.id = p_id and p.taken_at is null and p.sealed is not null and p.created_at > now() - interval '10 minutes'
   for update;
  if s is null then return; end if;
  update public.sync_pairs set sealed = null, taken_at = now() where id = p_id;
  return query select s, null::text;
end $$;

-- the device that made the code: 'waiting' | 'taken' | 'expired' | 'gone' (wrong watch token looks like gone)
create or replace function public.sync_pair_state(p_id text, p_watch text)
returns text
language plpgsql stable security definer
set search_path = public
as $$
declare r public.sync_pairs;
begin
  select * into r from public.sync_pairs
   where id = p_id and watch_hash = encode(sha256(convert_to(coalesce(p_watch, ''), 'UTF8')), 'hex');
  if not found then return 'gone'; end if;
  if r.taken_at is not null then return 'taken'; end if;
  if r.created_at <= now() - interval '10 minutes' then return 'expired'; end if;
  return 'waiting';
end $$;

-- the device that made the code withdraws it (hidden, closed, or a new one made)
create or replace function public.sync_pair_cancel(p_id text, p_watch text)
returns boolean
language plpgsql security definer
set search_path = public
as $$
begin
  delete from public.sync_pairs
   where id = p_id and watch_hash = encode(sha256(convert_to(coalesce(p_watch, ''), 'UTF8')), 'hex');
  return found;
end $$;

revoke all on function public.sync_pair_allow(text, int), public.sync_pair_put(text, text, text), public.sync_pair_take(text),
  public.sync_pair_state(text, text), public.sync_pair_cancel(text, text) from public;
revoke execute on function public.sync_pair_allow(text, int) from anon, authenticated;
grant execute on function public.sync_pair_put(text, text, text), public.sync_pair_take(text),
  public.sync_pair_state(text, text), public.sync_pair_cancel(text, text) to anon, authenticated, service_role;

-- The 6-digit pairing code (renderer/js/pair.js): the digits only name a slot two devices meet in. The new device
-- leaves a public key there, the first one asks its user, then leaves the sync settings sealed to that key.
create table if not exists public.sync_pair6 (
  id         text primary key,                     -- SHA-256 of 'romulus-pair6:' and the six digits
  watch_hash text not null,                        -- SHA-256 of a secret only the device that shows the code has
  pub        text,                                 -- the asking device's public key (a JWK)
  claim_hash text,                                 -- SHA-256 of a secret only the asking device has
  sealed     text,                                 -- the sync settings, sealed to pub
  created_at timestamptz not null default now(),
  taken_at   timestamptz
);
alter table public.sync_pair6 enable row level security;
revoke all on table public.sync_pair6 from anon, authenticated;

-- the device that shows the code. → null (open), 'taken' (those digits are in use: pick others), 'rate', 'busy', 'bad'
create or replace function public.sync_pair6_open(p_id text, p_watch text)
returns text
language plpgsql security definer
set search_path = public
as $$
begin
  if p_id is null or p_id !~ '^[0-9a-f]{64}$' or p_watch is null or p_watch !~ '^[0-9a-f]{64}$' then return 'bad'; end if;
  if not public.sync_pair_allow('put', 20) then return 'rate'; end if;
  delete from public.sync_pair6 where created_at < now() - interval '10 minutes';
  if (select count(*) from public.sync_pair6) >= 5000 then return 'busy'; end if;
  insert into public.sync_pair6 (id, watch_hash) values (p_id, encode(sha256(convert_to(p_watch, 'UTF8')), 'hex'))
    on conflict (id) do nothing;
  return case when found then null else 'taken' end;
end $$;

-- the device the digits were typed on leaves its public key. One request a slot. → 'ok', 'none', 'rate', 'bad'
create or replace function public.sync_pair6_join(p_id text, p_pub text, p_claim text)
returns text
language plpgsql security definer
set search_path = public
as $$
begin
  if p_id is null or p_id !~ '^[0-9a-f]{64}$' or p_claim is null or p_claim !~ '^[0-9a-f]{64}$'
     or p_pub is null or length(p_pub) > 600 then return 'bad'; end if;
  if not public.sync_pair_allow('take', 30) then return 'rate'; end if;
  update public.sync_pair6 set pub = p_pub, claim_hash = encode(sha256(convert_to(p_claim, 'UTF8')), 'hex')
   where id = p_id and pub is null and taken_at is null and created_at > now() - interval '10 minutes';
  return case when found then 'ok' else 'none' end;
end $$;

-- what the device that shows the code sees: {state: gone | expired | waiting | asked (with pub) | given | taken}
create or replace function public.sync_pair6_state(p_id text, p_watch text)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare r public.sync_pair6;
begin
  select * into r from public.sync_pair6
   where id = p_id and watch_hash = encode(sha256(convert_to(coalesce(p_watch, ''), 'UTF8')), 'hex');
  if not found then return jsonb_build_object('state', 'gone'); end if;
  if r.taken_at is not null then return jsonb_build_object('state', 'taken'); end if;
  if r.created_at <= now() - interval '10 minutes' then return jsonb_build_object('state', 'expired'); end if;
  if r.sealed is not null then return jsonb_build_object('state', 'given'); end if;
  if r.pub is not null then return jsonb_build_object('state', 'asked', 'pub', r.pub); end if;
  return jsonb_build_object('state', 'waiting');
end $$;

-- after a yes on the device that shows the code: the settings, sealed to the asking device's key
create or replace function public.sync_pair6_give(p_id text, p_watch text, p_sealed text)
returns boolean
language plpgsql security definer
set search_path = public
as $$
begin
  if p_sealed is null or length(p_sealed) > 8192 then return false; end if;
  update public.sync_pair6 set sealed = p_sealed
   where id = p_id and watch_hash = encode(sha256(convert_to(coalesce(p_watch, ''), 'UTF8')), 'hex')
     and pub is not null and sealed is null and taken_at is null and created_at > now() - interval '10 minutes';
  return found;
end $$;

-- the asking device collects them, once: {state: gone | waiting | ready (with sealed)}
create or replace function public.sync_pair6_fetch(p_id text, p_claim text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare r public.sync_pair6;
begin
  select * into r from public.sync_pair6
   where id = p_id and claim_hash = encode(sha256(convert_to(coalesce(p_claim, ''), 'UTF8')), 'hex') for update;
  if not found or r.taken_at is not null or r.created_at <= now() - interval '10 minutes' then return jsonb_build_object('state', 'gone'); end if;
  if r.sealed is null then return jsonb_build_object('state', 'waiting'); end if;
  update public.sync_pair6 set sealed = null, taken_at = now() where id = p_id;
  return jsonb_build_object('state', 'ready', 'sealed', r.sealed);
end $$;

-- the device that shows the code withdraws it, or says no to a request
create or replace function public.sync_pair6_cancel(p_id text, p_watch text)
returns boolean
language plpgsql security definer
set search_path = public
as $$
begin
  delete from public.sync_pair6
   where id = p_id and watch_hash = encode(sha256(convert_to(coalesce(p_watch, ''), 'UTF8')), 'hex');
  return found;
end $$;

revoke all on function public.sync_pair6_open(text, text), public.sync_pair6_join(text, text, text),
  public.sync_pair6_state(text, text), public.sync_pair6_give(text, text, text), public.sync_pair6_fetch(text, text),
  public.sync_pair6_cancel(text, text) from public;
grant execute on function public.sync_pair6_open(text, text), public.sync_pair6_join(text, text, text),
  public.sync_pair6_state(text, text), public.sync_pair6_give(text, text, text), public.sync_pair6_fetch(text, text),
  public.sync_pair6_cancel(text, text) to anon, authenticated, service_role;

-- ── phone notifications (migrations/20261125_push.sql) ──
-- Each phone's Firebase token and the replies typed into a notification, per account. The words are sealed on
-- the device, so only ciphertext is kept here. Sent by supabase/functions/push.

create table if not exists public.push_tokens (
  token      text primary key,
  account    text not null references public.sync_accounts(account) on delete cascade,
  platform   text not null default 'android',
  updated_at timestamptz not null default now()
);
create index if not exists push_tokens_account on public.push_tokens(account);
alter table public.push_tokens enable row level security;

create table if not exists public.push_replies (
  id         bigint generated always as identity primary key,
  account    text not null references public.sync_accounts(account) on delete cascade,
  env        jsonb not null,               -- {iv, ct}: the task id and the words, sealed on the phone
  created_at timestamptz not null default now()
);
create index if not exists push_replies_account on public.push_replies(account);
alter table public.push_replies enable row level security;

-- notifications sent today, per account
create table if not exists public.push_sent (
  account text primary key references public.sync_accounts(account) on delete cascade,
  day     date not null default current_date,
  n       int  not null default 0
);
alter table public.push_sent enable row level security;

-- the limits, in one place: phones per account, notifications per account a day, replies waiting, a sealed
-- message's size in characters
create or replace function public.push_limits()
returns table(tokens_per_account int, sends_per_account int, replies_waiting int, env_chars int)
language sql immutable
set search_path = ''
as $$ select 8, 300, 40, 8000 $$;

-- the account a row key belongs to, only when it has synced here (null otherwise)
create or replace function public.push_account(p_row_key text)
returns text
language plpgsql stable security definer
set search_path = public
as $$
declare a text;
begin
  if p_row_key is null or p_row_key !~ '^tk_[A-Za-z0-9_-]{13,}$' then return null; end if;
  a := public.sync_account_of(p_row_key);
  if not exists (select 1 from public.sync_accounts where account = a) then return null; end if;
  return a;
end $$;

create or replace function public.push_env_ok(p_env jsonb)
returns boolean
language sql immutable
set search_path = ''
as $$
  select p_env is not null and jsonb_typeof(p_env) = 'object'
     and jsonb_typeof(p_env->'iv') = 'string' and jsonb_typeof(p_env->'ct') = 'string'
     and length(p_env::text) <= (select env_chars from public.push_limits())
$$;

-- this phone wants the account's notifications. A token belongs to one account: registering it again moves it.
create or replace function public.push_register(p_row_key text, p_token text, p_platform text default 'android')
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare a text := public.push_account(p_row_key);
begin
  if a is null or p_token is null or length(p_token) < 20 or length(p_token) > 4096 then return false; end if;
  insert into public.push_tokens (token, account, platform, updated_at)
    values (p_token, a, case when p_platform = 'ios' then 'ios' else 'android' end, now())
    on conflict (token) do update set account = excluded.account, platform = excluded.platform, updated_at = now();
  -- the oldest go when an account has more phones than the limit
  delete from public.push_tokens where account = a and token not in (
    select token from public.push_tokens where account = a order by updated_at desc
     limit (select tokens_per_account from public.push_limits()));
  return true;
end $$;

-- notifications turned off on this phone
create or replace function public.push_unregister(p_row_key text, p_token text)
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare a text := public.push_account(p_row_key);
begin
  if a is null then return false; end if;
  delete from public.push_tokens where account = a and token = p_token;
  return found;
end $$;

-- a reply typed into a notification: 'ok', or why not ('no_account', 'bad', 'too_many')
create or replace function public.push_reply_put(p_row_key text, p_env jsonb)
returns text
language plpgsql security definer
set search_path = public
as $$
declare a text := public.push_account(p_row_key);
begin
  if a is null then return 'no_account'; end if;
  if not public.push_env_ok(p_env) then return 'bad'; end if;
  delete from public.push_replies where created_at < now() - interval '14 days';
  if (select count(*) from public.push_replies where account = a) >= (select replies_waiting from public.push_limits()) then return 'too_many'; end if;
  insert into public.push_replies (account, env) values (a, p_env);
  return 'ok';
end $$;

-- a device with the lists open takes the waiting replies, oldest first. Each goes to one device only.
create or replace function public.push_reply_take(p_row_key text)
returns setof jsonb
language plpgsql security definer
set search_path = public
as $$
declare a text := public.push_account(p_row_key);
begin
  if a is null then return; end if;
  return query
    with gone as (delete from public.push_replies where account = a returning id, env)
    select env from gone order by id;
end $$;

-- the push function is about to send one notification: the account's tokens, or none when it has sent its
-- share today (service role only)
create or replace function public.push_send_tokens(p_row_key text)
returns setof text
language plpgsql security definer
set search_path = public
as $$
declare
  a text := public.push_account(p_row_key);
  cnt int;
begin
  if a is null then return; end if;
  if not exists (select 1 from public.push_tokens where account = a) then return; end if;
  insert into public.push_sent (account) values (a) on conflict (account) do nothing;
  update public.push_sent set day = current_date, n = 0 where account = a and day <> current_date;
  select n into cnt from public.push_sent where account = a for update;
  if cnt >= (select sends_per_account from public.push_limits()) then return; end if;
  update public.push_sent set n = n + 1 where account = a;
  return query select token from public.push_tokens where account = a;
end $$;

-- a token Firebase says is gone (the app was removed): forget it (service role only)
create or replace function public.push_token_gone(p_token text)
returns void
language sql security definer
set search_path = public
as $$ delete from public.push_tokens where token = p_token $$;

revoke all on table public.push_tokens, public.push_replies, public.push_sent from public, anon, authenticated;
revoke all on function public.push_limits(), public.push_account(text), public.push_env_ok(jsonb),
  public.push_register(text, text, text), public.push_unregister(text, text), public.push_reply_put(text, jsonb),
  public.push_reply_take(text), public.push_send_tokens(text), public.push_token_gone(text) from public, anon, authenticated;
grant execute on function public.push_register(text, text, text), public.push_unregister(text, text),
  public.push_reply_put(text, jsonb), public.push_reply_take(text) to anon, authenticated, service_role;
grant execute on function public.push_send_tokens(text), public.push_token_gone(text) to service_role;

-- ── WhatsApp messages on their way to his computer (migrations/20261201_whatsapp.sql) ──
-- his messages arrive at the whatsapp function, which seals each one to his computer's public key
create table if not exists public.wa_hooks (
  hook        text primary key check (hook ~ '^[A-Za-z0-9_-]{20,64}$'),
  account     text not null unique references public.sync_accounts(account) on delete cascade,
  verify_hash text not null,
  take_hash   text not null,
  pubkey      text not null,
  created_at  timestamptz not null default now()
);
alter table public.wa_hooks enable row level security;

create table if not exists public.wa_inbox (
  id         bigint generated always as identity primary key,
  hook       text not null references public.wa_hooks(hook) on delete cascade,
  env        jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists wa_inbox_hook on public.wa_inbox(hook);
alter table public.wa_inbox enable row level security;

-- the limits, in one place: messages waiting per address, a sealed message's size in characters
create or replace function public.wa_limits()
returns table(waiting int, env_chars int)
language sql immutable
set search_path = ''
as $$ select 100, 12000 $$;

-- this computer takes the account's WhatsApp messages from now on. One address per account: registering
-- again replaces it (and drops what was waiting for the old one).
create or replace function public.wa_register(p_row_key text, p_hook text, p_verify_hash text, p_take_hash text, p_pubkey text)
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare a text := public.push_account(p_row_key);
begin
  if a is null or p_hook is null or p_hook !~ '^[A-Za-z0-9_-]{20,64}$' then return false; end if;
  if p_verify_hash !~ '^[0-9a-f]{64}$' or p_take_hash !~ '^[0-9a-f]{64}$' then return false; end if;
  if p_pubkey is null or p_pubkey !~ '^[A-Za-z0-9+/=]{80,100}$' then return false; end if;
  if exists (select 1 from public.wa_hooks where hook = p_hook and account <> a) then return false; end if;
  delete from public.wa_hooks where account = a and hook <> p_hook;
  insert into public.wa_hooks (hook, account, verify_hash, take_hash, pubkey)
    values (p_hook, a, p_verify_hash, p_take_hash, p_pubkey)
    on conflict (hook) do update set verify_hash = excluded.verify_hash, take_hash = excluded.take_hash, pubkey = excluded.pubkey;
  return true;
end $$;

-- WhatsApp disconnected on the computer
create or replace function public.wa_unregister(p_row_key text)
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare a text := public.push_account(p_row_key);
begin
  if a is null then return false; end if;
  delete from public.wa_hooks where account = a;
  return found;
end $$;

-- the computer takes its waiting messages, oldest first, showing the take token it made
create or replace function public.wa_take(p_hook text, p_take text)
returns setof jsonb
language plpgsql security definer
set search_path = public
as $$
begin
  if p_hook is null or p_take is null or not exists (
    select 1 from public.wa_hooks where hook = p_hook and take_hash = encode(sha256(convert_to(p_take, 'UTF8')), 'hex')
  ) then return; end if;
  return query
    with gone as (delete from public.wa_inbox where hook = p_hook returning id, env)
    select env from gone order by id;
end $$;

-- the whatsapp function: what it needs to check Meta's hello and to seal a message (service role only)
create or replace function public.wa_hook(p_hook text)
returns table(verify_hash text, pubkey text)
language sql stable security definer
set search_path = public
as $$ select verify_hash, pubkey from public.wa_hooks where hook = p_hook $$;

-- the whatsapp function: one sealed message in. False when the address is gone, the message is malformed or
-- too many are already waiting (service role only)
create or replace function public.wa_put(p_hook text, p_env jsonb)
returns boolean
language plpgsql security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.wa_hooks where hook = p_hook) then return false; end if;
  if p_env is null or jsonb_typeof(p_env) <> 'object' or jsonb_typeof(p_env->'epk') <> 'string'
     or jsonb_typeof(p_env->'iv') <> 'string' or jsonb_typeof(p_env->'ct') <> 'string'
     or length(p_env::text) > (select env_chars from public.wa_limits()) then return false; end if;
  delete from public.wa_inbox where created_at < now() - interval '3 days';
  if (select count(*) from public.wa_inbox where hook = p_hook) >= (select waiting from public.wa_limits()) then return false; end if;
  insert into public.wa_inbox (hook, env) values (p_hook, p_env);
  return true;
end $$;

revoke all on table public.wa_hooks, public.wa_inbox from public, anon, authenticated;
revoke all on function public.wa_limits(), public.wa_register(text, text, text, text, text), public.wa_unregister(text),
  public.wa_take(text, text), public.wa_hook(text), public.wa_put(text, jsonb) from public, anon, authenticated;
grant execute on function public.wa_register(text, text, text, text, text), public.wa_unregister(text),
  public.wa_take(text, text) to anon, authenticated, service_role;
grant execute on function public.wa_hook(text), public.wa_put(text, jsonb) to service_role;
