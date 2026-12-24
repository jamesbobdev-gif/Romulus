-- The ':asks' side row next to the agent list (agent/ask-relay.js): a question one of his computers leaves for the
-- local model on its own computer (his email, so no cloud AI has to read it), and the answer it writes back. Both
-- are encrypted before they leave the computer; entries go again within a quarter of an hour.
-- Like 20261209_sync_screen_key.sql, this takes the live definition of every function that checks the
-- side-row names and adds 'asks' after the last name in it. Running it twice changes nothing.
-- Paste it all in the SQL editor and press Run. Until then email is read the way it was before: by the local model
-- only where its address answers directly.

do $$
declare
  f text;
  d text;
  last text;
begin
  foreach f in array array['public.sync_put(text,jsonb,timestamptz)', 'public.sync_set(text,jsonb)', 'public.sync_usage(text)'] loop
    if to_regprocedure(f) is null then continue; end if;
    d := pg_get_functiondef(to_regprocedure(f));
    if position('|asks))' in d) > 0 then continue; end if;
    foreach last in array array['screen', 'forms', 'review', 'learned', 'settings', 'kitchen', 'macros', 'health', 'devices'] loop
      if position('|' || last || '))' in d) > 0 then
        execute replace(d, '|' || last || '))', '|' || last || '|asks))');
        exit;
      end if;
    end loop;
  end loop;
end $$;
