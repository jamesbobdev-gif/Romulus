/* The Calendar tab: day, week (three days on a phone) and month, with every connected calendar's events beside his
   tasks. Drag on the grid to make an event, drag an event to move it, pull its bottom edge to change its length,
   click one for its details (join a call, change it, delete it). Keys: T today, D day, W week, M month,
   J or the right arrow next, K or the left arrow back, N new event, Esc closes.
   Events come from cal-data.js; changes go through main/calendar-accounts.js. Tasks with a due date sit on their day,
   at their time when they have one, and dragging one changes its due date and time.
   One of the page scripts in renderer/js (they share one global scope); every top-level name starts with cv. */
'use strict';

const CV_HOUR = 48; // px per hour on the grid
const CV_SNAP = 15; // minutes
const CV_DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const cvState = { view: null, anchor: null, built: false, scrolled: '', events: [], pop: null, drag: null, err: '' };
const cvMid = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const cvAdd = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const cvPhone = () => typeof matchMedia === 'function' && matchMedia('(max-width:520px)').matches;
const cvTime = (d) => { const h = d.getHours(), m = d.getMinutes(); return (h % 12 || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + (h < 12 ? 'am' : 'pm'); };
const cvHm = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');

function cvViewNow() {
  if (!cvState.view) { let v = null; try { v = localStorage.getItem('tasks.calView'); } catch (e) {} cvState.view = v || (cvPhone() ? 'day' : 'week'); }
  if (cvPhone() && cvState.view === 'week') return '3day';
  if (!cvPhone() && cvState.view === '3day') return 'week';
  return cvState.view;
}
function cvSetView(v) { cvState.view = v; try { localStorage.setItem('tasks.calView', v); } catch (e) {} cvClosePop(); renderCal(); }
// the days on screen → {from, to, days: [Date]}
function cvRange() {
  const v = cvViewNow(), a = cvState.anchor;
  if (v === 'day') return { from: a, to: cvAdd(a, 1), days: [a] };
  if (v === '3day') return { from: a, to: cvAdd(a, 3), days: [a, cvAdd(a, 1), cvAdd(a, 2)] };
  if (v === 'week') { const s = cvAdd(a, -a.getDay()); return { from: s, to: cvAdd(s, 7), days: [0, 1, 2, 3, 4, 5, 6].map((i) => cvAdd(s, i)) }; }
  const first = new Date(a.getFullYear(), a.getMonth(), 1), s = cvAdd(first, -first.getDay());
  return { from: s, to: cvAdd(s, 42), days: Array.from({ length: 42 }, (_, i) => cvAdd(s, i)) };
}
function cvStep(n) {
  const v = cvViewNow(), a = cvState.anchor;
  cvState.anchor = v === 'month' ? new Date(a.getFullYear(), a.getMonth() + n, 1) : cvAdd(a, n * (v === 'day' ? 1 : v === '3day' ? 3 : 7));
  cvClosePop(); renderCal();
}
function cvToday() { cvState.anchor = cvMid(new Date()); cvState.scrolled = ''; cvClosePop(); renderCal(); }
// a task's date chip on the lists opens its day here
function calGoTo(day) { const p = String(day).split('-').map(Number); cvState.anchor = new Date(p[0], p[1] - 1, p[2]); cvState.scrolled = ''; switchTab('calendar'); }

/* ── the frame: sidebar (a small month, the calendars), the bar, the grid ── */
function cvBuild() {
  const root = $('calView'); root.innerHTML = '';
  const side = el('aside', 'cv-side'); side.id = 'cvSide';
  side.appendChild(el('div', 'cv-mini')).id = 'cvMini';
  side.appendChild(el('div', 'cv-cals')).id = 'cvCals';
  const main = el('div', 'cv-main');
  const bar = el('div', 'cv-bar');
  const today = el('button', 'cv-btn', 'Today'); today.title = 'Today (T)'; today.addEventListener('click', cvToday);
  const prev = el('button', 'cv-btn cv-arrow', '‹'); prev.title = 'Back (K)'; prev.setAttribute('aria-label', 'Back'); prev.addEventListener('click', () => cvStep(-1));
  const next = el('button', 'cv-btn cv-arrow', '›'); next.title = 'Next (J)'; next.setAttribute('aria-label', 'Next'); next.addEventListener('click', () => cvStep(1));
  const title = el('h2', 'cv-title'); title.id = 'cvTitle';
  const status = el('span', 'cv-status'); status.id = 'cvStatus';
  const seg = el('div', 'cv-seg'); seg.id = 'cvSeg';
  const calsBtn = el('button', 'cv-btn cv-cals-btn', 'Calendars'); calsBtn.addEventListener('click', () => document.body.classList.toggle('cv-side-open'));
  const add = el('button', 'cv-btn cv-new', '+ New'); add.title = 'New event (N)'; add.addEventListener('click', () => cvNewAt(null));
  [today, prev, next, title, status, el('span', 'cv-fill'), seg, calsBtn, add].forEach((n) => bar.appendChild(n));
  main.appendChild(bar);
  const body = el('div', 'cv-body'); body.id = 'cvBody'; main.appendChild(body);
  root.appendChild(side); root.appendChild(main);
  cvState.built = true;
}
function renderCal() {
  if (!cvState.anchor) cvState.anchor = cvMid(new Date());
  if (!cvState.built || !$('cvBody')) cvBuild();
  document.body.classList.add('cal-mode');
  const v = cvViewNow(), r = cvRange(), a = cvState.anchor;
  $('cvTitle').textContent = v === 'month' ? a.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    : v === 'day' ? a.toLocaleDateString('en-US', { weekday: cvPhone() ? 'short' : 'long', month: 'long', day: 'numeric' })
    : cvSpanTitle(r.days[0], r.days[r.days.length - 1]);
  const seg = $('cvSeg'); seg.innerHTML = '';
  [['day', 'Day', 'D'], [cvPhone() ? '3day' : 'week', cvPhone() ? '3 days' : 'Week', 'W'], ['month', 'Month', 'M']].forEach((x) => {
    const b = el('button', x[0] === v ? 'on' : '', x[1]); b.title = x[1] + ' (' + x[2] + ')'; b.addEventListener('click', () => cvSetView(x[0])); seg.appendChild(b);
  });
  cvMini(); cvCals();
  // what's held draws at once; a fresh read redraws when it lands
  const held = window.calData.eventsIn(r.from, r.to);
  cvState.events = held || cvState.events.filter((e) => { const t = calDTimes(e); return t.s < r.to && t.e > r.from; });
  cvDraw();
  if (!window.calData.covers(r.from, r.to)) {
    $('cvStatus').textContent = window.calData.canRead() ? 'Updating…' : '';
    const want = r.from.getTime() + '|' + v;
    window.calData.load(r.from, r.to).then((evs) => {
      const now = cvRange();
      if (state.activeTab !== 'calendar' || now.from.getTime() + '|' + cvViewNow() !== want) return;
      cvState.events = evs || []; cvState.err = ''; cvDraw(); cvCals();
    }).catch((e) => { cvState.err = e.message; cvDraw(); });
  }
}
function cvSpanTitle(s, e) {
  const m = (d) => d.toLocaleDateString('en-US', { month: 'short' });
  if (s.getMonth() === e.getMonth()) return s.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  return m(s) + ' – ' + m(e) + ' ' + e.getFullYear();
}
function cvDraw() {
  const st = $('cvStatus'), errs = window.calData.errors();
  st.textContent = cvState.err ? 'Could not read your calendars' : errs.length ? errs.length + (errs.length === 1 ? ' calendar' : ' calendars') + ' out of reach' : '';
  st.title = cvState.err || errs.join('\n');
  if (cvViewNow() === 'month') cvMonth(); else cvGrid();
}

// a to-do's last day: its end date when it runs over several days (date-pop.js), else its due date
function cvTaskEnd(t) { return t.dueEnd && t.dueEnd > t.due ? t.dueEnd : t.due; }
// put a to-do on another day; one that runs over several days keeps its length
function cvMoveTask(id, key) {
  const t = state.tasks.find((x) => x.id === id); if (!t || t.done || !t.due || t.due === key) return;
  if (t.dueEnd) t.dueEnd = calDKey(cvAdd(calDDay(t.dueEnd), Math.round((calDDay(key) - calDDay(t.due)) / 86400000)));
  t.due = key; touch();
}
// somewhere a held to-do can be dropped: dayAt(event) says which day
function cvDropZone(node, dayAt) {
  node.addEventListener('dragover', (e) => { if (!cvState.heldTask) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; node.classList.add('cv-drop'); });
  node.addEventListener('dragleave', (e) => { if (!node.contains(e.relatedTarget)) node.classList.remove('cv-drop'); });
  node.addEventListener('drop', (e) => { node.classList.remove('cv-drop'); const id = cvState.heldTask; cvState.heldTask = null; if (!id) return; e.preventDefault(); const k = dayAt(e); if (k) cvMoveTask(id, k); });
}
/* ── what goes on a day: events, and tasks with that due date ── */
function cvTasks(r) {
  const a = calDKey(r.from), b = calDKey(cvAdd(r.to, -1));
  const evs = cvState.events;
  return state.tasks.filter((t) => t && t.due && cvTaskEnd(t) >= a && t.due <= b && taskWs(t) !== 'agent' &&
    // a calendar event that also came in as a to-do: the event shows, not both
    !(/^cal-/.test(t.id) && evs.some((e) => e.title.toLowerCase() === String(t.title).toLowerCase() && calDKey(calDTimes(e).s) === t.due)));
}
function cvEvents() {
  const own = new Set(state.tasks.map((t) => t.googleEventId).filter(Boolean)); // a task's own copy on the calendar: the task shows instead
  return cvState.events.filter((e) => !own.has(e.id));
}
function cvCalOf(e) { const list = window.calData.calendars(); const i = list.findIndex((c) => c.ref === e.ref); return { cal: list[i], color: calDColor(list[i], i < 0 ? 0 : i) }; }

/* ── day, 3 days, week: the time grid ── */
function cvGrid() {
  const body = $('cvBody'), r = cvRange(), now = new Date(), todayK = calDKey(now);
  const keepTop = body.querySelector('.cv-scroll') ? body.querySelector('.cv-scroll').scrollTop : null;
  body.innerHTML = '';
  const n = r.days.length, cols = '56px repeat(' + n + ',minmax(0,1fr))';
  const heads = el('div', 'cv-heads'); heads.style.gridTemplateColumns = cols;
  heads.appendChild(el('div', 'cv-tz', Intl.DateTimeFormat().resolvedOptions().timeZone.split('/').pop().replace(/_/g, ' ')));
  r.days.forEach((d) => {
    const h = el('button', 'cv-head' + (calDKey(d) === todayK ? ' today' : '') + (d.getDay() === 0 || d.getDay() === 6 ? ' wkend' : ''));
    h.appendChild(el('span', 'cv-dow', CV_DOW[d.getDay()])); h.appendChild(el('span', 'cv-dnum', String(d.getDate())));
    h.title = 'Open this day'; h.addEventListener('click', () => { cvState.anchor = d; cvSetView('day'); });
    heads.appendChild(h);
  });
  body.appendChild(heads);
  // all day: events that span days run across, tasks with no time sit under them
  const allDay = el('div', 'cv-allday'); allDay.style.gridTemplateColumns = cols;
  allDay.appendChild(el('div', 'cv-allday-lab', 'all day'));
  const evs = cvEvents(), tasks = cvTasks(r);
  const lanes = []; // the rows already taken in each day column
  const place = (c0, c1) => { let row = 0; for (;; row++) { let free = true; for (let c = c0; c < c1; c++) if ((lanes[c] || [])[row]) free = false; if (free) break; } for (let c = c0; c < c1; c++) (lanes[c] = lanes[c] || [])[row] = 1; return row; };
  evs.filter((e) => e.allDay).forEach((e) => {
    const t = calDTimes(e), c0 = Math.max(0, Math.round((cvMid(t.s) - r.from) / 86400000)), c1 = Math.min(n, Math.round((cvMid(t.e) - r.from) / 86400000));
    if (c1 <= c0) return;
    const row = place(c0, c1), b = cvChip(e, true);
    b.style.gridColumn = (c0 + 2) + ' / ' + (c1 + 2); b.style.gridRow = String(row + 1);
    allDay.appendChild(b);
  });
  // tasks with no time, and ones that run over several days (those go across, like an event does)
  tasks.filter((t) => !t.dueTime || cvTaskEnd(t) > t.due).forEach((t) => {
    const c0 = Math.max(0, Math.round((calDDay(t.due) - r.from) / 86400000)), c1 = Math.min(n, Math.round((calDDay(cvTaskEnd(t)) - r.from) / 86400000) + 1);
    if (c1 <= c0) return;
    const row = place(c0, c1), b = cvTaskChip(t);
    b.style.gridColumn = (c0 + 2) + ' / ' + (c1 + 2); b.style.gridRow = String(row + 1);
    allDay.appendChild(b);
  });
  // drop a held to-do on a day's column of this row to move it there
  cvDropZone(allDay, (e) => { const box = allDay.getBoundingClientRect(), w = (box.width - 56) / n, c = Math.floor((e.clientX - box.left - 56) / w); return c >= 0 && c < n ? calDKey(r.days[c]) : null; });
  allDay.querySelector('.cv-allday-lab').style.gridRow = '1 / ' + (Math.max(1, ...lanes.map((l) => (l ? l.length : 0))) + 1);
  body.appendChild(allDay);
  // the hours
  const scroll = el('div', 'cv-scroll'), grid = el('div', 'cv-grid'); grid.style.gridTemplateColumns = cols; grid.style.height = (24 * CV_HOUR) + 'px';
  const hours = el('div', 'cv-hours');
  for (let h = 1; h < 24; h++) { const l = el('span', 'cv-hour', cvTime(new Date(2000, 0, 1, h)).replace(':00', '')); l.style.top = (h * CV_HOUR) + 'px'; hours.appendChild(l); }
  grid.appendChild(hours);
  r.days.forEach((d, i) => {
    const col = el('div', 'cv-col' + (calDKey(d) === todayK ? ' today' : '') + (d.getDay() === 0 || d.getDay() === 6 ? ' wkend' : ''));
    col.dataset.day = calDKey(d); col.dataset.i = i;
    const dayEnd = cvAdd(d, 1);
    const items = evs.filter((e) => !e.allDay).map((e) => { const t = calDTimes(e); return t.s < dayEnd && t.e > d ? { s: t.s < d ? d : t.s, e: t.e > dayEnd ? dayEnd : t.e, ev: e, cutTop: t.s < d, cutEnd: t.e > dayEnd } : null; }).filter(Boolean)
      .concat(tasks.filter((t) => t.dueTime && t.due === calDKey(d) && cvTaskEnd(t) === t.due).map((t) => { const x = calDTaskTimes(t); return { s: x.s, e: x.e, task: t }; }));
    calDLayout(items).forEach((x) => col.appendChild(cvBlock(x)));
    if (calDKey(d) === todayK) { const line = el('div', 'cv-now'); line.style.top = ((now - d) / 3600000 * CV_HOUR) + 'px'; col.appendChild(line); }
    col.addEventListener('pointerdown', cvColDown);
    grid.appendChild(col);
  });
  scroll.appendChild(grid); body.appendChild(scroll);
  cvFit();
  // open at the hour that matters: an hour before now today, else his first event, else 8 AM
  const key = cvViewNow() + calDKey(r.from);
  if (cvState.scrolled !== key || keepTop === null) {
    cvState.scrolled = key;
    const inView = r.days.some((d) => calDKey(d) === todayK);
    const firsts = evs.filter((e) => !e.allDay).map((e) => calDTimes(e).s).filter((s) => s >= r.from && s < r.to).map((s) => s.getHours());
    const h = inView ? Math.max(0, now.getHours() - 1.5) : firsts.length ? Math.max(0, Math.min(...firsts) - 0.5) : 7.5;
    requestAnimationFrame(() => { scroll.scrollTop = h * CV_HOUR; });
  } else scroll.scrollTop = keepTop;
}
// the hours fill the window down to its bottom edge, so the page itself never scrolls
function cvFit() {
  const sc = document.querySelector('#calView .cv-scroll') || document.querySelector('#calView .cv-month'); if (!sc || !sc.isConnected) return;
  const top = sc.getBoundingClientRect().top + window.scrollY;
  sc.style.height = Math.max(sc.classList.contains('cv-month') ? 420 : 320, window.innerHeight - top - (cvPhone() ? 96 : 24)) + 'px';
}
window.addEventListener('resize', () => { if (state.activeTab === 'calendar') cvFit(); });
function cvBlock(x) {
  const mins = (x.e - x.s) / 60000, top = (x.s.getHours() * 60 + x.s.getMinutes()) / 60 * CV_HOUR, h = Math.max(mins, 15) / 60 * CV_HOUR;
  const b = el('div', 'cv-ev' + (x.task ? ' task' + (x.task.done ? ' done' : '') : '') + (mins <= 30 ? ' short' : '') + (x.e < new Date() ? ' past' : ''));
  b.style.top = top + 'px'; b.style.height = Math.max(h - 2, 14) + 'px';
  const w = 100 / x.cols; b.style.left = 'calc(' + (x.col * w) + '% + 1px)'; b.style.width = 'calc(' + (x.col === x.cols - 1 ? w : w * 1.6) + '% - 4px)';
  if (x.col) b.style.zIndex = String(2 + x.col);
  if (x.task) {
    const t = x.task;
    const box = el('button', 'cv-check' + (t.done ? ' on' : '')); box.setAttribute('aria-label', t.done ? 'Mark as not done' : 'Mark as done');
    box.addEventListener('pointerdown', (e) => e.stopPropagation());
    box.addEventListener('click', (e) => { e.stopPropagation(); setDone(t, !t.done); touch(); });
    b.appendChild(box);
    b.appendChild(el('span', 'cv-ev-title', t.title));
    if (mins > 30) b.appendChild(el('span', 'cv-ev-time', cvTime(x.s)));
    b.title = t.title + ' · due ' + cvTime(x.s);
    b.dataset.task = t.id;
  } else {
    const e = x.ev, c = cvCalOf(e);
    b.style.setProperty('--c', c.color);
    if (e.invite && !/^(accepted|tentative)$/.test(e.invite.answer)) b.classList.add('unanswered');
    b.appendChild(el('span', 'cv-ev-title', e.title));
    const when = el('span', 'cv-ev-time', cvTime(x.s) + (mins > 30 ? ' – ' + cvTime(x.e) : ''));
    if (mins <= 30) b.firstChild.appendChild(el('span', 'cv-ev-time-inl', ' ' + cvTime(x.s))); else b.appendChild(when);
    if (mins >= 60 && e.where) b.appendChild(el('span', 'cv-ev-where', e.where));
    b.title = e.title + '\n' + cvTime(x.s) + ' – ' + cvTime(x.e) + (e.where ? '\n' + e.where : '');
    b.dataset.ev = e.ref + '|' + e.id;
    if (e.canEdit && !x.cutEnd) { const g = el('div', 'cv-grip'); b.appendChild(g); }
  }
  b._x = x;
  b.addEventListener('pointerdown', cvEvDown);
  return b;
}
function cvChip(e, wide) {
  const c = cvCalOf(e), b = el('button', 'cv-chip' + (wide ? ' wide' : ''));
  b.style.setProperty('--c', c.color);
  if (!e.allDay) { b.classList.add('timed'); b.appendChild(el('span', 'cv-chip-dot')); b.appendChild(el('span', 'cv-chip-time', cvTime(calDTimes(e).s))); }
  b.appendChild(el('span', 'cv-chip-title', e.title));
  b.title = e.title;
  b.addEventListener('click', (ev) => { ev.stopPropagation(); cvShowEvent(e, b); });
  return b;
}
function cvTaskChip(t) {
  const b = el('div', 'cv-chip task' + (t.done ? ' done' : '') + (!t.done && cvTaskEnd(t) < calDKey(new Date()) ? ' late' : ''));
  // pick it up and put it on another day (the month's days and the all-day row take it)
  if (!t.done) {
    b.draggable = true;
    b.addEventListener('dragstart', (e) => { cvState.heldTask = t.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.title); b.classList.add('cv-held'); cvClosePop(); });
    b.addEventListener('dragend', () => { cvState.heldTask = null; b.classList.remove('cv-held'); });
  }
  const box = el('button', 'cv-check' + (t.done ? ' on' : '')); box.setAttribute('aria-label', t.done ? 'Mark as not done' : 'Mark as done');
  box.addEventListener('click', (e) => { e.stopPropagation(); setDone(t, !t.done); touch(); });
  b.appendChild(box); b.appendChild(el('span', 'cv-chip-title', t.title));
  b.title = t.title + ' (task)';
  b.addEventListener('click', () => openTaskById(t.id));
  return b;
}

