/* A Google list that comes a page at a time (calendar events): every page's items, joined.
   A busy calendar over a few months is more than one page of 250, and the Calendar tab and Home read up to three
   months at once, so stopping at the first page left the later weeks out. Up to four pages, like Outlook's reader
   in agent/calendars.js. */
'use strict';

// get(url) → the parsed answer ({items, nextPageToken}); url already has its query, so the token is added with &
async function googlePages(get, url, max = 4) {
  const items = [];
  for (let page = 0, next = ''; page < max; page++) {
    const r = await get(url + (next ? '&pageToken=' + encodeURIComponent(next) : ''));
    items.push(...((r && r.items) || []));
    next = r && r.nextPageToken;
    if (!next) break;
  }
  return items;
}

module.exports = { googlePages };
