-- What people did on the website, the last 30 days (site_counts, supabase/migrations/20261116_site_counts.sql).
-- Not public: this runs with the project's own key. Either
--   npx supabase db query --remote --yes --file supabase/site-counts.sql
-- or paste it in the SQL editor. First the totals per button, then each day.
select event, sum(n) as total
  from public.site_counts
 where day >= current_date - 30
 group by event
 order by total desc;

select day, event, n
  from public.site_counts
 where day >= current_date - 30
 order by day desc, n desc;

-- The posters (scripts/poster-qr.js): scans and downloads per poster, the most scanned first.
select split_part(event, ':', 2) as poster,
       sum(n) filter (where event like 'poster:%')   as scans,
       sum(n) filter (where event like 'posterdl:%') as downloads
  from public.site_counts
 where day >= current_date - 30 and (event like 'poster:%' or event like 'posterdl:%')
 group by 1
 order by scans desc nulls last;

-- The survey a poster's code opens (site/index.html): how many picked each answer, per poster. help-* is what
-- they want help with, now-* where their to-dos live now, try-* whether they'll try it, dev-* the device they'd use
-- it on; skip is closed without answering. Answers from before 2026-12-04 have no poster and show as "(none)".
select case when event like 'survey:%:%' then split_part(event, ':', 2) else '(none)' end as poster,
       case when event like 'survey:%:%' then split_part(event, ':', 3) else split_part(event, ':', 2) end as answer,
       sum(n) as total
  from public.site_counts
 where day >= current_date - 30 and event like 'survey:%'
 group by 1, 2
 order by 1, 2;

-- What people typed in the survey's write-in box ("Something else?"), newest first, with the poster scanned
-- (supabase/migrations/20261205_site_survey_notes.sql).
select day, poster, note
  from public.site_notes
 where day >= current_date - 30
 order by id desc;

-- Emails left in the survey, one comma list per list (supabase/migrations/20261206_site_testers.sql,
-- 20261207_site_iphone_waitlist.sql): play is the Google Play test (paste into the Play Console's tester list),
-- iphone is the waitlist to tell when the iPhone app is out.
select list, count(*) as people, string_agg(email, ',' order by id) as emails
  from public.site_testers
 group by list
 order by list;
