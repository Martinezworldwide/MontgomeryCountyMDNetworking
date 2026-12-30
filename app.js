// Montgomery County MD Networking — event finder for real-world networking.
// Data: events-data.json (seeded from chamber listings, refreshed by GitHub Actions).
// No fake/sample events: if data is stale or empty, the UI says so and links
// straight to the chambers instead of inventing events.

const CHAMBERS = {
    'gaithersburg': { name: 'Gaithersburg-Germantown Chamber of Commerce', short: 'GGCC', url: 'https://www.ggchamber.org/' },
    'rockville': { name: 'Rockville Chamber of Commerce', short: 'Rockville', url: 'https://121meet.ai/networks/usa/maryland/rockville' },
    'bethesda': { name: 'Greater Bethesda Chamber of Commerce', short: 'Bethesda', url: 'https://greaterbethesdachamber.org/' },
    'silver-spring': { name: 'Greater Silver Spring Chamber of Commerce', short: 'Silver Spring', url: 'https://www.gsscc.org/events-calendar' },
    'montgomery-county': { name: 'Montgomery County Chamber of Commerce', short: 'MCCC', url: 'https://web.mcccmd.com/events' },
    'maryland': { name: 'Maryland Chamber of Commerce', short: 'Maryland', url: 'https://www.mdchamber.org/events/' },
    'hispanic': { name: 'Maryland Hispanic Chamber of Commerce', short: 'MDHCC', url: 'https://maryland-hispanic-chamber-of-commerce.org/events' },
    'worksource': { name: 'WorkSource Montgomery', short: 'WorkSource', url: 'https://worksourcemontgomery.com/' },
    'team-network': { name: 'Team Network', short: 'Team Network', url: 'https://www.meetup.com/teamnetwork/' },
    'mcrrc': { name: 'Montgomery County Road Runners Club', short: 'MCRRC', url: 'https://mcrrc.org/' }
};

// --- Pure helpers (unit-tested in scripts/test-app.js) ---

// Parse YYYY-MM-DD as a LOCAL date. `new Date('2027-01-21')` is UTC midnight,
// which displays as Jan 20 in Maryland — the old app showed every event a day early.
function parseLocalDate(dateString) {
    if (!dateString || typeof dateString !== 'string') return null;
    const m = dateString.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) {
        const d = new Date(dateString);
        return isNaN(d.getTime()) ? null : d;
    }
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function startOfToday(now = new Date()) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return d;
}

function daysUntil(dateString, now = new Date()) {
    const d = parseLocalDate(dateString);
    if (!d) return null;
    return Math.round((startOfToday(d) - startOfToday(now)) / 86400000);
}

function relativeDayLabel(dateString, now = new Date()) {
    const n = daysUntil(dateString, now);
    if (n === null) return '';
    if (n < 0) return 'past';
    if (n === 0) return 'Today';
    if (n === 1) return 'Tomorrow';
    if (n < 7) return `In ${n} days`;
    if (n < 14) return 'Next week';
    return `In ${Math.round(n / 7)} weeks`;
}

// Only http(s) links may reach an href — blocks javascript:/data: from scraped data.
function sanitizeUrl(url) {
    if (!url || typeof url !== 'string') return '#';
    try {
        const u = new URL(url.trim());
        return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : '#';
    } catch {
        return '#';
    }
}

function eventId(event) {
    return `${(event.title || '').toLowerCase()}|${event.date || ''}`;
}

function isUpcoming(event, now = new Date()) {
    const n = daysUntil(event.date, now);
    return n !== null && n >= 0;
}

// Cost is only 'free'/'paid' when the source states it; otherwise 'unknown' — never guessed.
function costOf(event) {
    return ['free', 'paid'].includes(event.cost) ? event.cost : 'unknown';
}

// Area grouping for the filter; explicit event.area wins, else infer from location text.
function eventArea(event) {
    if (event.area) return event.area;
    const loc = (event.location || '').toLowerCase();
    if (loc.includes('virtual') || loc.includes('online')) return 'virtual';
    for (const a of ['gaithersburg', 'germantown', 'rockville', 'bethesda', 'silver spring']) {
        if (loc.includes(a)) return a.replace(' ', '-');
    }
    return 'other';
}

