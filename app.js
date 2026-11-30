/* Winter Road Trip — reads everything from the trip Google Sheet.
 * The sheet is the source of truth. Each tab is fetched as CSV on load;
 * the last good copy is kept in localStorage for offline use, and data/*.csv
 * is a bundled snapshot used only if the sheet can't be reached and nothing is cached. */

const SHEET_ID = '15oBoPDDxIkC_KZrhc41xMnh-H_vftaF08JLGlrgOCOc';
const SHEET_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`;
const TABS = {
  plan:   { gid: '648775181',  name: 'Plan and Driving Windows' },
  cafes:  { gid: '875600199',  name: 'Cafe Options' },
  stays:  { gid: '784557135',  name: 'Stay Options' },
  budget: { gid: '1795309245', name: 'Budget (Sheet4)' },
};
const PACKING = [
  { gid: '280472368',  name: 'Documents' },
  { gid: '419571616',  name: 'Money' },
  { gid: '1165664732', name: 'Work Tech' },
  { gid: '1683596296', name: 'Phones & Electronics' },
  { gid: '1061366232', name: 'First Aid & Medicines' },
  { gid: '1576484694', name: 'Toiletries' },
  { gid: '970716618',  name: 'Food & Drink' },
  { gid: '668416963',  name: 'Day-Trip Gear' },
  { gid: '52225224',   name: 'Miscellaneous' },
];
const ALL_GIDS = [...Object.values(TABS).map(t => t.gid), ...PACKING.map(t => t.gid)];
const START_PLACE = 'Kochi';

/* Approximate coordinates for places named in the sheet. Used only for the
 * overview map and weather; routes and text always come from the sheet. */
const PLACES = [
  ['Kochi', 9.9312, 76.2673, 'Kochi, Kerala', /\b(kochi|home)\b/i],
  ['Kozhikode', 11.2588, 75.7804, 'Kozhikode, Kerala'],
  ['Kannur', 11.8745, 75.3704, 'Kannur, Kerala'],
  ['Udupi', 13.3409, 74.7421, 'Udupi, Karnataka'],
  ['Gokarna', 14.5479, 74.3188, 'Gokarna, Karnataka'],
  ['Goa', 15.4909, 73.8278, 'Panaji, Goa', /\b(goa|panjim|panaji)\b/i],
  ['Belagavi', 15.8497, 74.4977, 'Belagavi, Karnataka'],
  ['Kolhapur', 16.7050, 74.2433, 'Kolhapur, Maharashtra'],
  ['Pune', 18.5204, 73.8567, 'Pune, Maharashtra'],
  ['Ahmednagar', 19.0948, 74.7480, 'Ahmednagar, Maharashtra'],
  ['Aurangabad', 19.8762, 75.3433, 'Aurangabad, Maharashtra'],
  ['Jalgaon', 21.0077, 75.5626, 'Jalgaon, Maharashtra'],
  ['Burhanpur', 21.3090, 76.2300, 'Burhanpur, Madhya Pradesh'],
  ['Indore', 22.7196, 75.8577, 'Indore, Madhya Pradesh'],
  ['Kota', 25.2138, 75.8648, 'Kota, Rajasthan'],
  ['Jaipur', 26.9124, 75.7873, 'Jaipur, Rajasthan'],
  ['Gurugram', 28.4595, 77.0266, 'Gurugram, Haryana', /\b(gurugram|gurgaon|manesar)\b/i],
  ['Mandi', 31.7080, 76.9318, 'Mandi, Himachal Pradesh'],
  ['Jibhi', 31.5870, 77.3640, 'Jibhi, Himachal Pradesh'],
  ['Tirthan', 31.6219, 77.4462, 'Gushaini, Himachal Pradesh', /\b(tirthan|gushaini)\b/i],
  ['Kasol', 32.0099, 77.3149, 'Kasol, Himachal Pradesh'],
  ['Tosh', 32.0128, 77.4486, 'Tosh, Himachal Pradesh'],
  ['Barot', 32.0333, 76.8333, 'Barot, Himachal Pradesh'],
  ['Chindi', 31.3446, 77.2350, 'Chindi, Himachal Pradesh'],
  ['Karsog', 31.3836, 77.2011, 'Karsog, Himachal Pradesh'],
  ['Behror', 27.8886, 76.2852, 'Behror, Rajasthan'],
  ['Ellora', 20.0268, 75.1771, 'Ellora Caves, Maharashtra'],
  ['Ajanta', 20.5519, 75.7033, 'Ajanta Caves, Maharashtra'],
  ['Vijayapura', 16.8302, 75.7100, 'Vijayapura, Karnataka', /\b(vijayapura|bijapur)\b/i],
  ['Hampi', 15.3350, 76.4600, 'Hampi, Karnataka'],
  ['Bengaluru', 13.0358, 77.5970, 'Bengaluru, Karnataka', /\b(bengaluru|bangalore)\b/i],
].map(([name, lat, lon, q, re]) => ({ name, lat, lon, q, re: re || new RegExp(`\\b${name}\\b`, 'i') }));

const state = { raw: {}, source: '', data: null, filters: {} };
const $app = document.getElementById('app');

/* ---------- helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const blank = v => { const s = String(v ?? '').trim(); return s === '' || s === '–' || s === '-' ? '' : s; };
const safeUrl = u => /^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '';
const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
const num = s => { const n = parseFloat(String(s ?? '').replace(/[₹,\s]/g, '')); return Number.isFinite(n) ? n : 0; };
const sumNums = s => (String(s ?? '').replace(/,/g, '').match(/\d+(\.\d+)?/g) || []).reduce((a, b) => a + parseFloat(b), 0);
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = n => String(n).padStart(2, '0');
const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const fmt = (iso, opts) => dateOf(iso).toLocaleDateString('en-IN', opts || { day: 'numeric', month: 'short' });
const todayIso = () => isoOf(new Date());
const daysBetween = (a, b) => Math.round((dateOf(b) - dateOf(a)) / 86400000);
const placeOf = name => PLACES.find(p => p.re.test(String(name || '')));

function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
function toObjects(text) {
  const rows = parseCSV(text || '');
  if (!rows.length) return [];
  const head = rows[0].map(h => h.trim());
  return rows.slice(1)
    .filter(r => r.some(c => c.trim() !== ''))
    .map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}
/* Column lookup that tolerates small header edits ("Night(s)" vs "Night") */
const col = (row, ...names) => {
  for (const n of names) {
    const key = Object.keys(row).find(k => k.toLowerCase().startsWith(n.toLowerCase()));
    if (key !== undefined && row[key] !== '') return row[key];
  }
  return '';
};

/* "2026-12-05", "Dec 14–16", "Dec 11 & 27" → ['2026-12-11', '2026-12-27'] */
function parseDays(label, year) {
  const s = String(label || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return [s.slice(0, 10)];
  const m = s.match(/^([A-Za-z]{3})[a-z]*\.?\s+(.+)$/);
  if (!m) return [];
  const mon = MONTHS.indexOf(m[1].toLowerCase());
  if (mon < 0) return [];
  const out = [];
  for (const part of m[2].split(/[&,]|\band\b/)) {
    const r = part.match(/(\d{1,2})\s*[–—-]\s*(\d{1,2})/);
    const one = part.match(/(\d{1,2})/);
    const [a, b] = r ? [+r[1], +r[2]] : one ? [+one[1], +one[1]] : [0, -1];
    for (let d = a; d <= b; d++) out.push(`${year}-${pad(mon + 1)}-${pad(d)}`);
  }
  return out;
}
const dayLabel = (label) => /^\d{4}-\d{2}-\d{2}/.test(label) ? fmt(label.slice(0, 10)) : label;

/* ---------- data loading ---------- */
const csvUrl = gid => `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${gid}`;
const cacheKey = gid => `wt:csv:${gid}`;
function readCache(gid) { try { return JSON.parse(localStorage.getItem(cacheKey(gid)) || 'null'); } catch { return null; } }
function writeCache(gid, text) { try { localStorage.setItem(cacheKey(gid), JSON.stringify({ t: Date.now(), text })); } catch { /* storage full or blocked */ } }

async function loadLocal() {
  const raw = {}; let oldest = Infinity, fromSnapshot = false;
  await Promise.all(ALL_GIDS.map(async gid => {
    const c = readCache(gid);
    if (c) { raw[gid] = c.text; oldest = Math.min(oldest, c.t); return; }
    try { const r = await fetch(`data/${gid}.csv`); raw[gid] = r.ok ? await r.text() : ''; fromSnapshot = true; }
    catch { raw[gid] = ''; }
  }));
  const source = fromSnapshot ? 'Showing the bundled snapshot' : `Showing saved copy from ${new Date(oldest).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`;
  return { raw, source };
}
async function loadLive() {
  const texts = await Promise.all(ALL_GIDS.map(async gid => {
    const r = await fetch(csvUrl(gid), { cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const t = await r.text();
    if (/^\s*<!doctype html|^\s*<html/i.test(t)) throw new Error('Sheet is not shared publicly');
    return t;
  }));
  const raw = {};
  ALL_GIDS.forEach((gid, i) => { raw[gid] = texts[i]; writeCache(gid, texts[i]); });
  return raw;
}

function build(raw) {
  const planRows = toObjects(raw[TABS.plan.gid]);
  const days = planRows
    .map(r => ({ r, iso: col(r, 'Date').slice(0, 10) }))
    .filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x.iso))
    .map(({ r, iso }, i) => ({
      i, n: i + 1, iso,
      dow: col(r, 'Day'),
      plan: col(r, 'Plan'),
      km: blank(col(r, 'Km')),
      kmNum: sumNums(blank(col(r, 'Km'))),
      drive: blank(col(r, 'Drive')),
      work: blank(col(r, 'Work')),
      night: blank(col(r, 'Night')),
      type: col(r, 'Day type') || 'Holiday',
      window: blank(col(r, 'Driving window')),
      cap: blank(col(r, 'Stay cap')),
      notes: blank(col(r, 'Notes')),
    }));
  const year = days[0] ? days[0].iso.slice(0, 4) : String(new Date().getFullYear());
  days.forEach((d, i) => { d.from = i ? days[i - 1].night : START_PLACE; d.route = routeFor(d); });

  const stays = toObjects(raw[TABS.stays.gid]).map(r => {
    const label = col(r, 'Night');
    return { label, dates: parseDays(label, year), stop: col(r, 'Stop'), name: col(r, 'Name'), type: col(r, 'Type'), price: col(r, 'Price'), notes: col(r, 'Notes'), link: safeUrl(col(r, 'Link')) };
  }).filter(s => s.name);
  const cafes = toObjects(raw[TABS.cafes.gid]).map(r => {
    const label = col(r, 'Date');
    return { label, dates: parseDays(label, year), stop: col(r, 'Stop'), name: col(r, 'Name'), type: blank(col(r, 'Type')), notes: col(r, 'Notes'), link: safeUrl(col(r, 'Link')) };
  }).filter(c => c.name);

  const budgetRows = toObjects(raw[TABS.budget.gid]);
  const budget = {
    summary: budgetRows.filter(r => /^summary/i.test(col(r, 'Section'))),
    detail: budgetRows.filter(r => /^detail/i.test(col(r, 'Section'))),
    risk: budgetRows.filter(r => /risk/i.test(col(r, 'Section'))),
  };
  /* Trip legs come from the budget's Diesel detail rows, e.g. "Coast — Dec 5–6" */
  const legs = budget.detail
    .filter(r => /diesel/i.test(col(r, 'Category')))
    .map(r => ({ name: col(r, 'Item'), dates: parseDays(col(r, 'Basis').split('·')[0], year) }))
    .filter(l => l.dates.length);

  const packing = PACKING.map(p => {
    const seen = {};
    const items = toObjects(raw[p.gid])
      .map(r => ({ item: col(r, 'Item'), qty: col(r, 'Qty'), notes: col(r, 'Notes'), status: col(r, 'Status') || 'Not set' }))
      .filter(x => x.item)
      .map(x => ({ ...x, nth: (seen[x.item] = (seen[x.item] ?? -1) + 1) }));
    return { ...p, items };
  });
  applyPackOverrides(packing);

  return { days, stays, cafes, budget, legs, packing, year };
}

/* Status changes made in the app wait here until the sheet shows them */
const PACK_OV = 'wt:packov';
const packKey = (gid, it) => `${gid}|${it.item}|${it.nth}`;
function packOverrides() { try { return JSON.parse(localStorage.getItem(PACK_OV) || '{}'); } catch { return {}; } }
function savePackOverrides(o) { try { localStorage.setItem(PACK_OV, JSON.stringify(o)); } catch { /* ignore */ } }
function applyPackOverrides(packing) {
  const ov = packOverrides(); let changed = false;
  for (const p of packing) for (const it of p.items) {
    const k = packKey(p.gid, it);
    if (!(k in ov)) continue;
    if (it.status === ov[k]) { delete ov[k]; changed = true; } else { it.status = ov[k]; it.pending = true; }
  }
  if (changed) savePackOverrides(ov);
}

/* Route for a day: previous night → places named in the plan → tonight */
function routeFor(d) {
  const from = placeOf(d.from), to = placeOf(d.night);
  if (!from || !to) return null;
  const text = `${d.plan} ${d.work}`;
  const hits = PLACES
    .map(p => ({ p, at: text.search(p.re) }))
    .filter(x => x.at >= 0 && x.p !== from && x.p !== to)
    .sort((a, b) => a.at - b.at)
    .map(x => x.p);
  if (from === to && !hits.length) return null;
  return [from, ...hits, to];
}
function mapsUrl(stops) {
  const enc = p => encodeURIComponent(p.q);
  const mid = stops.slice(1, -1).map(enc).join('|');
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${enc(stops[0])}&destination=${enc(stops[stops.length - 1])}${mid ? `&waypoints=${mid}` : ''}`;
}

