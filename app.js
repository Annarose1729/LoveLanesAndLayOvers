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

/* Wikipedia page used for each place's photo (a nearby landmark when the town has none). */
const WIKI = {
 "Kochi": "Kochi",
 "Kozhikode": "Kozhikode",
 "Kannur": "Kannur",
 "Udupi": "Udupi",
 "Gokarna": "Gokarna, Karnataka",
 "Goa": "Panaji",
 "Belagavi": "Belagavi",
 "Kolhapur": "Kolhapur",
 "Pune": "Pune",
 "Ahmednagar": "Ahmednagar",
 "Aurangabad": "Aurangabad, Maharashtra",
 "Jalgaon": "Jalgaon",
 "Burhanpur": "Burhanpur",
 "Indore": "Indore",
 "Kota": "Kota, Rajasthan",
 "Jaipur": "Jaipur",
 "Gurugram": "Gurgaon",
 "Mandi": "Mandi, Himachal Pradesh",
 "Jibhi": "Banjar, Himachal Pradesh",
 "Tirthan": "Great Himalayan National Park",
 "Kasol": "Parvati Valley",
 "Tosh": "Tosh, Himachal Pradesh",
 "Barot": "Barot, Himachal Pradesh",
 "Chindi": "Karsog",
 "Karsog": "Karsog",
 "Behror": "Behror",
 "Ellora": "Kailasa temple, Ellora",
 "Ajanta": "Ajanta Caves",
 "Vijayapura": "Gol Gumbaz",
 "Hampi": "Hampi",
 "Bengaluru": "Bangalore"
};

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
].map(([name, lat, lon, q, re]) => ({ name, lat, lon, q, wiki: WIKI[name], re: re || new RegExp(`\\b${name}\\b`, 'i') }));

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

