-- Message Romulus from WhatsApp (renderer/js/chat-apps.js, main/chat-apps.js, supabase/functions/whatsapp).
-- WhatsApp's Cloud API only delivers a message to a public web address, so unlike Telegram, Discord and Slack
-- (which the computer reads itself) his messages arrive at the `whatsapp` function on this project. What the
-- server holds, per account (push_account, as for notifications):
--   wa_hooks  one web address per account: its id (the ?h= in the address he gives Meta), the hashes of the
--             two tokens his computer made (one Meta shows to prove the address, one the computer shows to
--             take its messages), and the computer's public key
--   wa_inbox  messages waiting for his computer, each sealed to that public key by the function as it
--             arrives (ECDH P-256, AES-256-GCM: {epk, iv, ct}), so this table only ever holds ciphertext
-- Deleting the account removes its rows here with it. The tables are closed (row-level security, no policies).
-- Paste it all in the SQL editor and press Run (after 20261125_push.sql), then deploy the whatsapp function
-- with JWT verification off (Meta calls it without a key; the hook id in the address is the check).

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
