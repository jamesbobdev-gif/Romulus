-- The ':screen' side row next to the personal list (renderer/js/screen-time-view.js): the Screen time tab's record
-- of what he was doing on each device, a quarter of an hour at a time, as a kind and a short name. Like the
-- health totals, the app only ever writes it sealed with the personal list's key, so the database holds
-- nothing it can read.
-- Like 20261130_sync_forms_key.sql, this takes the live definition of every function that checks the
-- side-row names and adds 'screen' after the last name in it. Running it twice changes nothing.
-- ('asks' is looked for first: a database that got 20261211_sync_asks_key.sql before this one ends in it.)
-- Paste it all in the SQL editor and press Run. Until then each device keeps its screen time to itself.

do $$
declare
  f text;
  d text;
  last text;
begin
  foreach f in array array['public.sync_put(text,jsonb,timestamptz)', 'public.sync_set(text,jsonb)', 'public.sync_usage(text)'] loop
    if to_regprocedure(f) is null then continue; end if;
    d := pg_get_functiondef(to_regprocedure(f));
    if position('|screen))' in d) > 0 then continue; end if;
    foreach last in array array['asks', 'forms', 'review', 'learned', 'settings', 'kitchen', 'macros', 'health', 'devices'] loop
      if position('|' || last || '))' in d) > 0 then
        execute replace(d, '|' || last || '))', '|' || last || '|screen))');
        exit;
      end if;
    end loop;
  end loop;
end $$;
