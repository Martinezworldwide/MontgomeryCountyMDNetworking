// Unit tests for app.js pure helpers + events-data.json sanity.
// Run: npm test   (no dependencies)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseLocalDate, daysUntil, relativeDayLabel, sanitizeUrl, filterEvents, buildIcs, buildBulkIcs, costOf, eventArea, eventId } = require('../app.js');

let passed = 0;
function check(name, fn) { fn(); passed++; console.log(`ok - ${name}`); }

// The headline bug: UTC parsing showed Maryland users the wrong day.
check('parseLocalDate keeps the calendar day in US timezones', () => {
    const d = parseLocalDate('2027-01-21');
    assert.strictEqual(d.getFullYear(), 2027);
    assert.strictEqual(d.getMonth(), 0);
    assert.strictEqual(d.getDate(), 21);
});
check('parseLocalDate rejects junk', () => {
    assert.strictEqual(parseLocalDate(''), null);
    assert.strictEqual(parseLocalDate(null), null);
});
check('daysUntil / relative labels', () => {
    const now = new Date(2026, 11, 29); // Dec 29, 2026 local
    assert.strictEqual(daysUntil('2026-12-29', now), 0);
    assert.strictEqual(daysUntil('2026-12-30', now), 1);
    assert.strictEqual(daysUntil('2027-01-21', now), 23);
    assert.strictEqual(relativeDayLabel('2026-12-29', now), 'Today');
    assert.strictEqual(relativeDayLabel('2026-01-14', now), 'past');
});
check('sanitizeUrl blocks javascript:/data:', () => {
    assert.strictEqual(sanitizeUrl('javascript:alert(1)'), '#');
    assert.strictEqual(sanitizeUrl('data:text/html,x'), '#');
    assert.strictEqual(sanitizeUrl('https://web.mcccmd.com/events'), 'https://web.mcccmd.com/events');
    assert.strictEqual(sanitizeUrl(''), '#');
});
check('filterEvents hides past events (the Jan-2026 freeze)', () => {
    const now = new Date(2026, 11, 29);
    const events = [
        { title: 'Old Mixer', chamber: 'montgomery-county', date: '2026-01-14', location: 'Rockville', description: '' },
        { title: 'After Hours', chamber: 'montgomery-county', date: '2027-01-21', location: 'Rockville', description: 'networking' },
        { title: 'GGCC Opening', chamber: 'gaithersburg', date: '2027-01-20', location: 'Gaithersburg', description: '' }
    ];
    assert.strictEqual(filterEvents(events, {}, now).length, 2);
    assert.strictEqual(filterEvents(events, { chamber: 'gaithersburg' }, now).length, 1);
    assert.strictEqual(filterEvents(events, { query: 'after' }, now).length, 1);
    assert.strictEqual(filterEvents(events, { range: 'month' }, now).length, 2);
    assert.strictEqual(filterEvents(events, { range: 'week' }, now).length, 0);
    const saved = new Set([eventId(events[1])]);
    assert.strictEqual(filterEvents(events, { savedOnly: true, saved }, now).length, 1);
});
check('buildIcs produces a valid calendar entry', () => {
    const ics = buildIcs({ title: 'MCCC Morning Mixer', date: '2027-02-04', time: '9:00 AM', location: '51 Monroe Street, Rockville, MD', description: 'Coffee', link: 'https://web.mcccmd.com/events' });
    assert.ok(ics.includes('BEGIN:VEVENT'));
    assert.ok(ics.includes('DTSTART;VALUE=DATE:20270204'));
    assert.ok(ics.includes('SUMMARY:MCCC Morning Mixer'));
});
check('events-data.json is valid and has upcoming events', () => {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'events-data.json'), 'utf8'));
    assert.ok(Array.isArray(data.events) && data.events.length >= 3, 'at least 3 events');
    for (const e of data.events) {
        assert.ok(e.title && e.date && e.chamber, `event missing fields: ${JSON.stringify(e)}`);
        assert.ok(parseLocalDate(e.date), `bad date: ${e.date}`);
        assert.notStrictEqual(sanitizeUrl(e.link), '#', `bad link: ${e.link}`);
    }
    const upcoming = filterEvents(data.events, {});
    console.log(`   (${upcoming.length}/${data.events.length} events upcoming as of today)`);
    assert.ok(upcoming.length >= 1, 'no upcoming events — list is stale, refresh it');
});
check('cost filter: unknown never guessed as free/paid', () => {
    const now = new Date(2026, 11, 29);
    const events = [
        { title: 'Free Mixer', chamber: 'bethesda', date: '2027-01-12', location: 'Bethesda, MD', cost: 'free' },
        { title: 'Gala', chamber: 'bethesda', date: '2027-01-26', location: 'Bethesda, MD', cost: 'paid' },
        { title: 'Mystery', chamber: 'hispanic', date: '2027-02-09', location: 'Germantown, MD' }
    ];
    assert.strictEqual(costOf(events[2]), 'unknown');
    assert.strictEqual(filterEvents(events, { cost: 'free' }, now).length, 1);
    assert.strictEqual(filterEvents(events, { cost: 'unknown' }, now).length, 1);
    assert.strictEqual(filterEvents(events, { area: 'germantown' }, now).length, 1);
    assert.strictEqual(eventArea({ location: 'Virtual' }), 'virtual');
    assert.strictEqual(eventArea({ location: 'Silver Spring, MD' }), 'silver-spring');
});
check('buildBulkIcs contains every saved event once', () => {
    const ics = buildBulkIcs([
        { title: 'A Mixer', date: '2027-01-12', location: 'Bethesda, MD', link: 'https://example.com' },
        { title: 'B Mixer', date: '2027-02-09', location: 'Germantown, MD', link: 'https://example.com' }
    ]);
    assert.strictEqual((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
    assert.strictEqual((ics.match(/BEGIN:VCALENDAR/g) || []).length, 1);
    assert.ok(ics.includes('SUMMARY:A Mixer') && ics.includes('SUMMARY:B Mixer'));
});
console.log(`\nAll ${passed} tests passed.`);