/* ---------- views ---------- */
const typeClass = t => /work/i.test(t) ? 'work' : 'holiday';
const staysFor = iso => state.data.stays.filter(s => s.dates.includes(iso));
const cafesFor = iso => state.data.cafes.filter(c => c.dates.includes(iso));
const legFor = iso => state.data.legs.find(l => l.dates.includes(iso));

function placeCard(p, extra = '', actions = '') {
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name + ', ' + p.stop)}`;
  return `<article class="card place">
    <div class="place-top"><h3>${esc(p.name)}</h3>${p.type ? `<span class="pill">${esc(p.type)}</span>` : ''}</div>
    ${extra ? `<div class="meta">${extra}</div>` : ''}
    ${p.notes ? `<p>${esc(p.notes)}</p>` : ''}
    <div class="card-actions">${actions}<span class="grow"></span>
      ${p.link ? `<a class="ghost" href="${esc(p.link)}" target="_blank" rel="noopener">Details ↗</a>` : ''}
      <a class="ghost" href="${maps}" target="_blank" rel="noopener" aria-label="${esc(p.name)} on Google Maps">Map ↗</a>
    </div>
  </article>`;
}
const priceTag = s => s.price ? `<span class="pill ${/over cap|over|\+/i.test(s.price) || num(s.price.replace(/^[^\d]*/, '')) > 2500 ? 'warn' : 'accent'}">${esc(s.price)}</span>` : '';

function statsHtml(days) {
  const km = days.reduce((a, d) => a + d.kmNum, 0);
  const work = days.filter(d => /work/i.test(d.type)).length;
  const drive = days.filter(d => d.kmNum > 0).length;
  const stops = new Set(days.map(d => d.night).filter(n => n && !/home/i.test(n))).size;
  return `<div class="stats">
    <div class="stat"><b>${days.length}</b><span>days</span></div>
    <div class="stat"><b>${Math.round(km).toLocaleString('en-IN')}</b><span>km planned</span></div>
    <div class="stat"><b>${work}</b><span>workdays</span></div>
    <div class="stat"><b>${drive}</b><span>driving days</span></div>
    <div class="stat"><b>${stops}</b><span>places to sleep</span></div>
  </div>`;
}

function dayDetail(d, { label, aside = '' } = {}) {
  const { days } = state.data;
  const prev = days[d.i - 1], next = days[d.i + 1];
  const leg = legFor(d.iso);
  const stays = staysFor(d.iso), cafes = cafesFor(d.iso);
  const facts = [
    ['Distance', d.km ? `${d.km} km` : 'No driving'],
    ['Drive time', d.drive],
    ['Driving window', d.window],
    ['Work from', d.work],
    ['Tonight', d.night],
    ['Stay cap', d.cap],
  ].filter(([, v]) => v);
  return `
  <div class="day-nav" data-swipe>
    <a class="btn" href="#day/${prev ? prev.iso : ''}" aria-disabled="${!prev}" data-prev>← <span>${prev ? fmt(prev.iso) : ''}</span></a>
    <div class="day-dots" aria-hidden="true">${days.map(x => `<i class="${x.iso === d.iso ? 'on' : ''} ${typeClass(x.type)}"></i>`).join('')}</div>
    <span class="muted small day-count">Day ${d.n} of ${days.length}</span>
    <a class="btn" href="#day/${next ? next.iso : ''}" aria-disabled="${!next}" data-next><span>${next ? fmt(next.iso) : ''}</span> →</a>
  </div>
  <div class="day-layout">
  <section class="card day-card">
    <div class="day-head">
      ${label ? `<span class="pill accent">${esc(label)}</span>` : ''}
      <span class="pill ${typeClass(d.type)}">${esc(d.type)}</span>
      ${leg ? `<span class="pill">${esc(leg.name)}</span>` : ''}
    </div>
    <p class="muted" style="margin:0">${fmt(d.iso, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
    <h1 style="margin-top:4px">${esc(d.plan)}</h1>
    <div class="facts">${facts.map(([k, v]) => `<div class="fact"><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>
    ${d.notes ? `<div class="note">${esc(d.notes)}</div>` : ''}
    <div class="actions">
      ${d.route ? `<a class="btn primary" href="${mapsUrl(d.route)}" target="_blank" rel="noopener">Open route in Google Maps ↗</a>` : ''}
      <a class="btn" href="#itinerary">Full itinerary</a>
    </div>
  </section>
  <aside class="day-aside">
    <section class="card weather-card" id="weather" data-iso="${d.iso}" data-place="${esc(d.night)}" hidden></section>
    ${next ? `<a class="card mini-day" href="#day/${next.iso}">
      <span class="muted small">Next · ${fmt(next.iso, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
      <b>${esc(next.plan)}</b>
      <span class="muted small">${next.km ? `${esc(next.km)} km · ` : ''}${next.night ? `Night in ${esc(next.night)}` : ''}</span></a>` : ''}
    ${aside}
  </aside>
  </div>
  <div class="section-head"><h2>Where to stay tonight${d.night ? ` · ${esc(d.night)}` : ''}</h2>${d.cap ? `<span class="pill">Cap ${esc(d.cap)}</span>` : ''}</div>
  ${stayBlock(d, stays)}
  <div class="section-head"><h2>${/work/i.test(d.type) ? 'Work cafés &amp; food' : 'Food stops'}</h2>${cafes.length > 1 ? `<span class="muted small swipe-hint">${cafes.length} options · swipe</span>` : ''}</div>
  ${cafes.length ? `<div class="grid carousel">${cafes.map(c => placeCard(c, `<span class="pill">${esc(c.stop)}</span>`)).join('')}</div>` : `<p class="muted">No café options in the sheet for this day.</p>`}`;
}

function viewToday() {
  const { days } = state.data;
  if (!days.length) return `<p class="empty">No days found in the Plan tab.</p>`;
  const t = todayIso(), first = days[0], last = days[days.length - 1];
  if (t < first.iso) {
    const n = daysBetween(t, first.iso);
    return `<section class="hero">
      <div class="eyebrow">${fmt(first.iso, { day: 'numeric', month: 'long' })} – ${fmt(last.iso, { day: 'numeric', month: 'long', year: 'numeric' })}</div>
      <h1>${n === 1 ? 'Leaving tomorrow' : `${n} days to go`}</h1>
      <p>${esc(START_PLACE)} → Himalayas → home. Here's day 1.</p>
      ${statsHtml(days)}
    </section>
    ${dayDetail(first, { label: 'Day 1', aside: packingNudge() })}`;
  }
  if (t > last.iso) {
    return `<section class="hero"><div class="eyebrow">Trip complete</div><h1>Welcome home</h1>${statsHtml(days)}</section>
      <div class="section-head"><h2>Look back</h2></div>${daysList(days)}`;
  }
  const d = days.find(x => x.iso === t) || first;
  return dayDetail(d, { label: 'Today' });
}

function packingNudge() {
  const items = state.data.packing.flatMap(p => p.items);
  const toBuy = items.filter(i => /buy/i.test(i.status)).length;
  const packed = items.filter(i => /^packed$/i.test(i.status)).length;
  if (!items.length) return '';
  return `<a class="card mini-day" href="#packing">
    <span class="muted small">Packing</span>
    <b>${packed} of ${items.length} packed</b>
    <div class="progress"><div style="width:${(packed / items.length * 100).toFixed(1)}%"></div></div>
    ${toBuy ? `<span class="small" style="color:var(--warn)">${toBuy} still to buy</span>` : ''}</a>`;
}

function daysList(days) {
  const t = todayIso(); let lastLeg = null; let html = '', open = false;
  for (const d of days) {
    const leg = legFor(d.iso);
    if (leg && leg !== lastLeg) {
      const ld = state.data.days.filter(x => leg.dates.includes(x.iso));
      const km = ld.reduce((a, x) => a + x.kmNum, 0);
      html += `${open ? '</div>' : ''}<div class="leg-title"><h2>${esc(leg.name)}</h2><span class="muted">${fmt(leg.dates[0])} – ${fmt(leg.dates[leg.dates.length - 1])} · ${Math.round(km).toLocaleString('en-IN')} km</span></div><div class="days">`;
      lastLeg = leg; open = true;
    } else if (!open) { html += '<div class="days">'; open = true; }
    html += `<a class="day-row ${typeClass(d.type)} ${d.iso === t ? 'is-today' : ''}" href="#day/${d.iso}">
      <div class="day-date"><b>${dateOf(d.iso).getDate()}</b><span>${esc(d.dow || fmt(d.iso, { weekday: 'short' }))}</span></div>
      <div class="day-main"><div class="plan">${esc(d.plan)}</div>
        <div class="sub">${d.work ? `Work: ${esc(d.work)} · ` : ''}${d.night ? `Night: ${esc(d.night)}` : ''}${d.notes ? ` · <span style="color:var(--warn)">${esc(d.notes)}</span>` : ''}</div></div>
      <div class="day-side">${d.km ? `<b>${esc(d.km)} km</b>` : '<b>—</b>'}${d.drive ? `<span>${esc(d.drive)}</span>` : ''}</div>
    </a>`;
  }
  return html + '</div>';
}

function viewItinerary() {
  const { days } = state.data;
  const first = days[0], last = days[days.length - 1];
  return `<h1>The plan</h1>
    <p class="muted">${first ? `${fmt(first.iso, { day: 'numeric', month: 'long' })} – ${fmt(last.iso, { day: 'numeric', month: 'long' })}` : ''} · tap a day for stays, cafés and the route</p>
    ${statsHtml(days)}
    <div class="itin-layout">
      <div class="itin-map"><div id="map" role="img" aria-label="Map of the route through every overnight stop"></div></div>
      <div class="itin-list" id="results">${itinResults()}</div>
    </div>`;
}
function itinResults() {
  const { days } = state.data;
  const f = state.filters.itin || 'all';
  const shown = days.filter(d => f === 'all' || (f === 'work' && /work/i.test(d.type)) || (f === 'holiday' && !/work/i.test(d.type)) || (f === 'drive' && d.kmNum > 0));
  return `<div class="chips filter-bar" data-filter="itin">
      ${[['all', 'All days'], ['drive', 'Driving'], ['work', 'Workdays'], ['holiday', 'Holidays']].map(([k, l]) => `<button class="chip" data-val="${k}" aria-pressed="${f === k}">${l}</button>`).join('')}
    </div>
    ${shown.length ? daysList(shown) : '<p class="empty">No days match.</p>'}`;
}

function groupBy(list, key) {
  const m = new Map();
  for (const x of list) { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return m;
}
/* Sticky row of stop names that scrolls to each group */
function jumpBar(names) {
  if (names.length < 3) return '';
  return `<nav class="jump" aria-label="Jump to a stop">${names.map((n, i) => `<button class="jump-btn" data-jump="g-${i}">${esc(n)}</button>`).join('')}</nav>`;
}
function searchBox(kind, placeholder) {
  return `<input class="search" type="search" data-search="${kind}" placeholder="${placeholder}" value="${esc(state.filters[kind + 'Q'] || '')}">`;
}
const matchQ = (q, ...fields) => !q || fields.join(' ').toLowerCase().includes(q.toLowerCase());

function viewFood() {
  return `<h1>Eat &amp; work</h1><p class="muted">Cafés, coworking spaces and food stops along the way.</p>
    <div class="section-head">${searchBox('food', 'Search cafés, e.g. wifi, thali')}</div>
    <div id="results">${foodResults()}</div>`;
}
function foodResults() {
  const q = state.filters.foodQ || '', t = state.filters.foodT || 'all';
  const types = [...new Set(state.data.cafes.map(c => c.type).filter(Boolean))];
  const list = state.data.cafes.filter(c => (t === 'all' || c.type === t) && matchQ(q, c.name, c.stop, c.type, c.notes));
  const groups = [...groupBy(list, c => `${c.label}|${c.stop}`)];
  return `<div class="chips filter-bar" data-filter="foodT">${['all', ...types].map(x => `<button class="chip" data-val="${esc(x)}" aria-pressed="${t === x}">${x === 'all' ? 'All' : esc(x)}</button>`).join('')}</div>
    ${jumpBar(groups.map(([, items]) => items[0].stop))}
    ${groups.map(([, items], i) => `<div class="leg-title" id="g-${i}"><h2>${esc(items[0].stop)}</h2><span class="muted">${esc(dayLabel(items[0].label))}</span></div>
      <div class="grid">${items.map(c => placeCard(c)).join('')}</div>`).join('') || '<p class="empty">Nothing matches.</p>'}`;
}

function viewBudget() {
  const { summary, detail, risk } = state.data.budget;
  const total = summary.find(r => /total/i.test(col(r, 'Category')));
  const parts = summary.filter(r => r !== total);
  const max = Math.max(...parts.map(r => num(col(r, 'Amount'))), 1);
  const cats = groupBy(detail, r => col(r, 'Category'));
  return `${total ? `<div class="stats">
      <div class="stat"><b>${inr(num(col(total, 'Amount')))}</b><span>total for two</span></div>
      <div class="stat"><b>${inr(num(col(total, 'Per person')))}</b><span>per person</span></div>
      <div class="stat"><b>${inr(num(col(total, 'Amount')) / Math.max(state.data.days.length, 1))}</b><span>per day</span></div>
    </div>` : ''}
    <div class="section-head"><h2>Where the money is planned to go</h2></div>
    <div class="card bars">${parts.map(r => {
      const a = num(col(r, 'Amount'));
      return `<div class="bar-row"><div class="label">${esc(col(r, 'Category'))}<small>${esc(col(r, 'Basis'))}</small></div>
        <div class="bar-track"><div class="bar-fill" style="width:${(a / max * 100).toFixed(1)}%"></div></div>
        <div class="val">${inr(a)}<br><span class="muted small">${esc(col(r, 'Share'))}</span></div></div>`;
    }).join('')}</div>
    <div class="section-head"><h2>Line by line</h2></div>
    <div class="grid">${[...cats].map(([cat, rows]) => `<div class="card"><h3>${esc(cat)}</h3><div class="table-scroll"><table>
      <thead><tr><th>Item</th><th class="num">Total</th><th class="num">Each</th></tr></thead>
      <tbody>${rows.map(r => `<tr><td>${esc(col(r, 'Item') || col(r, 'Category'))}<br><span class="muted small">${esc(dayLabel(col(r, 'Basis')))}</span></td>
        <td class="num">${inr(num(col(r, 'Amount')))}</td><td class="num">${inr(num(col(r, 'Per person')))}</td></tr>`).join('')}</tbody>
      </table></div></div>`).join('')}</div>
    ${risk.length ? `<div class="section-head"><h2>Price risks</h2><span class="muted small">If prices land at the high end</span></div>
    <div class="card table-scroll"><table><thead><tr><th>Where</th><th>Why</th><th class="num">Extra</th><th>Note</th></tr></thead>
      <tbody>${risk.map(r => `<tr><td>${esc(col(r, 'Item'))}</td><td>${esc(col(r, 'Basis'))}</td><td class="num">${inr(num(col(r, 'Amount')))}</td><td class="muted">${esc(col(r, 'Share'))}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
}

const PACK_STATUSES = ['Unpacked', 'Packed', 'To Buy', 'Ordered'];
function viewPacking() {
  const all = state.data.packing.flatMap(p => p.items);
  const packed = all.filter(i => /^packed$/i.test(i.status)).length;
  return `<h1>Packing</h1>
    <p class="muted">${packed} of ${all.length} items packed. Tick an item when it's in the bag, or pick a status. Changes save to the sheet.</p>
    <div class="progress"><div style="width:${all.length ? (packed / all.length * 100).toFixed(1) : 0}%"></div></div>
    <div id="results">${packResults()}</div>`;
}
function packResults() {
  const f = state.filters.pack || 'all';
  const all = state.data.packing.flatMap(p => p.items);
  const statuses = [...new Set(all.map(i => i.status))];
  return `<div class="chips filter-bar" data-filter="pack">${['all', ...statuses].map(s => `<button class="chip" data-val="${esc(s)}" aria-pressed="${f === s}">${s === 'all' ? 'All' : esc(s)} ${s === 'all' ? '' : `(${all.filter(i => i.status === s).length})`}</button>`).join('')}</div>
    <div class="grid pack-grid">${state.data.packing.map((p, pi) => {
      const items = p.items.filter(i => f === 'all' || i.status === f);
      if (!items.length) return '';
      const done = p.items.filter(i => /^packed$/i.test(i.status)).length;
      return `<section class="card"><div class="place-top"><h3>${esc(p.name)}</h3><span class="muted small">${done}/${p.items.length}</span></div>
        <div class="progress"><div style="width:${p.items.length ? (done / p.items.length * 100).toFixed(1) : 0}%"></div></div>
        <ul class="pack-list">${items.map(i => {
          const ii = p.items.indexOf(i), done = /^packed$/i.test(i.status);
          const opts = [...new Set([...PACK_STATUSES, i.status])];
          return `<li class="pack-item ${done ? 'done' : ''}">
            <label class="tick" title="Packed"><input type="checkbox" data-pack="${pi}:${ii}" ${done ? 'checked' : ''} aria-label="Packed: ${esc(i.item)}"><span class="box"></span></label>
            <span class="pack-text">${esc(i.item)}${i.qty ? ` <span class="qty">× ${esc(i.qty)}</span>` : ''}${i.notes ? `<span class="item-note">${esc(i.notes)}</span>` : ''}${i.pending ? '<span class="item-note">waiting to sync</span>' : ''}</span>
            <select class="status-sel status-${esc(i.status.replace(/\s+/g, '-'))}" data-pack-status="${pi}:${ii}" aria-label="Status of ${esc(i.item)}">${opts.map(o => `<option ${o === i.status ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>
          </li>`;
        }).join('')}</ul></section>`;
    }).join('')}</div>`;
}

/* ---------- weather (Open-Meteo, no key) ---------- */
const WX = [[0, 'Clear'], [3, 'Partly cloudy'], [48, 'Fog'], [57, 'Drizzle'], [67, 'Rain'], [77, 'Snow'], [82, 'Rain showers'], [86, 'Snow showers'], [99, 'Thunderstorm']];
const wxText = c => (WX.find(([max]) => c <= max) || [0, ''])[1];
async function fillWeather() {
  const el = document.getElementById('weather');
  if (!el) return;
  const iso = el.dataset.iso, p = placeOf(el.dataset.place);
  const ahead = daysBetween(todayIso(), iso);
  if (!p || ahead < 0 || ahead > 15) return;
  const ck = `wt:wx:${p.name}:${iso}`;
  try {
    let d = JSON.parse(sessionStorage.getItem(ck) || 'null');
    if (!d) {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FKolkata&start_date=${iso}&end_date=${iso}`;
    const j = await (await fetch(u)).json();
    d = j.daily; if (!d || !d.time?.length) return;
    try { sessionStorage.setItem(ck, JSON.stringify(d)); } catch { /* ignore */ }
    }
    if (!document.body.contains(el)) return;
    el.innerHTML = `<div class="weather"><div class="temp">${Math.round(d.temperature_2m_min[0])}° / ${Math.round(d.temperature_2m_max[0])}°</div>
      <div><b>${esc(wxText(d.weather_code[0]))} in ${esc(p.name)}</b><br><span class="muted small">Forecast for ${fmt(iso, { weekday: 'short', day: 'numeric', month: 'short' })} · ${d.precipitation_probability_max[0] ?? 0}% chance of rain or snow</span></div></div>`;
    el.hidden = false;
  } catch { /* offline: skip weather */ }
}

/* ---------- overview map (Leaflet, loaded on demand) ---------- */
let leafletReady;
function loadLeaflet() {
  if (window.L) return Promise.resolve();
  return leafletReady ||= new Promise((res, rej) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.append(css);
    const s = document.createElement('script'); s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; s.onload = res; s.onerror = rej; document.head.append(s);
  });
}
async function drawMap() {
  const el = document.getElementById('map');
  if (!el) return;
  try { await loadLeaflet(); } catch { el.innerHTML = '<p class="empty">Map unavailable offline.</p>'; return; }
  if (!document.body.contains(el)) return;
  const L = window.L, { days } = state.data;
  const map = L.map(el, { scrollWheelZoom: false, zoomSnap: 0.5 });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
  const path = [placeOf(START_PLACE)];
  days.forEach(d => { (d.route || [placeOf(d.night)].filter(Boolean)).slice(d.route ? 1 : 0).forEach(p => { if (p && path[path.length - 1] !== p) path.push(p); }); });
  const line = L.polyline(path.map(p => [p.lat, p.lon]), { color: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#1f6fb2', weight: 3, opacity: .8 }).addTo(map);
  const nights = new Map();
  days.forEach(d => { const p = placeOf(d.night); if (!p) return; if (!nights.has(p)) nights.set(p, []); nights.get(p).push(d); });
  let i = 0;
  nights.forEach((ds, p) => {
    const label = /home/i.test(ds[0].night) ? '⌂' : String(++i);
    L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', html: `<div class="map-num">${label}</div>`, iconSize: [24, 24], iconAnchor: [12, 12] }) })
      .addTo(map)
      .bindPopup(`<b>${esc(ds[0].night)}</b><br>${ds.map(d => `<a href="#day/${d.iso}">${fmt(d.iso)}</a>`).join(', ')}`);
  });
  map.fitBounds(line.getBounds(), { padding: [20, 20] });
  // the map's box changes size between phone and desktop layouts
  new ResizeObserver(() => map.invalidateSize()).observe(el);
}

/* ---------- router ---------- */
const PARTIALS = { itinerary: () => itinResults(), food: () => foodResults(), packing: () => packResults(), stays: () => staysResults() };
const currentView = () => (location.hash.slice(1) || 'today').split('/')[0];
function updateResults() {
  const el = document.getElementById('results'), fn = PARTIALS[currentView()];
  if (el && fn) el.innerHTML = fn(); else render({ keepScroll: true });
}
const VIEWS = { today: viewToday, itinerary: viewItinerary, stays: () => viewStaysBooked(), food: viewFood, budget: () => viewMoney(), docs: () => viewDocs(), packing: viewPacking };
function render({ keepScroll } = {}) {
  if (!state.data) return;
  const [view, arg] = (location.hash.slice(1) || 'today').split('/');
  let html, active = view;
  if (view === 'day') {
    const d = state.data.days.find(x => x.iso === arg);
    html = d ? dayDetail(d, { label: d.iso === todayIso() ? 'Today' : '' }) : viewToday();
    active = 'itinerary';
  } else html = (VIEWS[view] || viewToday)();
  const y = window.scrollY;
  $app.innerHTML = html;
  if (!keepScroll) { $app.classList.remove('enter'); void $app.offsetWidth; $app.classList.add('enter'); }
  document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('active', a.dataset.view === (VIEWS[active] ? active : 'today')));
  if (keepScroll) window.scrollTo(0, y); else window.scrollTo(0, 0);
  fillWeather(); drawMap();
}

$app.addEventListener('click', e => {
  const jump = e.target.closest('[data-jump]');
  if (jump) {
    const target = document.getElementById(jump.dataset.jump);
    const offset = (document.querySelector('.top')?.getBoundingClientRect().bottom || 0) + (jump.parentElement.offsetHeight || 0) + 8;
    if (target) {
      const top = target.getBoundingClientRect().top + window.scrollY - Math.max(offset, 0), from = window.scrollY;
      window.scrollTo({ top, behavior: 'smooth' });
      setTimeout(() => { if (window.scrollY === from) window.scrollTo(0, top); }, 350); // browsers that skip smooth scrolling
    }
    return;
  }
  const chip = e.target.closest('button.chip');
  if (!chip || !chip.parentElement.dataset.filter) return;
  state.filters[chip.parentElement.dataset.filter] = chip.dataset.val;
  updateResults();
});
let searchTimer;
$app.addEventListener('input', e => {
  const k = e.target.dataset.search;
  if (!k) return;
  state.filters[k + 'Q'] = e.target.value;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(updateResults, 120);
});
/* Swipe left/right on a day page to move between days */
let touch0 = null;
$app.addEventListener('touchstart', e => {
  touch0 = !e.target.closest('.carousel, #map, .jump, .chips, input, textarea, select') && document.querySelector('[data-swipe]')
    ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
}, { passive: true });
$app.addEventListener('touchend', e => {
  if (!touch0) return;
  const dx = e.changedTouches[0].clientX - touch0.x, dy = e.changedTouches[0].clientY - touch0.y;
  touch0 = null;
  if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
  const link = document.querySelector(dx < 0 ? '[data-next]' : '[data-prev]');
  if (link && link.getAttribute('aria-disabled') !== 'true') location.hash = link.getAttribute('href');
}, { passive: true });
window.addEventListener('hashchange', () => render());

function apply(raw, source) {
  state.raw = raw; state.source = source;
  state.data = build(raw);
  const { days } = state.data;
  document.getElementById('trip-sub').textContent = days.length
    ? `${fmt(days[0].iso)} – ${fmt(days[days.length - 1].iso, { day: 'numeric', month: 'short', year: 'numeric' })} · ${days.length} days`
    : 'No days in the sheet yet';
  document.getElementById('source-status').textContent = source;
}

async function refresh(manual) {
  const status = document.getElementById('source-status');
  if (manual) status.textContent = 'Fetching the sheet…';
  try {
    const raw = await loadLive();
    const changed = ALL_GIDS.some(g => raw[g] !== state.raw[g]);
    apply(raw, `Live from the sheet · ${new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`);
    if (changed) render({ keepScroll: true });
  } catch (err) {
    status.textContent = `${state.source} (couldn't reach the sheet: ${err.message})`;
  }
}

document.addEventListener('DOMContentLoaded', async function init() {
  document.getElementById('sheet-link').href = SHEET_URL;
  document.getElementById('refresh').addEventListener('click', () => refresh(true));
  const local = await loadLocal();
  apply(local.raw, local.source);
  render();
  refresh();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  initOps();
});
