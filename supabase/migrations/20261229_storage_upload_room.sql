-- Room for uploads in the two Agent buckets (agent-attachments, agent-files), worked out from the files that are there.
-- Paste it all in the SQL editor and press Run. Running it twice changes nothing, and numbers changed in the table
-- stay. It goes after 20261120_attachment_upload_guard.sql and 20261103_review_final.sql if those are run again.
-- The storage server asks a policy whether an upload may go ahead and then writes the file's row itself, so a policy
-- can only look, not keep a count of its own: these checks read storage.objects and nothing else.
-- The policies stay as they are: they call the same two functions, and agent-files still asks for the folder's proof.
--
-- What one busy person needs: photos are shrunk on the device (about 70 KB each on the live server), so ten a day kept
-- the 30 days is 300 files and some 20 MB; the mini PC keeps its newest 100 downloads up, and puts up that many in one
-- go the first time. What everyone shares is set far above today's use (some 30 files, 2 MB). Raise a number here
-- when real use gets near it:  update public.upload_limits set bucket_hour = 600 where bucket = 'agent-attachments';
-- sync_upload_tries, the counter from before, is no longer used.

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

-- the same names as before, then the room
create or replace function public.attachment_upload_allowed(p_name text)
returns boolean
language plpgsql stable security definer
set search_path = public
as $$
begin
  if p_name is null or p_name !~ '^tk_agent_att_[0-9a-f]{40}/[A-Za-z0-9_-]{1,64}\.(jpg|jpeg|png|webp)$' then return false; end if;
  return public.upload_room('agent-attachments', p_name);
end $$;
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

revoke all on function public.upload_room(text, text) from public, anon, authenticated;
-- the upload policy runs as the caller, so the two checks are theirs to call (they say yes or no, nothing more)
revoke all on function public.attachment_upload_allowed(text), public.agent_file_upload_allowed(text) from public;
grant execute on function public.attachment_upload_allowed(text), public.agent_file_upload_allowed(text) to anon, authenticated, service_role;