/* ── month ── */
function cvMonth() {
  const body = $('cvBody'), r = cvRange(), m = cvState.anchor.getMonth(), todayK = calDKey(new Date());
  body.innerHTML = '';
  const g = el('div', 'cv-month');
  CV_DOW.forEach((d) => g.appendChild(el('div', 'cv-mdow', d)));
  const evs = cvEvents(), tasks = cvTasks(r);
  r.days.forEach((d) => {
    const k = calDKey(d), dayEnd = cvAdd(d, 1);
    const cell = el('div', 'cv-mcell' + (d.getMonth() !== m ? ' other' : '') + (k === todayK ? ' today' : ''));
    const num = el('button', 'cv-mnum', String(d.getDate())); num.title = 'Open this day';
    num.addEventListener('click', (e) => { e.stopPropagation(); cvState.anchor = d; cvSetView('day'); });
    cell.appendChild(num);
    const items = evs.filter((e) => { const t = calDTimes(e); return t.s < dayEnd && t.e > d; }).sort((a, b) => Number(b.allDay) - Number(a.allDay) || calDTimes(a).s - calDTimes(b).s)
      .map((e) => cvChip(e)).concat(tasks.filter((t) => t.due <= k && cvTaskEnd(t) >= k).sort((a, b) => String(a.dueTime || '').localeCompare(String(b.dueTime || ''))).map(cvTaskChip));
    items.forEach((n) => cell.appendChild(n));
    cell._open = () => { cvState.anchor = d; cvSetView('day'); };
    cell.addEventListener('click', (e) => { if (e.target === cell) cvNewAt(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9), 60, cell); });
    cell.addEventListener('dblclick', (e) => { if (e.target === cell) { cvState.anchor = d; cvSetView('day'); } });
    cvDropZone(cell, () => k);
    g.appendChild(cell);
  });
  body.appendChild(g);
  if (!cvPhone()) cvFit();
  // each day keeps what fits; the rest fold into "+N more", which opens that day
  g.querySelectorAll('.cv-mcell').forEach((cell) => {
    const chips = [].slice.call(cell.querySelectorAll('.cv-chip'));
    if (cell.scrollHeight <= cell.clientHeight + 1) return;
    const more = el('button', 'cv-more'); more.addEventListener('click', (e) => { e.stopPropagation(); cell._open(); });
    cell.appendChild(more);
    let hid = 0;
    for (let i = chips.length - 1; i >= 0 && cell.scrollHeight > cell.clientHeight + 1; i--) { chips[i].remove(); hid++; more.textContent = '+' + hid + ' more'; }
  });
}

