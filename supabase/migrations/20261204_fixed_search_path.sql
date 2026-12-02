-- Four small helper functions had no fixed search_path (Supabase's security advisor flags this): pin it to
-- nothing, so a name inside them can never be resolved through a schema someone else controls. Their bodies
-- only use constants, built-in functions and fully named public.* objects, so nothing else changes.
-- Paste it all in the SQL editor and press Run.

alter function public.push_limits() set search_path = '';
alter function public.push_env_ok(jsonb) set search_path = '';
alter function public.wa_limits() set search_path = '';
alter function public.link_email_limits() set search_path = '';
