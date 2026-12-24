const test = require('node:test');
const assert = require('node:assert');
const add = require('../agent/calendar-add');

test('cleanEvents keeps real days and times, and drops the rest', () => {
  const out = add.cleanEvents([
    { title: '  Dentist  ', date: '2026-12-08', time: '9:30', minutes: 45, where: 'Main St' },
    { title: 'Move day', date: '2026-12-11' },
    { title: 'No date' },
    { title: 'Bad day', date: '2026-02-30' },
    { title: '', date: '2026-12-09' },
    { title: 'Odd time', date: '2026-12-09', time: '25:00', minutes: 99999 }
  ]);
  assert.deepStrictEqual(out[0], { title: 'Dentist', date: '2026-12-08', time: '09:30', minutes: 45, where: 'Main St', details: null });
  assert.deepStrictEqual(out[1], { title: 'Move day', date: '2026-12-11', time: null, minutes: null, where: null, details: null });
  assert.strictEqual(out[2].title, 'Odd time');
  assert.strictEqual(out[2].time, null); // a time that can't be becomes all-day
  assert.strictEqual(out.length, 3);
  assert.strictEqual(add.cleanEvents(null), undefined);
  assert.strictEqual(add.cleanEvents([{ title: 'x' }]), undefined);
  assert.strictEqual(add.cleanEvents(Array.from({ length: 9 }, () => ({ title: 'a', date: '2026-12-08' }))).length, 5);
});

test('toEvent makes a timed or an all-day event', () => {
  const [timed, allDay] = add.cleanEvents([{ title: 'Late call', date: '2026-12-31', time: '23:30', minutes: 60, where: 'Home', details: 'Bring notes' },
    { title: 'Trip', date: '2026-12-31' }]);
  assert.deepStrictEqual(add.toEvent(timed, 'America/Chicago'), { summary: 'Late call', allDay: false, start: '2026-12-31T23:30:00',
    end: '2027-01-01T00:30:00', tz: 'America/Chicago', description: 'Where: Home\n\nBring notes' });
  assert.deepStrictEqual(add.toEvent(allDay), { summary: 'Trip', allDay: true, date: '2026-12-31', endDate: '2027-01-01', description: undefined });
});

test('addEvents puts each on the chosen calendar and says what happened', async () => {
  const put = [];
  const cal = { agentTarget: async () => 'acct|primary', putEvent: async (ref, id, ev) => { put.push([ref, id, ev.summary]); if (ev.summary === 'Fails') throw new Error('HTTP 403'); return 'ev1'; } };
  const r = await add.addEvents(cal, add.cleanEvents([{ title: 'Dentist', date: '2026-12-08', time: '15:00' }, { title: 'Fails', date: '2026-12-09' }]), 'UTC');
  assert.deepStrictEqual(put, [['acct|primary', null, 'Dentist'], ['acct|primary', null, 'Fails']]);
  assert.deepStrictEqual(r.map((x) => x.ok), [true, false]);
  const note = add.noteWith('Found a free slot.', r);
  assert.match(note, /^Found a free slot\.\n\nAdded to your calendar: Dentist \(Tue, Dec 8, 3:00 PM\)\. Couldn't add to your calendar: Fails \(Wed, Dec 9\): HTTP 403\.$/);
});

test('addEvents with no calendar it can write to adds nothing', async () => {
  const cal = { agentTarget: async () => null, putEvent: async () => { throw new Error('should not be called'); } };
  const r = await add.addEvents(cal, add.cleanEvents([{ title: 'Dentist', date: '2026-12-08' }]));
  assert.strictEqual(r[0].ok, false);
  assert.match(r[0].why, /Settings/);
});

test('saidAddedButDidnt catches a claim with no event', () => {
  assert.ok(add.saidAddedButDidnt({ note: 'I added the dentist to your calendar for Tuesday.' }));
  assert.ok(!add.saidAddedButDidnt({ note: 'I added the dentist to your calendar.', events: [{ title: 'Dentist', date: '2026-12-08' }] }));
  assert.ok(!add.saidAddedButDidnt({ note: 'Your calendar is free Tuesday.' }));
});