/* ── sidebar: a small month to jump with, and which calendars show ── */
function cvMini() {
  const box = $('cvMini'); if (!box) return;
  const a = cvState.anchor, first = new Date(a.getFullYear(), a.getMonth(), 1), s = cvAdd(first, -first.getDay()), r = cvRange();
  box.innerHTML = '';
  const head = el('div', 'cv-mini-head');
  head.appendChild(el('b', null, first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })));
  const p = el('button', 'cv-mini-nav', '‹'), n = el('button', 'cv-mini-nav', '›');
  p.setAttribute('aria-label', 'Last month'); n.setAttribute('aria-label', 'Next month');
  p.addEventListener('click', () => { cvState.anchor = new Date(a.getFullYear(), a.getMonth() - 1, Math.min(a.getDate(), 28)); renderCal(); });
  n.addEventListener('click', () => { cvState.anchor = new Date(a.getFullYear(), a.getMonth() + 1, Math.min(a.getDate(), 28)); renderCal(); });
  head.appendChild(p); head.appendChild(n); box.appendChild(head);
  const g = el('div', 'cv-mini-grid');
  'SMTWTFS'.split('').forEach((c) => g.appendChild(el('span', 'cv-mini-dow', c)));
  const todayK = calDKey(new Date());
  for (let i = 0; i < 42; i++) {
    const d = cvAdd(s, i), k = calDKey(d);
    const b = el('button', 'cv-mini-day' + (d.getMonth() !== first.getMonth() ? ' other' : '') + (k === todayK ? ' today' : '') + (cvViewNow() !== 'month' && d >= r.from && d < r.to ? ' in' : ''), String(d.getDate()));
    b.addEventListener('click', () => { cvState.anchor = d; cvClosePop(); document.body.classList.remove('cv-side-open'); renderCal(); });
    g.appendChild(b);
  }
  box.appendChild(g);
}
function cvCals() {
  const box = $('cvCals'); if (!box) return;
  box.innerHTML = '';
  const list = window.calData.calendars();
  if (window.calData.connected() === false || (!list.length && window.calData.connected() !== null)) {
    box.appendChild(el('p', 'cv-hint', 'Connect Google, Outlook, iCloud or any calendar link to see your events here.'));
    const b = el('button', 'cv-btn', 'Connect a calendar');
    b.addEventListener('click', () => openSettingsAt('calGroup', 'gcalSection'));
    box.appendChild(b); return;
  }
  let acct = '';
  list.forEach((c, i) => {
    if (c.account !== acct && list.length > 1 && c.ref !== 'phone') { acct = c.account; box.appendChild(el('div', 'cv-acct', c.account)); }
    const row = el('label', 'cv-cal');
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = c.shown !== false;
    cb.style.setProperty('--c', calDColor(c, i));
    cb.disabled = c.ref === 'phone';
    cb.addEventListener('change', () => { window.calData.setShown(c.ref, cb.checked); renderCal(); });
    row.appendChild(cb); row.appendChild(el('span', null, c.name));
    box.appendChild(row);
  });
}