function filterEvents(events, { chamber = 'all', range = 'all', query = '', savedOnly = false, saved = new Set(), cost = 'all', area = 'all' } = {}, now = new Date()) {
    const q = query.trim().toLowerCase();
    return events
        .filter(e => isUpcoming(e, now))
        .filter(e => chamber === 'all' || e.chamber === chamber)
        .filter(e => {
            const n = daysUntil(e.date, now);
            if (range === 'today') return n === 0;
            if (range === 'week') return n <= 7;
            if (range === 'month') return n <= 31;
            return true;
        })
        .filter(e => cost === 'all' || costOf(e) === cost)
        .filter(e => area === 'all' || eventArea(e) === area)
        .filter(e => !savedOnly || saved.has(eventId(e)))
        .filter(e => !q || [e.title, e.location, e.description, (CHAMBERS[e.chamber] || {}).name]
            .join(' ').toLowerCase().includes(q))
        .sort((a, b) => parseLocalDate(a.date) - parseLocalDate(b.date));
}

function buildVevent(event) {
    const d = parseLocalDate(event.date);
    const stamp = d ? `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}` : '';
    const esc = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
    return [
        'BEGIN:VEVENT',
        `UID:${eventId(event).replace(/[^a-z0-9]+/gi, '-')}@montgomery-networking`,
        `DTSTAMP:${stamp}T120000Z`,
        `DTSTART;VALUE=DATE:${stamp}`,
        `SUMMARY:${esc(event.title)}`,
        `LOCATION:${esc(event.location)}`,
        `DESCRIPTION:${esc(`${event.time || ''} ${event.description || ''} Register: ${sanitizeUrl(event.link)}`)}`,
        'END:VEVENT'
    ];
}

// Build an .ics calendar file so Sebastian can tap "Add to calendar" and go.
function buildIcs(event) {
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MontgomeryCountyMDNetworking//EN',
        ...buildVevent(event), 'END:VCALENDAR'].join('\r\n');
}

// One .ics containing every saved event — import once, all reminders land.
function buildBulkIcs(events) {
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MontgomeryCountyMDNetworking//EN',
        ...events.flatMap(buildVevent), 'END:VCALENDAR'].join('\r\n');
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { CHAMBERS, parseLocalDate, daysUntil, relativeDayLabel, sanitizeUrl, eventId, isUpcoming, filterEvents, buildIcs, buildBulkIcs, costOf, eventArea };
}

