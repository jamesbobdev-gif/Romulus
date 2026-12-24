-- Device passes, and a 6-digit pairing code.
--
-- Device passes (renderer/js/device-pass.js, devices.js). Until now the sync key was the only thing a device
-- needed, so taking a device off sync meant changing the key for every other device. Now each device also holds
-- a pass of its own: a random secret it sends with every request in the "x-romulus-pass" header, of which only
-- the SHA-256 is kept here. Remove cancels that one pass: the removed device is refused from then on and no
-- other device has to do anything.
--   * An account starts without passes being asked for (passes_on = false), so devices on an older version of
--     the app keep syncing. A device on a new version gives itself a pass in that time.
--   * The first Remove turns passes on for the account. From then on a request needs a live pass, and a new
--     pass can only be made by a device that has one (the device that shows the pairing code makes the new
--     device's pass). A device still on an older version stops syncing until it is updated and paired again.
--   * The server's own functions (the connector, school and calendar feeds) use the service key and are let
--     through, and so is anything that doesn't come through the API (the SQL editor, a scheduled job).
--
-- The 6-digit pairing code (renderer/js/pair.js). The device that shows the code opens a slot under the
-- SHA-256 of the six digits. The new device types them and leaves a public key in the slot. The first device
-- asks its user to allow it, seals the sync settings and a fresh pass to that public key, and leaves them in
-- the slot for the new device to take once. Six digits can be guessed, so they are never what protects
-- anything: the settings can only be opened with the new device's private key, each network gets 30 tries an
-- hour, a slot takes one request, lasts 10 minutes, and nothing is handed over without a yes on the first device.
--
-- Like 20261130_sync_forms_key.sql, the last block takes the live definition of four functions and adds one
-- line to each. Running the whole file twice changes nothing.
-- Paste it all in the SQL editor and press Run. Until then the app works as before: Remove changes the sync
-- key, and pairing uses the 12-character code.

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

-- ── the 6-digit pairing code ──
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

-- ── the pass check goes into the four functions that read or write a list ──
-- Each gets one line, put in front of a line it already has. A function that has the check is left alone; one
-- whose line can't be found stops the whole file, so nothing is half done. sync_get comes in two shapes (the
-- Romulus server's counts downloads, a project of one's own has the plain one from setup.sql): both are known.
do $$
declare
  x record;
  d text;
begin
  for x in
    select * from (values
      -- reading a row: a removed device is told so in words the app knows
      ('public.sync_get(text, timestamptz)',
       'select * into r from public.tasks_sync s where s.sync_key = p_sync_key;',
       'if not public.sync_pass_ok(p_sync_key) then raise exception ''device_removed'' using hint = ''this device was taken off sync''; end if;' || E'\n  '
         || 'select * into r from public.tasks_sync s where s.sync_key = p_sync_key;'),
      ('public.sync_get(text, timestamptz)',
       'where p_sync_key ~',
       'where public.sync_pass_need(p_sync_key) and p_sync_key ~'),
      -- both writes go through here: they answer false, as for any other refusal
      ('public.sync_guard(text, jsonb)',
       'select * into s from public.sync_settings where id;',
       'if not public.sync_pass_ok(p_sync_key) then return ''removed''; end if;' || E'\n  '
         || 'select * into s from public.sync_settings where id;'),
      -- the daily copies of a list
      ('public.sync_history_get(text, date)',
       'select h.doc into d from public.sync_history h',
       'if not public.sync_pass_ok(p_sync_key) then return null; end if;' || E'\n  '
         || 'select h.doc into d from public.sync_history h'),
      ('public.sync_history_days(text)',
       'where p_sync_key ~',
       'where public.sync_pass_ok(p_sync_key) and p_sync_key ~')
    ) as t(fn, anchor, put)
  loop
    if to_regprocedure(x.fn) is null then continue; end if; -- a project from before that function: nothing to guard
    d := pg_get_functiondef(to_regprocedure(x.fn));
    if position('sync_pass_' in d) > 0 or position(x.anchor in d) = 0 then continue; end if;
    execute overlay(d placing x.put from position(x.anchor in d) for length(x.anchor));
  end loop;
  for x in
    select p.oid::regprocedure::text as fn from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname in ('sync_get', 'sync_guard', 'sync_history_get', 'sync_history_days')
       and position('sync_pass_' in pg_get_functiondef(p.oid)) = 0
  loop
    raise exception 'device passes: the line to guard was not found in %', x.fn;
  end loop;
end $$;