/* ── dragging: on empty grid to make an event, on an event to move it, on its bottom edge to change its length ── */
function cvMinuteAt(col, y) { const r = col.getBoundingClientRect(); return Math.max(0, Math.min(24 * 60, Math.round((y - r.top) / CV_HOUR * 60 / CV_SNAP) * CV_SNAP)); }
function cvColAt(x, y) { const n = document.elementFromPoint(x, y); return n && n.closest ? n.closest('.cv-col') : null; }
function cvColDown(e) {
  if (e.button !== 0 || e.target.closest('.cv-ev')) return;
  if (cvState.pop) { cvClosePop(); return; }
  const col = e.currentTarget, start = cvMinuteAt(col, e.clientY - 6);
  const ghost = el('div', 'cv-ev ghost'); col.appendChild(ghost);
  const show = (a, b) => { ghost.style.top = (a / 60 * CV_HOUR) + 'px'; ghost.style.height = ((b - a) / 60 * CV_HOUR - 2) + 'px'; ghost.textContent = cvTime(new Date(2000, 0, 1, 0, a)) + ' – ' + cvTime(new Date(2000, 0, 1, 0, b)); };
  let a = start, b = start + 60, moved = false;
  show(a, b);
  const y0 = e.clientY;
  const move = (ev) => {
    if (Math.abs(ev.clientY - y0) < 5 && !moved) return;
    moved = true;
    const m = cvMinuteAt(col, ev.clientY);
    if (m >= start) { a = start; b = Math.max(start + CV_SNAP, m); } else { a = m; b = start + CV_SNAP; }
    show(a, b);
  };
  cvState.drag = true;
  const drop = () => { cvState.drag = false; document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', cancel); };
  const up = () => {
    drop();
    const d = calDDay(col.dataset.day);
    cvNewAt(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, a), b - a, ghost);
  };
  const cancel = () => { drop(); ghost.remove(); }; // a finger that turned into a scroll: nothing was asked for
  document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', cancel);
  e.preventDefault();
}
function cvEvDown(e) {
  if (e.button !== 0) return;
  e.stopPropagation();
  const b = e.currentTarget, x = b._x, ev = x.ev, t = x.task;
  const canMove = t ? !t.done : ev.canEdit && !x.cutTop && !x.cutEnd;
  const resize = !!e.target.closest('.cv-grip');
  const x0 = e.clientX, y0 = e.clientY, col0 = b.parentNode, top0 = parseFloat(b.style.top), h0 = parseFloat(b.style.height);
  let moved = false, dMin = 0, col = col0;
  const move = (m) => {
    if (!canMove) return;
    if (!moved && Math.abs(m.clientY - y0) < 5 && Math.abs(m.clientX - x0) < 5) return;
    if (!moved) { moved = true; b.classList.add('dragging'); cvClosePop(); }
    dMin = Math.round((m.clientY - y0) / CV_HOUR * 60 / CV_SNAP) * CV_SNAP;
    if (resize) { b.style.height = Math.max(CV_HOUR / 4 - 2, h0 + dMin / 60 * CV_HOUR) + 'px'; return; }
    const c = cvColAt(m.clientX, m.clientY); if (c && c !== col) { col = c; c.appendChild(b); }
    b.style.top = Math.max(0, top0 + dMin / 60 * CV_HOUR) + 'px';
    b.style.left = '1px'; b.style.width = 'calc(100% - 4px)';
  };
  cvState.drag = true;
  const drop = () => { cvState.drag = false; document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', cancel); };
  const cancel = () => { drop(); if (moved) cvDraw(); }; // a finger that turned into a scroll: put the block back
  const up = () => {
    drop();
    if (!moved) { if (t) openTaskById(t.id); else cvShowEvent(ev, b); return; }
    const days = Math.round((calDDay(col.dataset.day) - calDDay(col0.dataset.day)) / 86400000);
    const s = new Date(x.s.getFullYear(), x.s.getMonth(), x.s.getDate() + (resize ? 0 : days), x.s.getHours(), x.s.getMinutes() + (resize ? 0 : dMin));
    const en = resize ? new Date(Math.max(x.s.getTime() + CV_SNAP * 60000, x.e.getTime() + dMin * 60000)) : new Date(s.getTime() + (x.e - x.s));
    if (t) {
      t.due = calDKey(s); t.dueTime = cvHm(s);
      // one with an end time of its own (date-pop.js) keeps it in step; otherwise a resize is remembered as its length
      if (t.dueEndTime && calDKey(en) === t.due) { t.dueEnd = t.due; t.dueEndTime = cvHm(en); delete t.minutes; }
      else { delete t.dueEnd; delete t.dueEndTime; if (resize || t.minutes) t.minutes = Math.round((en - s) / 60000); }
      touch(); return;
    }
    cvMoveEvent(ev, s, en);
  };
  document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', cancel);
  e.preventDefault();
}
async function cvMoveEvent(ev, s, en) {
  const was = { start: ev.start, end: ev.end };
  ev.start = s.toISOString(); ev.end = en.toISOString(); cvDraw();
  const r = await window.desktop.calEditEvent(ev.ref, ev.id, { when: { allDay: false, start: ev.start, end: ev.end } }).catch((e) => ({ ok: false, why: e.message }));
  if (!r || !r.ok) { Object.assign(ev, was); cvDraw(); cvToast('Could not move it: ' + ((r && r.why) || 'no answer')); return; }
  window.calData.changed();
}

/* ── popovers: an event's details, and making or changing one ── */
// keep: the new event's outline the next card points at
function cvClosePop(keep) { if (cvState.pop) { cvState.pop.remove(); cvState.pop = null; } document.querySelectorAll('.cv-ev.ghost').forEach((g) => { if (g !== keep) g.remove(); }); }
function cvPopAt(node, card) {
  cvClosePop(node);
  const pop = el('div', 'cv-pop'); pop.appendChild(card);
  pop.addEventListener('pointerdown', (e) => e.stopPropagation());
  document.body.appendChild(pop); cvState.pop = pop;
  const r = node && node.getBoundingClientRect ? node.getBoundingClientRect() : { left: innerWidth / 2 - 160, right: innerWidth / 2 + 160, top: 120, bottom: 120 };
  const w = pop.offsetWidth, h = pop.offsetHeight;
  if (cvPhone()) { pop.classList.add('sheet'); return pop; }
  let x = r.right + 8; if (x + w > innerWidth - 8) x = r.left - w - 8; if (x < 8) x = Math.max(8, Math.min(innerWidth - w - 8, r.left));
  let y = Math.max(8, Math.min(innerHeight - h - 8, r.top));
  pop.style.left = x + 'px'; pop.style.top = y + 'px';
  return pop;
}
document.addEventListener('pointerdown', (e) => { if (cvState.pop && !cvState.pop.contains(e.target) && !e.target.closest('.cv-ev,.cv-chip,.cv-col,.cv-mcell')) cvClosePop(); });
function cvWhenText(e) {
  const t = calDTimes(e), day = (d) => d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  if (e.allDay) { const last = cvAdd(t.e, -1); return calDKey(last) === calDKey(t.s) ? day(t.s) + ' · all day' : day(t.s) + ' – ' + day(last); }
  return day(t.s) + ' · ' + cvTime(t.s) + ' – ' + (calDKey(t.e) === calDKey(t.s) ? cvTime(t.e) : day(t.e) + ' ' + cvTime(t.e));
}
function cvShowEvent(e, node) {
  const c = cvCalOf(e), card = el('div', 'cv-card');
  card.style.setProperty('--c', c.color);
  const h = el('div', 'cv-card-head'); h.appendChild(el('span', 'cv-swatch')); h.appendChild(el('h3', null, e.title)); card.appendChild(h);
  card.appendChild(el('div', 'cv-card-when', cvWhenText(e)));
  const join = calDJoin(e);
  if (join) { const j = el('a', 'cv-join', 'Join ' + calDJoinName(join)); j.href = join; j.target = '_blank'; j.rel = 'noopener'; card.appendChild(j); }
  if (e.where && e.where !== join) card.appendChild(el('div', 'cv-card-row cv-where', e.where));
  if (e.invite) card.appendChild(el('div', 'cv-card-row', 'Invited by ' + (e.invite.from || 'someone') + (e.invite.answer === 'accepted' ? ' · you said yes' : e.invite.answer === 'tentative' ? ' · you said maybe' : ' · not answered yet')));
  if (e.notes) { const n = el('div', 'cv-card-notes', e.notes.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 800)); card.appendChild(n); }
  if (c.cal) card.appendChild(el('div', 'cv-card-cal', c.cal.name));
  const acts = el('div', 'cv-card-acts');
  if (e.canEdit && window.desktop && window.desktop.calEditEvent) {
    const ed = el('button', 'cv-btn', 'Edit'); ed.addEventListener('click', () => cvCompose({ ev: e }, node)); acts.appendChild(ed);
    const del = el('button', 'cv-btn danger', 'Delete');
    del.addEventListener('click', async () => {
      if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = e.recurring ? 'Delete this one?' : 'Delete it?'; return; }
      del.disabled = true;
      const r = await window.desktop.calDeleteEvent(e.ref, e.id).catch((x) => ({ ok: false, why: x.message }));
      if (!r || !r.ok) { cvToast('Could not delete it: ' + ((r && r.why) || 'no answer')); del.disabled = false; return; }
      cvState.events = cvState.events.filter((x) => x !== e); cvClosePop(); cvDraw(); window.calData.changed();
    });
    acts.appendChild(del);
  }
  const task = el('button', 'cv-btn', 'Make a task'); task.title = 'Put a to-do on this day';
  task.addEventListener('click', () => { const t = calDTimes(e); cvAddTask(e.title, t.s, !e.allDay); cvClosePop(); });
  acts.appendChild(task);
  if (e.open && /^https:\/\//.test(e.open)) { const o = el('a', 'cv-btn', 'Open'); o.href = e.open; o.target = '_blank'; o.rel = 'noopener'; o.title = 'Open in ' + (/google/.test(e.open) ? 'Google Calendar' : 'Outlook'); acts.appendChild(o); }
  card.appendChild(acts);
  cvPopAt(node, card);
}
function cvAddTask(title, at, timed) {
  const t = { id: uid(), title: String(title || '').trim() || 'New task', done: false, due: calDKey(at), dueTime: timed ? cvHm(at) : null, tag: null, ws: 'personal', subs: [], googleEventId: null, created: Date.now() };
  state.tasks.push(t); buzz('add'); touch();
  cvToast('Added to your tasks');
}
// a new event at a time (null: the next half hour on the day in view), or a change to one: {ev}
function cvNewAt(at, minutes, node) {
  if (!at) { const n = new Date(), d = cvState.anchor; at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), n.getHours(), n.getMinutes() < 30 ? 30 : 60); }
  cvCompose({ at, minutes: minutes || 60 }, node);
}
function cvCompose(o, node) {
  const e = o.ev, t = e ? calDTimes(e) : { s: o.at, e: new Date(o.at.getTime() + (o.minutes || 60) * 60000) };
  const writable = window.calData.calendars().filter((c) => c.canWrite);
  const card = el('form', 'cv-card cv-compose');
  const title = el('input', 'cv-in cv-in-title'); title.placeholder = e ? 'Title' : 'Event title, or “Lunch with Sam tomorrow 1pm”'; title.value = e ? e.title : ''; title.autocomplete = 'off';
  card.appendChild(title);
  const row = el('div', 'cv-when-row');
  const date = el('input', 'cv-in'); date.type = 'date'; date.value = calDKey(t.s);
  const s = el('input', 'cv-in'); s.type = 'time'; s.step = 900; s.value = cvHm(t.s);
  const en = el('input', 'cv-in'); en.type = 'time'; en.step = 900; en.value = cvHm(t.e);
  const allWrap = el('label', 'cv-allday-chk'); const all = el('input'); all.type = 'checkbox'; all.checked = !!(e && e.allDay); allWrap.appendChild(all); allWrap.appendChild(document.createTextNode(' All day'));
  const sync = () => { s.hidden = en.hidden = all.checked; dash.hidden = all.checked; };
  const dash = el('span', 'cv-dash', '–');
  [date, s, dash, en, allWrap].forEach((n) => row.appendChild(n));
  all.addEventListener('change', sync); sync();
  s.addEventListener('change', () => { const len = (t.e - t.s) / 60000, p = s.value.split(':').map(Number), m = p[0] * 60 + p[1] + len; if (m < 24 * 60) en.value = String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); });
  card.appendChild(row);
  const where = el('input', 'cv-in'); where.placeholder = 'Where, or a call link'; where.value = e ? e.where || '' : ''; card.appendChild(where);
  const details = el('textarea', 'cv-in'); details.placeholder = 'Details'; details.rows = 2; details.value = e ? String(e.notes || '').replace(/<[^>]+>/g, ' ') : '';
  if (e && /<[a-z][\s\S]*>/i.test(e.notes || '')) details.dataset.html = '1'; // formatted notes are left as they are unless he types here
  card.appendChild(details);
  let calSel = null;
  if (!e && writable.length) {
    calSel = el('select', 'cv-in');
    let def = null; try { def = localStorage.getItem('tasks.calAddTo'); } catch (x) {}
    writable.forEach((c) => { const op = el('option', null, c.name + (writable.filter((x) => x.name === c.name).length > 1 ? ' (' + c.account + ')' : '')); op.value = c.ref; if (c.ref === def || (!def && c.primary)) op.selected = true; calSel.appendChild(op); });
    card.appendChild(calSel);
  }
  const err = el('div', 'cv-err'); card.appendChild(err);
  const acts = el('div', 'cv-card-acts');
  const canEvent = e ? !!e.canEdit : writable.length > 0 && window.calData.canWrite();
  const save = el('button', 'cv-btn primary', e ? 'Save' : 'Add event'); save.type = 'submit';
  const asTask = el('button', 'cv-btn', 'Add as a task'); asTask.type = 'button';
  const cancel = el('button', 'cv-btn', 'Cancel'); cancel.type = 'button'; cancel.addEventListener('click', cvClosePop);
  if (canEvent) acts.appendChild(save);
  if (!e) acts.appendChild(asTask);
  acts.appendChild(cancel);
  card.appendChild(acts);
  if (!canEvent && !e) card.appendChild(el('p', 'cv-hint', window.calData.connected() ? 'None of your calendars can take new events from here.' : 'Connect a calendar in Settings to add events. Until then it goes on your tasks.'));
  // the boxes as an event being changed opened with: its day and hours go back only when he changed them
  const was = { date: date.value, s: s.value, en: en.value, all: all.checked, details: details.value };
  // what he typed, with any day and time in the words taking over the boxes (a new event only: one being
  // changed keeps its title as it is, "Friday planning" is its name and not a day to move it to)
  const read = () => {
    const base = calDDay(date.value || calDKey(t.s));
    const w = e ? { title: title.value.trim(), date: base, time: null } : calWords(title.value, new Date(), base);
    const day = w.date || base;
    if (all.checked && !w.time) return { title: w.title || title.value.trim(), allDay: true, s: day };
    let from, to;
    if (w.time) { from = new Date(day.getFullYear(), day.getMonth(), day.getDate(), w.time.h, w.time.m); to = new Date(from.getTime() + w.minutes * 60000); }
    else {
      const a = s.value.split(':').map(Number), b = en.value.split(':').map(Number);
      from = new Date(day.getFullYear(), day.getMonth(), day.getDate(), a[0], a[1]); to = new Date(day.getFullYear(), day.getMonth(), day.getDate(), b[0], b[1]);
      if (to <= from) to = new Date(to.getTime() + 86400000);
    }
    return { title: w.title || title.value.trim(), allDay: false, s: from, e: to };
  };
  asTask.addEventListener('click', () => { const r = read(); if (!r.title) { title.focus(); return; } cvAddTask(r.title, r.s, !r.allDay); cvClosePop(); });
  card.addEventListener('submit', async (x) => {
    x.preventDefault();
    if (!canEvent) { asTask.click(); return; }
    const r = read(); if (!r.title) { title.focus(); return; }
    const when = r.allDay ? { allDay: true, date: calDKey(r.s), endDate: calDKey(cvAdd(r.s, 1)) } : { allDay: false, start: r.s.toISOString(), end: r.e.toISOString() };
    save.disabled = true; save.textContent = 'Saving…'; err.textContent = '';
    let res;
    try {
      if (e) {
        const ch = { title: r.title, where: where.value.trim() };
        if (all.checked !== was.all || s.value !== was.s || en.value !== was.en) ch.when = when;
        else if (date.value !== was.date) {
          // only the day changed: it keeps its length, however many days that is
          const days = Math.round((calDDay(date.value) - calDDay(was.date)) / 86400000);
          ch.when = r.allDay ? { allDay: true, date: calDKey(cvAdd(t.s, days)), endDate: calDKey(cvAdd(t.e, days)) }
            : { allDay: false, start: r.s.toISOString(), end: new Date(r.s.getTime() + (t.e - t.s)).toISOString() };
        }
        if (!(details.dataset.html && details.value === was.details)) ch.details = details.value;
        res = await window.desktop.calEditEvent(e.ref, e.id, ch);
      } else {
        if (calSel) try { localStorage.setItem('tasks.calAddTo', calSel.value); } catch (z) {}
        res = await window.desktop.calAddEvent(calSel ? calSel.value : null, Object.assign({ title: r.title, where: where.value.trim(), details: details.value }, when.allDay ? { allDay: true, date: when.date, endDate: when.endDate } : when));
      }
    } catch (z) { res = { ok: false, why: z.message }; }
    if (!res || !res.ok) { err.textContent = (res && res.why) || 'That did not go through.'; save.disabled = false; save.textContent = e ? 'Save' : 'Add event'; return; }
    buzz('add'); cvClosePop();
    window.calData.changed();
    const rg = cvRange();
    window.calData.load(rg.from, rg.to, true).then((evs) => { cvState.events = evs; if (state.activeTab === 'calendar') cvDraw(); }).catch(() => {});
  });
  title.addEventListener('keydown', (x) => { if (x.key === 'Escape') cvClosePop(); });
  cvPopAt(node, card);
  setTimeout(() => title.focus(), 0);
}
function cvToast(text) {
  if (typeof voiceToast === 'function') { voiceToast(text); return; }
  const n = el('div', 'cv-toast', text); document.body.appendChild(n); setTimeout(() => n.remove(), 3500);
}

