/* Which school site each of his classes is on. He takes classes at two schools, one on Blackboard and one
   on D2L, and the local model used to guess, so it went looking for a D2L class on Blackboard. The School
   list already knows: a calendar item remembers the feed it came from (t.site, renderer/js/wiring-school.js), and
   D2L items carry their link. Each class goes to the site most of its items came from, and the model is
   told plainly where each one is. No Electron here, so it can be tested on its own. */

// a site's address → 'Blackboard' | 'D2L' | null
function siteKind(host) {
  const h = String(host || '').toLowerCase();
  if (/blackboard/.test(h)) return 'Blackboard';
  if (/d2l|brightspace|desire2learn/.test(h)) return 'D2L';
  return null;
}
const hostOf = (s) => { const m = String(s || '').match(/https?:\/\/([^/\s"'<>)]+)/i); return m ? m[1].toLowerCase() : null; };

// School tasks → [{course, kind, host}], one per class whose site is known, sorted by course
function courseSites(tasks) {
  const votes = {}; // course → host → count
  for (const t of Array.isArray(tasks) ? tasks : []) {
    if (!t || t.ws !== 'school' || !t.tag) continue;
    const host = (t.site && siteKind(t.site) ? String(t.site).toLowerCase() : null) || (siteKind(hostOf(t.notes)) ? hostOf(t.notes) : null);
    if (!host) continue;
    const v = votes[t.tag] = votes[t.tag] || {};
    v[host] = (v[host] || 0) + 1;
  }
  return Object.keys(votes).sort().map((course) => {
    const host = Object.keys(votes[course]).sort((a, b) => votes[course][b] - votes[course][a])[0];
    return { course, kind: siteKind(host), host };
  });
}

// the model's section: the classes on each site, with the site's address
function show(list) {
  if (!list || !list.length) return '';
  const bySite = {};
  for (const c of list) (bySite[c.host] = bySite[c.host] || { kind: c.kind, courses: [] }).courses.push(c.course);
  return '\n\n## Where each of his classes is\n' +
    'He takes classes at more than one school. Each class is on exactly one site: go straight to that one, ' +
    'and never look for a class on the other site.\n' +
    Object.keys(bySite).map((h) => '- ' + bySite[h].kind + ' (https://' + h + '): ' + bySite[h].courses.join(', ')).join('\n');
}

// is the task about school? (coach tasks always are) Then the section comes with it
const SCHOOLISH = /\b(blackboard|d2l|brightspace|course|class(es)?|syllabus|quiz|homework|assignment|exam|midterm|final|discussion|module|lecture|professor|instructor|grade)\b/i;
function relevant(t, list, { coaching } = {}) {
  if (!list || !list.length) return false;
  if (coaching) return true;
  const text = [t && t.title, t && t.notes, t && t.tag, t && t.reply].filter(Boolean).join('\n');
  if (SCHOOLISH.test(text)) return true;
  const squash = text.toUpperCase().replace(/[\s-]+/g, '');
  return list.some((c) => squash.includes(c.course.toUpperCase().replace(/[\s-]+/g, '')));
}

/* About to ask him for what's on the class site ("I need the actual questions", "What exactly do you need?"):
   Holo4 did that four times without opening the class. The nudge sends it there first, once. visited: the
   hosts it reached this run. → the nudge, or null */
const ASKS_HIM = /\b(i need (more|the|you to (share|send|paste|give|provide|tell))|could you (please )?(share|provide|send|paste|give|tell)|can you (share|provide|send|paste)|what exactly|which (assignments?|class(es)?|courses?|quiz(zes)?|chapters?|topics?|modules?)|(i need to know|(could|can) you (please )?let me know)[^.?!\n]{0,40}\b(chapters?|topics?|modules?|units?|material|assignments?|questions|syllabus|exam|final|midterm|quiz)|more (details|info(rmation)?)( about)?)\b/i;
function lookFirst(note, { site, visited } = {}) {
  if (!ASKS_HIM.test(String(note || ''))) return null;
  const seen = [...(visited || [])];
  if (site ? seen.includes(site.host) : seen.some((h) => siteKind(h))) return null; // it did look
  return 'Before asking him: you haven\'t opened the class site in this run. ' +
    (site ? 'Open ' + site.kind + ' (https://' + site.host + '), go to the class, ' : 'Open the class on the site "Where each of his classes is" names, ') +
    'and find the assignment yourself: its page, its questions, the instructions and attached files. Ask him only for what really isn\'t there, and say where you looked.';
}

/* The companies' own sites, never a school's: with no school address to hand, Lupa put the site note's
   /d2l/home on d2l.com and landed on D2L's community sign-in. A school's own is d2l.<school>.edu,
   <school>.brightspace.com or <school>.blackboard.com, so only these exact hosts count. */
const VENDOR = /^(www\.|community\.|login\.community\.|documentation\.|help\.)?(d2l\.com|brightspace\.com|blackboard\.com|anthology\.com|desire2learn\.com)$/;
const isVendor = (host) => VENDOR.test(String(host || '').toLowerCase().replace(/\.$/, ''));

// his school sites: the ones his classes are on, and any course-site address in his preferences
function schoolHosts(list, prefs) {
  const hosts = (list || []).map((c) => c.host);
  for (const m of String(prefs || '').matchAll(/https?:\/\/([^/\s"'<>)]+)/gi)) hosts.push(m[1].toLowerCase());
  return [...new Set(hosts.filter((h) => siteKind(h) && !isVendor(h)))];
}

// it opened a course-site company's own page → where to go instead, or null
function wrongSite(host, known) {
  if (!isVendor(host)) return null;
  const kind = siteKind(host) || (/desire2learn/.test(host) ? 'D2L' : 'Blackboard');
  const his = (known || []).filter((h) => siteKind(h) === kind);
  return 'This is ' + host + ', the ' + kind + ' company\'s own site, not his school: he has no account here, so never sign in or ask him to. ' +
    (his.length ? 'His ' + kind + ' is ' + his.map((h) => 'https://' + h).join(' or ') + ': open that instead.'
      : 'His school\'s ' + kind + ' address is in his preferences; if it isn\'t there, answer "needs-you" and ask him for it.');
}

// a due date that has passed → what the model is told first (it spent whole runs on quizzes that had closed)
function pastDue(due, today) {
  if (!due || !today || due >= today) return null;
  const days = Math.round((new Date(today + 'T12:00') - new Date(due + 'T12:00')) / 864e5);
  return 'This was due ' + due + ' (' + days + ' day' + (days === 1 ? '' : 's') + ' ago). First check on its page whether it can still be done or submitted late. If it is closed, stop and say so right away (status "needs-you"), without doing the work.';
}

/* A quiz or homework page that says every attempt is used: he already turned it in. Holo4 went back and
   forth between a D2L quiz's Summary and Submissions pages for 25 steps on homework he had submitted two
   weeks before ("Allowed - 1, Completed - 1"; "Attempt 1 of 1 Written Nov 10, 2026 8:13 PM").
   text: what the page showed. → the nudge, or null */
function turnedIn(text) {
  const s = String(text || '');
  const sum = s.match(/Allowed\s*[-:]\s*(\d+)\s*,\s*Completed\s*[-:]\s*(\d+)/i);
  const att = s.match(/Attempt\s+(\d+)\s+of\s+(\d+)[\s\S]{0,40}?Written\s*:?\s*([A-Z][a-z]{2,8}\.? \d{1,2}, \d{4}(?: \d{1,2}:\d{2} ?[AP]M)?)/);
  const used = sum && +sum[1] > 0 && +sum[2] >= +sum[1] ? +sum[1] : att && att[1] === att[2] ? +att[2] : 0;
  if (!used) return null;
  return 'If this page is the item the task is about, it is already turned in: ' + (used === 1 ? 'its one attempt is' : 'all ' + used + ' attempts are') + ' used' +
    (att && att[1] === att[2] ? ' (written ' + att[3] + ')' : '') + ', and it can\'t be taken again. There is nothing left to do, so stop looking around. ' +
    'Answer "done" now: say it was already submitted, when if the page says, and what the grade shows.';
}

module.exports = { siteKind, courseSites, show, relevant, lookFirst, pastDue, isVendor, schoolHosts, wrongSite, turnedIn };
