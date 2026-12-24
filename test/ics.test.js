// Reading .ics files (agent/ics.js): time zones, lengths and quoted names; and the phone's copy of the same reader.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { parseIcs } = require('../agent/ics');

// the phone's copy (mobile/cal-phone.js), taken out of the page script it lives in
const src = fs.readFileSync(path.join(__dirname, '..', 'mobile', 'cal-phone.js'), 'utf8');
const phone = new Function(src.slice(src.indexOf('  function parseIcs('), src.indexOf('  function tagFor(')) + 'return parseIcs;')();

const ev = (...lines) => 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:1\r\nSUMMARY:Call\r\n' + lines.join('\r\n') + '\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';

for (const [name, read] of [['computer', parseIcs], ['phone', phone]]) {
  test(name + ': a time with a time zone is that moment, whatever zone this computer is in', () => {
    const at = (z, t) => read(ev('DTSTART;TZID=' + z + ':' + t))[0].start.toISOString();
    assert.strictEqual(at('Europe/London', '20260715T150000'), '2026-07-15T14:00:00.000Z');
    assert.strictEqual(at('Europe/London', '20261215T150000'), '2026-12-15T15:00:00.000Z');
    assert.strictEqual(at('"America/New_York"', '20260308T033000'), '2026-03-08T07:30:00.000Z'); // the day the clocks change
    assert.strictEqual(at('Asia/Tokyo', '20260101T000000'), '2025-12-31T15:00:00.000Z');
  });

  test(name + ': a zone with a colon in its quoted name keeps the event, read on this computer\'s clock', () => {
    const e = read(ev('DTSTART;TZID="(UTC-05:00) Eastern Time":20260715T150000'))[0];
    assert.strictEqual(e.start.getTime(), new Date(2026, 6, 15, 15).getTime());
  });

  test(name + ': an event with a length instead of an end', () => {
    assert.strictEqual(read(ev('DTSTART:20260715T150000Z', 'DURATION:PT3H'))[0].end.toISOString(), '2026-07-15T18:00:00.000Z');
    assert.strictEqual(read(ev('DTSTART:20260715T150000Z', 'DURATION:P1DT1H30M'))[0].end.toISOString(), '2026-07-16T16:30:00.000Z');
    assert.strictEqual(read(ev('DTSTART;VALUE=DATE:20260730', 'DURATION:P3D'))[0].end, '2026-08-02');
    assert.strictEqual(read(ev('DTSTART:20260715T150000Z'))[0].end, null);
  });
}