/* ---------- icons ---------- */
const ICONS = {
  road: '<path d="M5 21 9.5 3M19 21 14.5 3M12 6v2.5M12 11.5V14M12 17v2.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  work: '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 12.5h18"/>',
  bed: '<path d="M3 19V7M3 15h18v4M21 15v-2.5A2.5 2.5 0 0 0 18.5 10H11v5"/><circle cx="7" cy="11.5" r="2"/>',
  rupee: '<path d="M7 4.5h10M7 9h10M7 4.5c4.5 0 6.5 2 6.5 4.5S11.5 13.5 7 13.5l7.5 6.5"/>',
  pin: '<path d="M12 21s-7-6.1-7-11.2a7 7 0 1 1 14 0C19 14.9 12 21 12 21z"/><circle cx="12" cy="9.8" r="2.6"/>',
  link: '<path d="M14 4h6v6M20 4l-9 9M19 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-12A1.5 1.5 0 0 1 4 18.5v-12A1.5 1.5 0 0 1 5.5 5H10"/>',
  phone: '<path d="M5 4h3.5l1.5 4.5-2.2 1.4a11 11 0 0 0 6.3 6.3l1.4-2.2L20 15.5V19a1.5 1.5 0 0 1-1.6 1.5A16.5 16.5 0 0 1 3.5 5.6 1.5 1.5 0 0 1 5 4z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  chevL: '<path d="M15 5l-7 7 7 7"/>',
  chevR: '<path d="M9 5l7 7-7 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.3"/>',
  nav: '<path d="M3.5 11 20.5 3.5 13 20.5l-2-7.5z"/>',
  cup: '<path d="M4 9h13v4.5A5.5 5.5 0 0 1 11.5 19h-2A5.5 5.5 0 0 1 4 13.5V9zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3.5v2.5M12 3.5v2.5"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  fuel: '<path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M4 10h10M14 8l3 3v6.5a1.5 1.5 0 0 0 3 0V9l-3-3"/>',
  shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z"/>',
  car: '<path d="M5 16.5V12l2-5h10l2 5v4.5M3.5 12h17v5h-17zM7 20v-3M17 20v-3"/><circle cx="7.5" cy="14.5" r=".6"/><circle cx="16.5" cy="14.5" r=".6"/>',
  ticket: '<path d="M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4z"/><path d="M14 7v10"/>',
  bag: '<rect x="4" y="7" width="16" height="13" rx="2.5"/><path d="M9 7V4.5h6V7M4 12h16"/>',
  id: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="9" cy="11" r="2.2"/><path d="M5.8 16c.6-1.6 1.8-2.4 3.2-2.4s2.6.8 3.2 2.4M14.5 10h3.5M14.5 13.5h3.5"/>',
  wifi: '<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.8 16a4.8 4.8 0 0 1 6.4 0"/><circle cx="12" cy="19" r=".8"/>',
  cloud: '<path d="M7 18.5h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.6 1.6A3.3 3.3 0 0 0 7 18.5z"/>',
  snow: '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/>',
};
const ic = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
const hue = s => { let h = 0; for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

/* ---------- place photos (Wikipedia, cached on the device) ---------- */
const PHOTO_KEY = 'wt:photos';
const photoCache = (() => { try { return JSON.parse(localStorage.getItem(PHOTO_KEY) || '{}'); } catch { return {}; } })();
const photoPending = {};
async function photoUrl(name, size) {
  const p = placeOf(name);
  if (!p || !p.wiki) return null;
  let rec = photoCache[p.wiki];
  if (rec === undefined) {
    rec = await (photoPending[p.wiki] ||= fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(p.wiki.replace(/ /g, '_'))}`)
      .then(r => r.ok ? r.json() : null)
      .then(j => j && j.thumbnail ? { t: j.thumbnail.source, o: j.originalimage?.source || '', w: j.originalimage?.width || 0 } : null)
      .catch(() => undefined));
    if (rec === undefined) return null; // offline: try again next time
    photoCache[p.wiki] = rec;
    try { localStorage.setItem(PHOTO_KEY, JSON.stringify(photoCache)); } catch { /* ignore */ }
  }
  if (!rec) return null;
  const want = size === 'lg' ? 960 : 330;
  return rec.w && rec.w <= want && rec.o ? rec.o : rec.t.replace(/\/\d+px-/, `/${want}px-`);
}
let photoObserver;
function hydratePhotos() {
  const els = document.querySelectorAll('[data-photo]:not([data-photo-done])');
  if (!els.length) return;
  photoObserver ||= new IntersectionObserver(entries => entries.forEach(en => {
    if (!en.isIntersecting) return;
    photoObserver.unobserve(en.target);
    const el = en.target;
    photoUrl(el.dataset.photo, el.dataset.size).then(url => {
      if (!url) return;
      const img = new Image();
      img.onload = () => { el.style.backgroundImage = `url("${url}")`; el.classList.add('has-photo'); };
      img.src = url;
    });
  }), { rootMargin: '300px' });
  els.forEach(el => { el.dataset.photoDone = '1'; el.style.setProperty('--hue', hue(el.dataset.photo)); photoObserver.observe(el); });
}

/* Short title for a day: "Gurugram → Jibhi", or the plan when you stay put */
const routeTitle = d => (d.from && d.night && d.from !== d.night && d.kmNum > 0) ? `${d.from} → ${d.night}` : d.plan;

/* ---------- views ---------- */
const typeClass = t => /work/i.test(t) ? 'work' : 'holiday';
const staysFor = iso => state.data.stays.filter(s => s.dates.includes(iso));
const cafesFor = iso => state.data.cafes.filter(c => c.dates.includes(iso));
const legFor = iso => state.data.legs.find(l => l.dates.includes(iso));

function placeCard(p, extra = '', actions = '') {
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name + ', ' + p.stop)}`;
  const icon = /work|cowork/i.test(p.type) ? 'wifi' : /caf|restaurant|meal/i.test(p.type) ? 'cup' : 'bed';
  return `<article class="opt">
    <div class="opt-top"><span class="opt-ic">${ic(icon)}</span><div class="opt-name"><h3>${esc(p.name)}</h3>${p.type ? `<small>${esc(p.type)}</small>` : ''}</div></div>
    ${extra ? `<div class="opt-tags">${extra}</div>` : ''}
    ${p.notes ? `<p class="clamp">${esc(p.notes)}</p>` : ''}
    <div class="opt-actions">${actions}<span class="grow"></span>
      ${p.link ? `<a class="icon-circle" href="${esc(p.link)}" target="_blank" rel="noopener" title="Details" aria-label="Details for ${esc(p.name)}">${ic('link')}</a>` : ''}
      <a class="icon-circle" href="${maps}" target="_blank" rel="noopener" title="Google Maps" aria-label="${esc(p.name)} on Google Maps">${ic('pin')}</a>
    </div>
  </article>`;
}

const priceTag = s => s.price ? `<span class="tag ${/over cap|over|\+/i.test(s.price) || num(s.price.replace(/^[^\d]*/, '')) > 2500 ? 'tag-warn' : 'tag-teal'}">${esc(s.price)}</span>` : '';

function statsHtml(days) {
  const km = days.reduce((a, d) => a + d.kmNum, 0);
  const work = days.filter(d => /work/i.test(d.type)).length;
  const drive = days.filter(d => d.kmNum > 0).length;
  const stops = new Set(days.map(d => d.night).filter(n => n && !/home/i.test(n))).size;
  return `<div class="stat-pills">
    <span class="i-chip">${ic('cal')}${days.length} days</span>
    <span class="i-chip">${ic('road')}${Math.round(km).toLocaleString('en-IN')} km</span>
    <span class="i-chip">${ic('car')}${drive} driving days</span>
    <span class="i-chip">${ic('work')}${work} workdays</span>
    <span class="i-chip">${ic('bed')}${stops} stops</span>
  </div>`;
}

function routeTimeline(d) {
  if (!d.route) return '';
  const last = d.route.length - 1;
  return `<ol class="route-line">${d.route.map((p, i) => `<li class="${i === 0 ? 'start' : i === last ? 'end' : 'via'}">
    <span class="rl-dot"></span><b>${esc(i === 0 ? d.from : i === last ? d.night : p.name)}</b><small>${i === 0 ? 'Start' : i === last ? 'Tonight' : 'On the way'}</small></li>`).join('')}</ol>`;
}
function dayDetail(d, { label, aside = '', eyebrow = '' } = {}) {
  const { days } = state.data;
  const prev = days[d.i - 1], next = days[d.i + 1];
  const leg = legFor(d.iso);
  const stays = staysFor(d.iso), cafes = cafesFor(d.iso);
  const title = routeTitle(d);
  const chips = [
    ['road', d.km ? `${d.km} km` : 'No driving'],
    d.drive && ['clock', d.drive],
    d.window && ['sun', `Drive ${d.window}`],
  ].filter(Boolean);
  const info = [
    d.work && ['work', 'Work from', d.work],
    d.night && !d.route && ['bed', 'Tonight', d.night],
    d.cap && ['rupee', 'Stay cap', d.cap],
  ].filter(Boolean);
  return `
  <section class="hero-photo" data-photo="${esc(d.night && !/home/i.test(d.night) ? d.night : d.from)}" data-size="lg">
    <div class="hero-bar">
      <a class="glass-btn" href="#day/${prev ? prev.iso : ''}" aria-disabled="${!prev}" data-prev aria-label="Previous day">${ic('chevL')}</a>
      <span class="glass-chip">Day ${d.n} of ${days.length}</span>
      <a class="glass-btn" href="#day/${next ? next.iso : ''}" aria-disabled="${!next}" data-next aria-label="Next day">${ic('chevR')}</a>
    </div>
    <div class="hero-caption">
      <div class="hero-tags">${eyebrow ? `<span class="tag tag-sun">${esc(eyebrow)}</span>` : ''}${label ? `<span class="tag tag-glass">${esc(label)}</span>` : ''}<span class="tag tag-glass">${esc(d.type)}</span>${leg ? `<span class="tag tag-glass">${esc(leg.name)}</span>` : ''}</div>
      <h1>${esc(title)}</h1>
      <p>${fmt(d.iso, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
    </div>
    <span class="photo-credit">Photo: Wikipedia</span>
  </section>
  <div class="day-layout">
    <section class="sheet" data-swipe>
      ${title !== d.plan ? `<p class="plan-line">${esc(d.plan)}</p>` : ''}
      <div class="chip-row">${chips.map(([i, t]) => `<span class="i-chip">${ic(i)}${esc(t)}</span>`).join('')}</div>
      ${d.notes ? `<div class="callout">${ic('alert')}<span>${esc(d.notes)}</span></div>` : ''}
      ${routeTimeline(d)}
      ${info.length ? `<div class="info-list">${info.map(([i, k, v]) => `<div class="info-row"><span class="info-ic">${ic(i)}</span><span class="muted">${k}</span><b>${esc(v)}</b></div>`).join('')}</div>` : ''}
      ${d.route ? `<a class="btn primary block" href="${mapsUrl(d.route)}" target="_blank" rel="noopener">${ic('nav')}Start route in Google Maps</a>` : ''}
    </section>
    <aside class="day-aside">
      <section class="wx-card" id="weather" data-iso="${d.iso}" data-place="${esc(d.night)}" hidden></section>
      ${next ? `<a class="next-card" href="#day/${next.iso}">
        <span class="thumb" data-photo="${esc(next.night && !/home/i.test(next.night) ? next.night : next.from)}"></span>
        <span class="next-text"><small>Next · ${fmt(next.iso, { weekday: 'short', day: 'numeric', month: 'short' })}</small><b>${esc(routeTitle(next))}</b><small>${next.km ? `${esc(next.km)} km` : 'No driving'}${next.drive ? ` · ${esc(next.drive)}` : ''}</small></span>
        ${ic('chevR', 'chev')}</a>` : ''}
      ${aside}
    </aside>
  </div>
  <div class="section-head"><div><h2>Where you'll sleep</h2>${d.night && !/home/i.test(d.night) ? `<p>${esc(d.night)}${d.cap ? ` · cap ${esc(d.cap)}` : ''}</p>` : ''}</div></div>
  ${stayBlock(d, stays)}
  <div class="section-head"><div><h2>${/work/i.test(d.type) ? 'Work cafés &amp; food' : 'Food stops'}</h2>${cafes.length ? `<p>${cafes.length} picks${cafes[0] ? ` in ${esc(cafes[0].stop)}` : ''}</p>` : ''}</div></div>
  ${cafes.length ? `<div class="grid carousel">${cafes.map(c => placeCard(c)).join('')}</div>` : `<p class="empty-note">No café picks in the sheet for this day.</p>`}`;
}

function viewToday() {
  const { days } = state.data;
  if (!days.length) return `<p class="empty">No days found in the Plan tab.</p>`;
  const t = todayIso(), first = days[0], last = days[days.length - 1];
  if (t < first.iso) {
    const n = daysBetween(t, first.iso);
    return dayDetail(first, { eyebrow: n === 1 ? 'Leaving tomorrow' : `Starts in ${n} days`, aside: packingNudge() });
  }
  if (t > last.iso) {
    return `<header class="page-head"><h1>Welcome home</h1><p>The trip is done. Here's how it went.</p></header>${statsHtml(days)}<div id="results">${daysList(days)}</div>`;
  }
  const d = days.find(x => x.iso === t) || first;
  return dayDetail(d, { label: 'Today' });
}

function packingNudge() {
  const items = state.data.packing.flatMap(p => p.items);
  if (!items.length) return '';
  const toBuy = items.filter(i => /buy/i.test(i.status)).length;
  const packed = items.filter(i => /^packed$/i.test(i.status)).length;
  const pct = packed / items.length * 100;
  return `<a class="mini-card" href="#packing">
    <span class="ring" style="--p:${pct.toFixed(1)}"><b>${Math.round(pct)}%</b></span>
    <span class="next-text"><small>Packing</small><b>${packed} of ${items.length} packed</b>${toBuy ? `<small class="warn-text">${toBuy} still to buy</small>` : ''}</span>
    ${ic('chevR', 'chev')}</a>`;
}

function daysList(days) {
  const t = todayIso();
  const groups = [];
  for (const d of days) {
    const leg = legFor(d.iso) || null;
    if (!groups.length || groups[groups.length - 1].leg !== leg) groups.push({ leg, days: [] });
    groups[groups.length - 1].days.push(d);
  }
  return groups.map(g => {
    const km = g.leg ? state.data.days.filter(x => g.leg.dates.includes(x.iso)).reduce((a, x) => a + x.kmNum, 0) : 0;
    return `<section class="leg">
      ${g.leg ? `<div class="leg-head"><h2>${esc(g.leg.name)}</h2><span>${fmt(g.leg.dates[0])} – ${fmt(g.leg.dates[g.leg.dates.length - 1])} · ${Math.round(km).toLocaleString('en-IN')} km</span></div>` : ''}
      <ol class="tl">${g.days.map(d => `<li><a class="tl-item ${typeClass(d.type)} ${d.kmNum ? 'drive' : 'rest'} ${d.iso === t ? 'is-today' : ''}" href="#day/${d.iso}">
        <span class="tl-date"><b>${dateOf(d.iso).getDate()}</b><small>${esc(d.dow || fmt(d.iso, { weekday: 'short' }))}</small></span>
        <span class="tl-dot"></span>
        <span class="tl-body"><b>${esc(routeTitle(d))}</b><small>${d.km ? `${esc(d.km)} km${d.drive ? ` · ${esc(d.drive)}` : ''}` : 'No driving'}${/work/i.test(d.type) ? ` · <span class="work-text">Workday</span>` : ''}${d.notes ? ` · <span class="warn-text">${ic('alert', 'ic-xs')}</span>` : ''}</small></span>
        <span class="thumb" data-photo="${esc(d.night && !/home/i.test(d.night) ? d.night : d.from)}"></span>
      </a></li>`).join('')}</ol>
    </section>`;
  }).join('');
}

function viewItinerary() {
  const { days } = state.data;
  const first = days[0], last = days[days.length - 1];
  return `<header class="page-head"><h1>Your route</h1><p>${first ? `${fmt(first.iso, { day: 'numeric', month: 'short' })} – ${fmt(last.iso, { day: 'numeric', month: 'short' })}` : ''} · tap a day for stays, cafés and the route</p></header>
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
/* Photo banner that heads each stop's group of options */
function stopBanner(i, stop, label, extra = '') {
  return `<div class="stop-banner" id="g-${i}" data-photo="${esc(stop)}">
    <div class="sb-text"><h2>${esc(stop)}</h2><span>${esc(dayLabel(label))}</span></div>${extra}
  </div>`;
}

function searchBox(kind, placeholder) {
  return `<input class="search" type="search" data-search="${kind}" placeholder="${placeholder}" value="${esc(state.filters[kind + 'Q'] || '')}">`;
}
const matchQ = (q, ...fields) => !q || fields.join(' ').toLowerCase().includes(q.toLowerCase());

function viewFood() {
  return `<header class="page-head"><h1>Cafés &amp; food</h1><p>Work cafés, coworking and food stops along the way</p></header>
    <div class="search-wrap">${searchBox('food', 'Search cafés, e.g. wifi, thali')}</div>
    <div id="results">${foodResults()}</div>`;
}

function foodResults() {
  const q = state.filters.foodQ || '', t = state.filters.foodT || 'all';
  const types = [...new Set(state.data.cafes.map(c => c.type).filter(Boolean))];
  const list = state.data.cafes.filter(c => (t === 'all' || c.type === t) && matchQ(q, c.name, c.stop, c.type, c.notes));
  const groups = [...groupBy(list, c => `${c.label}|${c.stop}`)];
  return `<div class="chips filter-bar" data-filter="foodT">${['all', ...types].map(x => `<button class="chip" data-val="${esc(x)}" aria-pressed="${t === x}">${x === 'all' ? 'All' : esc(x)}</button>`).join('')}</div>
    ${jumpBar(groups.map(([, items]) => items[0].stop))}
    ${groups.map(([, items], i) => `<section class="stop-group">${stopBanner(i, items[0].stop, items[0].label)}
      <div class="grid carousel">${items.map(c => placeCard(c)).join('')}</div></section>`).join('') || '<p class="empty">Nothing matches.</p>'}`;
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
  const toBuy = all.filter(i => /buy/i.test(i.status)).length;
  const pct = all.length ? packed / all.length * 100 : 0;
  return `<header class="page-head"><h1>Packing</h1><p>Tick things off as they go in the bag. Changes save to the sheet.</p></header>
    <section class="hero-card">
      <span class="ring ring-lg" style="--p:${pct.toFixed(1)}"><b>${Math.round(pct)}%</b></span>
      <div><b class="big">${packed} of ${all.length}</b><span>items packed</span>${toBuy ? `<span class="hc-sub">${toBuy} still to buy</span>` : ''}</div>
    </section>
    <div id="results">${packResults()}</div>`;
}

function packResults() {
  const f = state.filters.pack || 'all';
  const packs = state.data.packing;
  const cat = state.filters.packCat ?? (packs.find(p => p.items.some(i => !/^packed$/i.test(i.status)))?.name || packs[0]?.name);
  const shown = packs.map((p, pi) => ({ p, pi })).filter(({ p }) => cat === 'all' || p.name === cat);
  const statuses = [...new Set(packs.flatMap(p => p.items.map(i => i.status)))];
  return `<div class="chips filter-bar cat-bar" data-filter="packCat">
      <button class="chip" data-val="all" aria-pressed="${cat === 'all'}">All</button>
      ${packs.map(p => { const done = p.items.filter(i => /^packed$/i.test(i.status)).length; return `<button class="chip ${done === p.items.length && p.items.length ? 'chip-done' : ''}" data-val="${esc(p.name)}" aria-pressed="${cat === p.name}">${esc(p.name)} <span class="chip-count">${done}/${p.items.length}</span></button>`; }).join('')}
    </div>
    <div class="list-tools"><label class="select-pill">${ic('check')}<select data-pack-filter aria-label="Show items">${['all', ...statuses].map(x => `<option value="${esc(x)}" ${f === x ? 'selected' : ''}>${x === 'all' ? 'All statuses' : esc(x)}</option>`).join('')}</select></label></div>
    <div class="pack-grid">${shown.map(({ p, pi }) => {
      const items = p.items.filter(i => f === 'all' || i.status === f);
      if (!items.length) return '';
      const done = p.items.filter(i => /^packed$/i.test(i.status)).length;
      return `<section class="pack-card"><div class="pc-head"><h3>${esc(p.name)}</h3><span>${done}/${p.items.length}</span></div>
        <div class="bar"><i style="width:${p.items.length ? (done / p.items.length * 100).toFixed(1) : 0}%"></i></div>
        <ul class="pack-list">${items.map(i => {
          const ii = p.items.indexOf(i), isDone = /^packed$/i.test(i.status);
          const opts = [...new Set([...PACK_STATUSES, i.status])];
          return `<li class="pack-item ${isDone ? 'done' : ''}">
            <label class="tick" title="Packed"><input type="checkbox" data-pack="${pi}:${ii}" ${isDone ? 'checked' : ''} aria-label="Packed: ${esc(i.item)}"><span class="box"></span></label>
            <span class="pack-text">${esc(i.item)}${i.qty ? ` <span class="qty">×${esc(i.qty)}</span>` : ''}${i.notes ? `<small>${esc(i.notes)}</small>` : ''}${i.pending ? '<small class="sync-text">waiting to sync</small>' : ''}</span>
            <select class="status-sel status-${esc(i.status.replace(/\s+/g, '-'))}" data-pack-status="${pi}:${ii}" aria-label="Status of ${esc(i.item)}">${opts.map(o => `<option ${o === i.status ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>
          </li>`;
        }).join('')}</ul></section>`;
    }).join('') || '<p class="empty">Nothing matches.</p>'}</div>`;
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
    const code = d.weather_code[0];
    el.innerHTML = `<div class="wx-top"><span class="wx-ic">${ic(code >= 71 && code <= 86 ? 'snow' : code <= 1 ? 'sun' : 'cloud')}</span><small>${esc(p.name)} · ${fmt(iso, { weekday: 'short', day: 'numeric' })}</small></div>
      <div class="wx-temp">${Math.round(d.temperature_2m_max[0])}°<span>/ ${Math.round(d.temperature_2m_min[0])}°</span></div>
      <div class="wx-sub">${esc(wxText(code))} · ${d.precipitation_probability_max[0] ?? 0}% rain or snow</div>`;
    el.dataset.code = code;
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
  const map = L.map(el, { scrollWheelZoom: false, zoomSnap: 0.5, zoomControl: false });
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
  const path = [placeOf(START_PLACE)];
  days.forEach(d => { (d.route || [placeOf(d.night)].filter(Boolean)).slice(d.route ? 1 : 0).forEach(p => { if (p && path[path.length - 1] !== p) path.push(p); }); });
  const line = L.polyline(path.map(p => [p.lat, p.lon]), { color: getComputedStyle(document.documentElement).getPropertyValue('--primary').trim() || '#0fa39a', weight: 4, opacity: .85, dashArray: '1 7', lineCap: 'round' }).addTo(map);
  const nights = new Map();
  days.forEach(d => { const p = placeOf(d.night); if (!p) return; if (!nights.has(p)) nights.set(p, []); nights.get(p).push(d); });
  let i = 0;
  nights.forEach((ds, p) => {
    const label = /home/i.test(ds[0].night) ? '⌂' : String(++i);
    L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', html: `<div class="map-num">${label}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }) })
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
  if (el && fn) { el.innerHTML = fn(); hydratePhotos(); } else render({ keepScroll: true });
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
  fillWeather(); drawMap(); hydratePhotos();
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
$app.addEventListener('change', e => {
  if (e.target.matches('[data-pack-filter]')) { state.filters.pack = e.target.value; updateResults(); }
});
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
  touch0 = !e.target.closest('.carousel, #map, .jump, .chips, input, textarea, select, .filter-bar') && document.querySelector('[data-swipe]')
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