// --- Browser app ---
if (typeof document !== 'undefined') {
    class EventManager {
        constructor() {
            this.events = [];
            this.lastUpdated = null;
            this.saved = new Set(JSON.parse(localStorage.getItem('moco-saved-events') || '[]'));
            this.setupEventListeners();
            this.loadEvents();
        }

        setupEventListeners() {
            ['chamber-filter', 'date-filter', 'cost-filter', 'area-filter'].forEach(id =>
                document.getElementById(id).addEventListener('change', () => this.applyFilters()));
            document.getElementById('search-input').addEventListener('input', () => this.applyFilters());
            document.getElementById('saved-only').addEventListener('change', () => this.applyFilters());
            document.getElementById('refresh-btn').addEventListener('click', () => this.loadEvents());
            document.getElementById('bulk-cal-btn').addEventListener('click', () => this.downloadSavedIcs());
        }

        async loadEvents() {
            const loadingEl = document.getElementById('loading');
            const errorEl = document.getElementById('error-message');
            loadingEl.style.display = 'block';
            errorEl.style.display = 'none';
            try {
                // Cache-bust: the old Refresh button re-served the browser cache.
                const response = await fetch(`events-data.json?t=${Date.now()}`, { cache: 'no-store' });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const data = await response.json();
                this.events = (Array.isArray(data.events) ? data.events : []).map(e => this.normalizeEvent(e));
                this.lastUpdated = data.lastUpdated || null;
            } catch (error) {
                console.error('Error loading events:', error);
                this.events = [];
                errorEl.textContent = 'Could not load the event list. Use the chamber links below — they always have the live calendar.';
                errorEl.style.display = 'block';
            }
            loadingEl.style.display = 'none';
            document.getElementById('events-section').style.display = 'block';
            this.renderStatus();
            this.applyFilters();
        }

        normalizeEvent(event) {
            return {
                title: event.title || 'Untitled Event',
                chamber: event.chamber || 'unknown',
                date: event.date || '',
                time: event.time || 'Time: check registration page',
                location: event.location || 'Location: check registration page',
                description: event.description || '',
                link: sanitizeUrl(event.link),
                source: event.source || '',
                cost: costOf(event),
                costLabel: event.costLabel || 'Cost: check registration page',
                area: eventArea(event)
            };
        }

        renderStatus() {
            const el = document.getElementById('data-status');
            const upcoming = this.events.filter(e => isUpcoming(e)).length;
            const past = this.events.length - upcoming;
            let msg = `${upcoming} upcoming event${upcoming === 1 ? '' : 's'}`;
            if (this.lastUpdated) {
                const updated = new Date(this.lastUpdated);
                const ageDays = Math.floor((Date.now() - updated.getTime()) / 86400000);
                msg += ` · list updated ${updated.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
                if (ageDays > 14) msg += ` — ⚠️ ${ageDays} days old, verify on the chamber site before you go`;
            }
            if (upcoming === 0 && past > 0) {
                msg = `⚠️ All ${past} listed events are in the past — this list needs a refresh. Chamber links below have the live calendars.`;
            }
            el.textContent = msg;
        }

        applyFilters() {
            const filtered = filterEvents(this.events, {
                chamber: document.getElementById('chamber-filter').value,
                range: document.getElementById('date-filter').value,
                query: document.getElementById('search-input').value,
                savedOnly: document.getElementById('saved-only').checked,
                saved: this.saved,
                cost: document.getElementById('cost-filter').value,
                area: document.getElementById('area-filter').value
            });
            this.renderEvents(filtered);
        }

        renderEvents(events) {
            const grid = document.getElementById('events-grid');
            const empty = document.getElementById('empty-state');
            grid.innerHTML = '';
            empty.style.display = events.length ? 'none' : 'block';
            events.forEach(e => grid.appendChild(this.createEventCard(e)));
        }

        downloadSavedIcs() {
            const savedEvents = this.events.filter(e => this.saved.has(eventId(e)) && isUpcoming(e));
            const status = document.getElementById('data-status');
            if (!savedEvents.length) {
                status.textContent = 'No saved upcoming events yet — tap ☆ Save on an event first, then download them all to your calendar.';
                return;
            }
            const blob = new Blob([buildBulkIcs(savedEvents)], { type: 'text/calendar' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'moco-saved-events.ics';
            a.click();
            URL.revokeObjectURL(a.href);
            status.textContent = `Downloaded ${savedEvents.length} saved event${savedEvents.length === 1 ? '' : 's'} — open the file to add them to your calendar.`;
        }

        createEventCard(event) {
            const card = document.createElement('div');
            card.className = 'event-card';
            const chamber = CHAMBERS[event.chamber] || { name: 'Chamber of Commerce' };
            const d = parseLocalDate(event.date);
            const dateLabel = d ? d.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) : event.date;
            const saved = this.saved.has(eventId(event));
            const directions = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location)}`;

            card.innerHTML = `
                <h3 class="event-title"></h3>
                <span class="event-chamber"></span>
                <span class="event-when"></span>
                <div class="event-date"><span>📅</span><span class="d"></span></div>
                <div class="event-time"><span>🕐</span><span class="t"></span></div>
                <div class="event-location"><span>📍</span><span class="l"></span></div>
                <div class="event-time"><span>💲</span><span class="c"></span></div>
                <p class="event-description"></p>
                <div class="event-actions">
                    <a class="event-link register" target="_blank" rel="noopener noreferrer">Register / Details →</a>
                    <a class="event-link secondary" target="_blank" rel="noopener noreferrer" href="${directions}">Directions</a>
                    <button type="button" class="event-link secondary cal-btn">Add to calendar</button>
                    <button type="button" class="event-link secondary save-btn">${saved ? '★ Saved' : '☆ Save'}</button>
                </div>`;
            // textContent everywhere scraped data lands — no innerHTML injection.
            card.querySelector('.event-title').textContent = event.title;
            card.querySelector('.event-chamber').textContent = chamber.name;
            card.querySelector('.event-when').textContent = relativeDayLabel(event.date);
            card.querySelector('.d').textContent = dateLabel;
            card.querySelector('.t').textContent = event.time;
            card.querySelector('.l').textContent = event.location;
            card.querySelector('.c').textContent = event.costLabel;
            card.querySelector('.event-description').textContent = event.description;
            card.querySelector('.register').href = event.link;
            card.querySelector('.cal-btn').addEventListener('click', () => {
                const blob = new Blob([buildIcs(event)], { type: 'text/calendar' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `${event.title.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}.ics`;
                a.click();
                URL.revokeObjectURL(a.href);
            });
            card.querySelector('.save-btn').addEventListener('click', (ev) => {
                const id = eventId(event);
                if (this.saved.has(id)) this.saved.delete(id); else this.saved.add(id);
                localStorage.setItem('moco-saved-events', JSON.stringify([...this.saved]));
                ev.target.textContent = this.saved.has(id) ? '★ Saved' : '☆ Save';
                if (document.getElementById('saved-only').checked) this.applyFilters();
            });
            return card;
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        const manager = new EventManager();
        document.getElementById('footer-year').textContent = new Date().getFullYear();
        // Gentle auto-refresh; filters/search/saved are preserved across it.
        setInterval(() => manager.loadEvents(), 30 * 60 * 1000);
    });
}