/* ── keys, and keeping it current ── */
document.addEventListener('keydown', (e) => {
  if (state.activeTab !== 'calendar' || e.ctrlKey || e.metaKey || e.altKey) return;
  const a = e.target && e.target.tagName ? e.target : document.activeElement;
  if (e.key === 'Escape') { if (cvState.pop) { cvClosePop(); e.preventDefault(); } return; }
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable)) return;
  if (document.body.classList.contains('settings-open')) return;
  const k = e.key.toLowerCase();
  const go = { t: cvToday, d: () => cvSetView('day'), w: () => cvSetView(cvPhone() ? '3day' : 'week'), m: () => cvSetView('month'),
    j: () => cvStep(1), k: () => cvStep(-1), arrowright: () => cvStep(1), arrowleft: () => cvStep(-1), n: () => cvNewAt(null), c: () => cvNewAt(null) }[k];
  if (go) { e.preventDefault(); go(); }
});
setInterval(() => { // the red line moves, and events changed elsewhere come in
  if (state.activeTab !== 'calendar' || document.hidden || cvState.drag) return;
  if (cvState.pop) return;
  renderCal();
}, 60 * 1000);
if (window.calData) window.calData.onChange(() => { if (state.activeTab === 'calendar' && !cvState.pop) { const r = cvRange(), h = window.calData.eventsIn(r.from, r.to); if (h) { cvState.events = h; cvDraw(); } } });
