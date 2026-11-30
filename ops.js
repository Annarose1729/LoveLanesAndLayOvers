/* Expenses, stay bookings and documents.
 * Saved to the trip sheet (Expenses / Bookings / Documents tabs) through the
 * Apps Script web app in apps-script/Code.gs; files go to a private Drive folder.
 * Changes without a file are queued locally and sent when there's signal. */

const API_URL_DEFAULT = 'https://script.google.com/macros/s/AKfycbyK_V3ebXBmJ_p3bLaLURCKmxKHRri6CNiES1fQg6j14-kqvg28H3Dn2ZfIU0DJ4vN52w/exec';
// Earlier deployments that ran older code; devices that saved one switch to the default.
const OLD_API_IDS = ['AKfycbyuxpUvN3ZM_KFVkIUjUJzVye8Kw1hJPRYnWIqXuIReOyEQWprNm3f8udzAbwCDpgpQaA', 'AKfycbwGbrgKXN4Y1463EoZqsy3eDWUhKIx8M5t49_e3m86RMxASXcJq0vGq8pEa-gQa1bgJpg'];
const LSK = { url: 'wt:api', key: 'wt:key', store: 'wt:store', outbox: 'wt:outbox' };
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } };
const apiUrl = () => { const u = lsGet(LSK.url, ''); return u && !OLD_API_IDS.some(id => u.includes(id)) ? u : API_URL_DEFAULT; };
const apiKey = () => lsGet(LSK.key, '');
const connected = () => !!(apiUrl() && apiKey());
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()).slice(0, 13);
const TAB = { expenses: 'Expenses', bookings: 'Bookings', documents: 'Documents' };
const KEY_OF = { Expenses: 'expenses', Bookings: 'bookings', Documents: 'documents' };
const DOC_CATS = ['Stay receipt', 'ID & licences', 'Car papers', 'Tickets & passes', 'Other'];

state.store = lsGet(LSK.store, { expenses: [], bookings: [], documents: [] });
let outbox = lsGet(LSK.outbox, []);
let syncNote = '', flushing = false;

/* ---------- sync ---------- */
async function call(body) {
  const r = await fetch(apiUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...body, key: apiKey() }) });
  if (!r.ok) throw new Error(`The script replied with HTTP ${r.status}`);
  let j;
  try { j = await r.json(); } catch { throw new Error('Unexpected reply. Check the web app is deployed with access set to "Anyone".'); }
  if (!j.ok) throw new Error(j.error || 'The script reported an error');
  return j;
}
const isOffline = err => err instanceof TypeError; // fetch() network failure
function persist() { lsSet(LSK.store, state.store); lsSet(LSK.outbox, outbox); }
const STORE_VIEWS = ['today', 'day', 'stays', 'budget', 'docs', 'packing'];
function rerender() {
  if (STORE_VIEWS.includes(currentView()) && !document.getElementById('dlg').open) render({ keepScroll: true });
  updateSyncStatus();
}

function applyLocal(op) {
  const list = state.store[KEY_OF[op.tab]];
  if (op.action === 'add') { if (!list.some(r => r.ID === op.record.ID)) list.push({ ...op.record, _pending: true }); }
  if (op.action === 'delete') state.store[KEY_OF[op.tab]] = list.filter(r => r.ID !== op.id);
}
function queue(...ops) {
  ops.forEach(op => { outbox.push(op); applyLocal(op); });
  persist(); rerender(); flush();
}
async function flush() {
  if (flushing || !connected()) return;
  flushing = true; syncNote = '';
  const sent = { packing: outbox.some(o => o.action === 'setPacking') };
  try {
    while (outbox.length) {
      const op = outbox[0];
      try { await call(op); }
      catch (err) {
        if (isOffline(err) || /passcode/i.test(err.message)) throw err;
        outbox.shift(); persist();
        if (op.action === 'setPacking') { const ov = packOverrides(); delete ov[op.key]; savePackOverrides(ov); }
        syncNote = `Couldn't save one change: ${err.message}`;
        continue;
      }
      outbox.shift(); persist();
    }
    await pull();
    if (sent.packing) refresh();
  } catch (err) {
    syncNote = isOffline(err) ? 'No signal. Changes will sync later.' : err.message;
  } finally {
    flushing = false; updateSyncStatus();
  }
}
async function pull() {
  const { data } = await call({ action: 'list' });
  // keep anything still waiting in the outbox on top of the sheet's copy
  for (const op of outbox) {
    const k = KEY_OF[op.tab];
    if (op.action === 'add' && !data[k].some(r => r.ID === op.record.ID)) data[k].push({ ...op.record, _pending: true });
    if (op.action === 'delete') data[k] = data[k].filter(r => r.ID !== op.id);
  }
  state.store = data; persist(); rerender();
}
function updateSyncStatus() {
  const el = document.getElementById('sync-status');
  if (!el) return;
  el.textContent = !connected() ? 'Saving is not set up' : outbox.length ? `${outbox.length} change${outbox.length > 1 ? 's' : ''} waiting to sync${syncNote ? ` · ${syncNote}` : ''}` : syncNote || 'Saved to the sheet';
}

/* ---------- files ---------- */
async function fileToPayload(file) {
  if (!file || !file.size) return null;
  if (file.size > 20 * 1024 * 1024) throw new Error('That file is over 20 MB.');
  let blob = file, name = file.name, mime = file.type || 'application/octet-stream';
  if (/^image\/(jpeg|png|webp|heic)/.test(mime) && file.size > 1.5 * 1024 * 1024) {
    try { blob = await shrinkImage(file); mime = 'image/jpeg'; name = name.replace(/\.\w+$/, '') + '.jpg'; } catch { /* send the original */ }
  }
  const data = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob); });
  return { name, mime, data };
}
async function shrinkImage(file) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('resize failed')), 'image/jpeg', 0.85));
}
/* Adds a record with an attached file in one request (needs signal). */
async function addWithFile(tab, record, file, meta) {
  if (!connected()) throw new Error('Set up saving first (link at the bottom of the page).');
  if (!navigator.onLine) throw new Error('No signal. Uploads need a connection; save without the file and attach it later.');
  const res = await call({ action: 'add', tab, record, file, fileMeta: meta });
  const k = KEY_OF[tab];
  state.store[k] = state.store[k].filter(r => r.ID !== record.ID).concat(res.record);
  if (res.document) state.store.documents.push(res.document);
  persist(); rerender();
  return res.record;
}

/* ---------- dialog ---------- */
function openForm({ title, body, submit = 'Save', onSubmit }) {
  const dlg = document.getElementById('dlg');
  dlg.innerHTML = `<form class="dlg-form" novalidate>
    <div class="dlg-head"><h2>${title}</h2><button type="button" class="icon-btn" data-close aria-label="Close">✕</button></div>
    <div class="dlg-body">${body}</div>
    <p class="form-error" role="alert" hidden></p>
    <div class="dlg-foot"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" type="submit">${submit}</button></div>
  </form>`;
  const form = dlg.querySelector('form');
  dlg.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dlg.close()));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const err = form.querySelector('.form-error'), btn = form.querySelector('[type=submit]');
    const bad = [...form.querySelectorAll('[required]')].find(i => !String(i.value).trim());
    if (bad) { err.textContent = `Please fill in ${bad.closest('label')?.firstChild?.textContent?.trim() || 'the required fields'}.`; err.hidden = false; bad.focus(); return; }
    btn.disabled = true; btn.textContent = 'Saving…'; err.hidden = true;
    try { await onSubmit(new FormData(form), form); dlg.close(); }
    catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; btn.textContent = submit; }
  });
  dlg.addEventListener('close', () => { if (STORE_VIEWS.includes(currentView())) render({ keepScroll: true }); }, { once: true });
  dlg.showModal();
  form.querySelector('input:not([type=hidden]):not([readonly]), select, textarea')?.focus();
}
const field = (label, input, hint = '') => `<label class="field"><span>${label}</span>${input}${hint ? `<small>${hint}</small>` : ''}</label>`;
const tripDateOptions = (sel, withBlank) => (withBlank ? '<option value="">Not tied to a day</option>' : '') +
  state.data.days.map(d => `<option value="${d.iso}" ${d.iso === sel ? 'selected' : ''}>${fmt(d.iso, { weekday: 'short', day: 'numeric', month: 'short' })} · ${esc(d.night || '')}</option>`).join('');
const fileField = (label = 'Receipt or document (optional)') => field(label, `<input type="file" name="file" accept="image/*,application/pdf">`, 'Photo or PDF, up to 20 MB. Needs signal.');
function requireSetup() {
  if (connected()) return true;
  openConnect('Set up saving first. It takes about five minutes, once.');
  return false;
}

/* ---------- budget + expenses ---------- */
function budgetCats() {
  return state.data.budget.summary
    .filter(r => !/total/i.test(col(r, 'Category')))
    .map(r => ({ name: col(r, 'Category').replace(/\s*\(.*\)\s*$/, '').trim(), alloc: num(col(r, 'Amount')) }));
}
function catOf(expense, cats) {
  const c = String(expense.Category || '').toLowerCase();
  return cats.find(x => x.name.toLowerCase() === c) || cats.find(x => /contingency/i.test(x.name)) || cats[cats.length - 1];
}
const catLabel = n => /contingency/i.test(n) ? 'Other / contingency' : n;

function openExpense(prefill = {}) {
  if (!requireSetup()) return;
  const cats = budgetCats();
  const t = todayIso();
  const defDate = prefill.Date || (state.data.days.some(d => d.iso === t) ? t : t);
  const payers = [...new Set(state.store.expenses.map(e => e['Paid by']).filter(Boolean))];
  openForm({
    title: 'Add an expense',
    body: `
      ${field('Amount (₹)', `<input name="Amount" type="number" inputmode="decimal" min="0" step="any" required value="${esc(prefill.Amount || '')}">`)}
      ${field('Category', `<select name="Category">${cats.map(c => `<option value="${esc(c.name)}" ${prefill.Category === c.name ? 'selected' : ''}>${esc(catLabel(c.name))}</option>`).join('')}</select>`)}
      ${field('What for', `<input name="Description" required placeholder="e.g. Diesel at Mandi" value="${esc(prefill.Description || '')}">`)}
      <div class="row2">
        ${field('Date', `<input name="Date" type="date" required value="${esc(defDate)}">`)}
        ${field('Paid by', `<input name="Paid by" list="payers" placeholder="Optional"><datalist id="payers">${payers.map(p => `<option value="${esc(p)}">`).join('')}</datalist>`)}
      </div>
      ${fileField('Receipt (optional)')}`,
    async onSubmit(fd) {
      const record = { ID: uid(), Date: fd.get('Date'), Category: fd.get('Category'), Description: fd.get('Description').trim(), Amount: num(fd.get('Amount')), 'Paid by': fd.get('Paid by').trim(), Receipt: '' };
      const file = await fileToPayload(fd.get('file'));
      if (file) await addWithFile('Expenses', record, file, { Name: `Receipt: ${record.Description}`, Category: /stay/i.test(record.Category) ? 'Stay receipt' : 'Other', Date: record.Date });
      else queue({ action: 'add', tab: 'Expenses', record });
    },
  });
}

function viewMoney() {
  const cats = budgetCats();
  const spentBy = new Map(cats.map(c => [c, 0]));
  for (const e of state.store.expenses) { const c = catOf(e, cats); if (c) spentBy.set(c, spentBy.get(c) + num(e.Amount)); }
  const alloc = cats.reduce((a, c) => a + c.alloc, 0);
  const spent = [...spentBy.values()].reduce((a, b) => a + b, 0);
  const left = alloc - spent;
  const expenses = [...state.store.expenses].sort((a, b) => String(b.Date).localeCompare(String(a.Date)) || String(b['Added at'] || '').localeCompare(String(a['Added at'] || '')));
  const byDate = groupBy(expenses, e => String(e.Date || ''));
  return `<div class="title-row"><h1>Budget &amp; spending</h1><button class="btn primary" data-act="expense">+ Add expense</button></div>
    ${setupBanner('expenses')}
    <div class="stats">
      <div class="stat"><b>${inr(alloc)}</b><span>budget for two</span></div>
      <div class="stat"><b>${inr(spent)}</b><span>spent so far</span></div>
      <div class="stat ${left < 0 ? 'over' : ''}"><b>${inr(Math.abs(left))}</b><span>${left < 0 ? 'over budget' : 'remaining'}</span></div>
      <div class="stat"><b>${alloc ? Math.round(spent / alloc * 100) : 0}%</b><span>of budget used</span></div>
    </div>
    <div class="section-head"><h2>Spent vs allocated</h2><span class="muted small">Contingency also covers anything filed as "Other"</span></div>
    <div class="card bars">${cats.map(c => {
      const s = spentBy.get(c), pct = c.alloc ? Math.min(100, s / c.alloc * 100) : (s ? 100 : 0), over = s > c.alloc;
      return `<div class="bar-row"><div class="label">${esc(catLabel(c.name))}<small>${inr(s)} of ${inr(c.alloc)}</small></div>
        <div class="bar-track"><div class="bar-fill ${over ? 'over' : ''}" style="width:${pct.toFixed(1)}%"></div></div>
        <div class="val ${over ? 'over-text' : ''}">${over ? `${inr(s - c.alloc)} over` : `${inr(c.alloc - s)} left`}</div></div>`;
    }).join('')}</div>
    <div class="section-head"><h2>Expenses</h2><span class="muted small">${expenses.length} logged</span></div>
    ${expenses.length ? [...byDate].map(([date, list]) => `<div class="card exp-day">
      <div class="place-top"><h3>${date ? fmt(date, { weekday: 'short', day: 'numeric', month: 'short' }) : 'No date'}</h3><span class="muted small">${inr(list.reduce((a, e) => a + num(e.Amount), 0))}</span></div>
      <ul class="pack-list">${list.map(e => `<li><span>${esc(e.Description)}<span class="item-note">${esc(catLabel(catOf(e, cats)?.name || e.Category))}${e['Paid by'] ? ` · paid by ${esc(e['Paid by'])}` : ''}${e.Receipt && safeUrl(e.Receipt) ? ` · <a href="${esc(e.Receipt)}" target="_blank" rel="noopener">receipt</a>` : ''}${e._pending ? ' · <em>waiting to sync</em>' : ''}</span></span>
        <span class="exp-amt"><b>${inr(num(e.Amount))}</b><button class="icon-btn" data-act="del-expense" data-id="${esc(e.ID)}" aria-label="Delete expense ${esc(e.Description)}">✕</button></span></li>`).join('')}</ul></div>`).join('') : `<p class="muted">No expenses yet. Tap <b>+ Add expense</b> (or the + button) whenever you pay for something.</p>`}
    <details class="planned"><summary><h2>Planned budget, line by line</h2></summary>${viewBudget()}</details>`;
}

/* ---------- stay bookings ---------- */
const bookingDates = b => String(b.Dates || '').split(/[,\s]+/).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x));
const bookingsOn = iso => state.store.bookings.filter(b => bookingDates(b).includes(iso));
const bookingFor = s => state.store.bookings.find(b => b.Source === 'Recommended' && b.Name === s.name && b.Stop === s.stop);
const nightsList = () => state.data.days.filter(d => d.night && !/home/i.test(d.night));
function datesLabel(dates) {
  if (!dates.length) return '';
  const last = dates[dates.length - 1];
  return dates.length === 1 ? fmt(dates[0]) : `${fmt(dates[0])} – ${fmt(last)} · ${dates.length} nights`;
}

function openBooking({ stay = null, date = '', stop = '' } = {}) {
  if (!requireSetup()) return;
  const dates = stay ? stay.dates : (date ? [date] : []);
  const checkin = dates[0] || date || state.data.days[0]?.iso;
  const custom = !stay;
  openForm({
    title: custom ? 'Add a stay you booked' : `Booked ${esc(stay.name)}`,
    body: `
      ${custom ? field('Name of the place', `<input name="Name" required placeholder="e.g. Snow View Homestay">`) : `<input type="hidden" name="Name" value="${esc(stay.name)}">`}
      ${field('Stop', `<input name="Stop" required value="${esc(stay ? stay.stop : stop)}">`)}
      <div class="row2">
        ${field('Check-in night', `<select name="Checkin">${tripDateOptions(checkin)}</select>`)}
        ${field('Nights', `<input name="Nights" type="number" min="1" max="30" value="${dates.length || 1}">`)}
      </div>
      <div class="row2">
        ${field('Total paid (₹)', `<input name="Amount" type="number" inputmode="decimal" min="0" step="any" placeholder="Optional">`)}
        ${field('Confirmation no.', `<input name="Confirmation" placeholder="Optional">`)}
      </div>
      <label class="check"><input type="checkbox" name="logExpense" checked> Also add the amount to Stays spending</label>
      ${custom ? `${field('Address', `<input name="Address" placeholder="Optional">`)}
      <div class="row2">${field('Phone', `<input name="Phone" type="tel" placeholder="Optional">`)}${field('Link', `<input name="Link" type="url" placeholder="Booking or Maps link">`)}</div>` : ''}
      ${field('Notes', `<textarea name="Notes" rows="2" placeholder="Check-in time, parking, host name…"></textarea>`)}
      ${fileField('Booking receipt (optional)')}`,
    submit: 'Mark as booked',
    async onSubmit(fd) {
      const n = Math.max(1, Math.min(30, parseInt(fd.get('Nights'), 10) || 1));
      const start = dateOf(fd.get('Checkin'));
      const ds = Array.from({ length: n }, (_, i) => isoOf(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)));
      const amount = num(fd.get('Amount'));
      const link = String(fd.get('Link') || '').trim();
      const record = {
        ID: uid(), Dates: ds.join(','), Stop: fd.get('Stop').trim(), Name: fd.get('Name').trim(), Source: custom ? 'Custom' : 'Recommended',
        Amount: amount || '', Confirmation: String(fd.get('Confirmation') || '').trim(), Address: String(fd.get('Address') || '').trim(),
        Phone: String(fd.get('Phone') || '').trim(), Link: link && !/^https?:\/\//i.test(link) ? `https://${link}` : (link || (stay?.link || '')),
        Notes: String(fd.get('Notes') || '').trim(), Receipt: '', 'Expense ID': '',
      };
      const expense = amount && fd.get('logExpense') ? { ID: uid(), Date: ds[0], Category: budgetCats().find(c => /stay/i.test(c.name))?.name || 'Stays', Description: `Stay: ${record.Name}, ${record.Stop}`, Amount: amount, 'Paid by': '', Receipt: '' } : null;
      if (expense) record['Expense ID'] = expense.ID;
      const file = await fileToPayload(fd.get('file'));
      if (file) {
        const saved = await addWithFile('Bookings', record, file, { Name: `Stay receipt: ${record.Name}`, Category: 'Stay receipt', Date: ds[0] });
        if (expense) queue({ action: 'add', tab: 'Expenses', record: { ...expense, Receipt: saved.Receipt || '' } });
      } else {
        queue({ action: 'add', tab: 'Bookings', record }, ...(expense ? [{ action: 'add', tab: 'Expenses', record: expense }] : []));
      }
    },
  });
}
function unbook(id) {
  const b = state.store.bookings.find(x => x.ID === id);
  if (!b) return;
  const exp = b['Expense ID'] && state.store.expenses.find(e => e.ID === b['Expense ID']);
  if (!confirm(`Remove the booking for ${b.Name}?${exp ? `\nThis also removes its ${inr(num(exp.Amount))} Stays expense.` : ''}`)) return;
  queue({ action: 'delete', tab: 'Bookings', id }, ...(exp ? [{ action: 'delete', tab: 'Expenses', id: exp.ID }] : []));
}

function bookingCard(b) {
  const ds = bookingDates(b);
  const link = safeUrl(b.Link), receipt = safeUrl(b.Receipt);
  return `<article class="card place booked">
    <div class="place-top"><h3>${esc(b.Name)}</h3><span class="pill holiday">✓ Booked</span></div>
    <div class="meta"><span class="pill">${esc(b.Stop)}</span><span class="pill accent">${esc(datesLabel(ds))}</span>${b.Source === 'Custom' ? '<span class="pill">Your find</span>' : ''}${b._pending ? '<span class="pill warn">Waiting to sync</span>' : ''}</div>
    <dl class="kv">
      ${num(b.Amount) ? `<dt>Paid</dt><dd>${inr(num(b.Amount))}</dd>` : ''}
      ${b.Confirmation ? `<dt>Confirmation</dt><dd>${esc(b.Confirmation)}</dd>` : ''}
      ${b.Address ? `<dt>Address</dt><dd><a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.Address)}" target="_blank" rel="noopener">${esc(b.Address)}</a></dd>` : ''}
      ${b.Phone ? `<dt>Phone</dt><dd><a href="tel:${esc(String(b.Phone).replace(/[^\d+]/g, ''))}">${esc(b.Phone)}</a></dd>` : ''}
      ${b.Notes ? `<dt>Notes</dt><dd>${esc(b.Notes)}</dd>` : ''}
    </dl>
    <div class="link-row">
      ${receipt ? `<a href="${esc(receipt)}" target="_blank" rel="noopener">Receipt ↗</a>` : ''}
      ${link ? `<a href="${esc(link)}" target="_blank" rel="noopener">Listing ↗</a>` : ''}
      <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.Name + ', ' + b.Stop)}" target="_blank" rel="noopener">Maps ↗</a>
      <button class="link-btn danger" data-act="unbook" data-id="${esc(b.ID)}">Remove booking</button>
    </div>
  </article>`;
}
function stayCard(s) {
  const i = state.data.stays.indexOf(s);
  const b = bookingFor(s);
  const extra = priceTag(s) + (b ? '<span class="pill holiday">✓ Booked</span>' : '');
  const act = b
    ? `<button class="ghost danger" data-act="unbook" data-id="${esc(b.ID)}">Unmark</button>`
    : `<button class="btn small outline" data-act="book" data-stay="${i}">Mark booked</button>`;
  return placeCard(s, extra, act);
}
function stayBlock(d, stays) {
  const booked = bookingsOn(d.iso);
  if (/home/i.test(d.night)) return '<p class="muted">Home tonight.</p>';
  return `${booked.length ? `<div class="grid">${booked.map(bookingCard).join('')}</div>` : `<div class="note">Nothing booked for tonight yet.</div>`}
    ${stays.length ? `<div class="section-head"><h3>${booked.length ? 'Other options' : 'Options from the sheet'}</h3>${stays.length > 1 ? `<span class="muted small swipe-hint">${stays.length} options · swipe</span>` : ''}</div><div class="grid carousel">${stays.filter(s => !booked.some(b => b.Name === s.name)).map(stayCard).join('')}</div>` : ''}
    <div class="actions"><button class="btn" data-act="custom" data-date="${d.iso}" data-stop="${esc(d.night)}">+ Add a stay that's not on the list</button></div>`;
}

function viewStaysBooked() {
  const nights = nightsList();
  const unbooked = nights.filter(d => !bookingsOn(d.iso).length);
  const bookings = [...state.store.bookings].sort((a, b) => (bookingDates(a)[0] || '').localeCompare(bookingDates(b)[0] || ''));
  return `<div class="title-row"><h1>Stays</h1><button class="btn primary" data-act="custom">+ Add your own stay</button></div>
    ${setupBanner('bookings')}
    <div class="stats">
      <div class="stat"><b>${nights.length - unbooked.length} / ${nights.length}</b><span>nights booked</span></div>
      <div class="stat"><b>${inr(bookings.reduce((a, b) => a + num(b.Amount), 0))}</b><span>paid for stays</span></div>
    </div>
    <div class="progress"><div style="width:${nights.length ? ((nights.length - unbooked.length) / nights.length * 100).toFixed(1) : 0}%"></div></div>
    ${unbooked.length ? `<details class="todo" ${unbooked.length <= 8 ? 'open' : ''}><summary><h2>Still to book</h2><span class="pill warn">${unbooked.length} nights</span></summary><div class="chips">${unbooked.map(d => `<a class="chip" href="#day/${d.iso}">${fmt(d.iso)} · ${esc(d.night)}</a>`).join('')}</div></details>` : ''}
    ${bookings.length ? `<div class="section-head"><h2>Your bookings</h2></div><div class="grid">${bookings.map(bookingCard).join('')}</div>` : ''}
    <div class="section-head"><h2>Options from the sheet</h2>${searchBox('stays', 'Search stays, e.g. Airbnb, Jibhi')}</div>
    <p class="muted small" style="margin-top:-4px">Amber prices are above ₹2,500 or flagged over cap.</p>
    <div id="results">${staysResults()}</div>`;
}
function staysResults() {
  const q = state.filters.staysQ || '';
  const list = state.data.stays.filter(s => matchQ(q, s.name, s.stop, s.type, s.notes, s.label));
  const groups = [...groupBy(list, s => `${s.label}|${s.stop}`)];
  return `${jumpBar(groups.map(([, items]) => items[0].stop))}
    ${groups.map(([, items], i) => {
      const booked = items[0].dates.length && items[0].dates.every(x => bookingsOn(x).length);
      return `<div class="leg-title" id="g-${i}"><h2>${esc(items[0].stop)}</h2><span class="muted">${esc(dayLabel(items[0].label))}</span>${booked ? '<span class="pill holiday">✓ Booked</span>' : ''}
        <button class="link-btn" data-act="custom" data-date="${items[0].dates[0] || ''}" data-stop="${esc(items[0].stop)}">+ add a different place</button></div>
      <div class="grid">${items.map(stayCard).join('')}</div>`;
    }).join('') || '<p class="empty">Nothing matches.</p>'}`;
}

/* ---------- documents ---------- */
function openUpload(prefill = {}) {
  if (!requireSetup()) return;
  openForm({
    title: 'Upload a document',
    body: `
      ${field('File', `<input type="file" name="file" accept="image/*,application/pdf" required>`, 'Photo or PDF, up to 20 MB. Photos are resized to save data.')}
      ${field('Name', `<input name="Name" placeholder="Defaults to the file name" value="${esc(prefill.Name || '')}">`)}
      <div class="row2">
        ${field('Type', `<select name="Category">${DOC_CATS.map(c => `<option ${prefill.Category === c ? 'selected' : ''}>${c}</option>`).join('')}</select>`)}
        ${field('Trip day', `<select name="Date">${tripDateOptions(prefill.Date || '', true)}</select>`)}
      </div>`,
    submit: 'Upload',
    async onSubmit(fd) {
      const f = fd.get('file');
      if (!f || !f.size) throw new Error('Choose a file to upload.');
      if (!navigator.onLine) throw new Error('No signal. Uploads need a connection.');
      const file = await fileToPayload(f);
      const res = await call({ action: 'upload', file, fileMeta: { ID: uid(), Name: String(fd.get('Name') || '').trim() || f.name, Category: fd.get('Category'), Date: fd.get('Date') } });
      state.store.documents.push(res.document); persist(); rerender();
    },
  });
}
function viewDocs() {
  const docs = state.store.documents;
  const groups = groupBy([...docs].sort((a, b) => String(a.Date || '9').localeCompare(String(b.Date || '9'))), d => d.Category || 'Other');
  const order = [...DOC_CATS, ...[...groups.keys()].filter(k => !DOC_CATS.includes(k))];
  return `<div class="title-row"><h1>Documents</h1><button class="btn primary" data-act="upload">+ Upload</button></div>
    ${setupBanner('documents')}
    <p class="muted">Stay receipts, IDs, car papers and tickets. Files are kept in your private Google Drive folder, so links open only when you're signed in to that Google account (or if you shared the folder).</p>
    ${docs.length ? order.filter(k => groups.has(k)).map(k => `<div class="section-head"><h2>${esc(k)}</h2><span class="muted small">${groups.get(k).length}</span></div>
      <div class="card"><ul class="pack-list">${groups.get(k).map(d => `<li><span>${safeUrl(d.Link) ? `<a href="${esc(d.Link)}" target="_blank" rel="noopener">${esc(d.Name)}</a>` : esc(d.Name)}
        <span class="item-note">${d.Date ? fmt(String(d.Date).slice(0, 10), { weekday: 'short', day: 'numeric', month: 'short' }) : 'Whole trip'}</span></span>
        <button class="icon-btn" data-act="del-doc" data-id="${esc(d.ID)}" aria-label="Delete ${esc(d.Name)}">✕</button></li>`).join('')}</ul></div>`).join('')
      : '<p class="empty">No documents yet.</p>'}`;
}

/* ---------- packing status ---------- */
function setPackStatus(ref, status) {
  const [pi, ii] = ref.split(':').map(Number);
  const p = state.data.packing[pi], it = p?.items[ii];
  if (!it || it.status === status) return;
  if (!requireSetup()) { render({ keepScroll: true }); return; }
  const key = packKey(p.gid, it);
  const ov = packOverrides(); ov[key] = status; savePackOverrides(ov);
  it.status = status; it.pending = true;
  queue({ action: 'setPacking', gid: p.gid, item: it.item, nth: it.nth, status, key });
}

/* ---------- setup / connect ---------- */
function setupBanner(what) {
  if (connected()) return '';
  return `<div class="card setup-banner"><b>Saving isn't set up yet.</b> To save ${what} to your trip sheet, connect the app once. <button class="link-btn" data-act="connect">Set up saving</button></div>`;
}
function openConnect(msg = '') {
  openForm({
    title: 'Set up saving',
    body: `${msg ? `<p class="muted">${esc(msg)}</p>` : ''}
      <p class="small muted">Expenses, bookings and documents are saved to your trip sheet through a small Google Apps Script. The steps are in <a href="https://github.com/Annarose1729/LoveLanesAndLayOvers/blob/main/apps-script/SETUP.md" target="_blank" rel="noopener">SETUP.md</a>.</p>
      ${field('Web app URL', `<input name="url" type="url" required placeholder="https://script.google.com/macros/s/…/exec" value="${esc(apiUrl())}">`)}
      ${field('Passcode', `<input name="key" type="password" required autocomplete="off" value="${esc(apiKey())}">`, 'Shown in the Apps Script log after running setup(). Saved on this device only.')}`,
    submit: 'Connect',
    async onSubmit(fd) {
      const url = String(fd.get('url')).trim(), key = String(fd.get('key')).trim();
      if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(url)) throw new Error('That doesn\'t look like an Apps Script web app URL.');
      const prev = [apiUrl(), apiKey()];
      lsSet(LSK.url, url === API_URL_DEFAULT ? '' : url); lsSet(LSK.key, key);
      try { await pull(); } catch (e) { lsSet(LSK.url, prev[0]); lsSet(LSK.key, prev[1]); throw new Error(isOffline(e) ? 'Couldn\'t reach the script. Check the URL and your connection.' : e.message); }
      flush();
    },
  });
}

/* ---------- wiring ---------- */
function initOps() {
  document.getElementById('fab').addEventListener('click', () => openExpense());
  document.getElementById('connect').addEventListener('click', () => openConnect());
  $app.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'expense') openExpense();
    else if (act === 'del-expense') { const x = state.store.expenses.find(r => r.ID === b.dataset.id); if (x && confirm(`Delete "${x.Description}" (${inr(num(x.Amount))})?`)) queue({ action: 'delete', tab: 'Expenses', id: x.ID }); }
    else if (act === 'book') openBooking({ stay: state.data.stays[+b.dataset.stay] });
    else if (act === 'custom') openBooking({ date: b.dataset.date || '', stop: b.dataset.stop || '' });
    else if (act === 'unbook') unbook(b.dataset.id);
    else if (act === 'upload') openUpload();
    else if (act === 'del-doc') { const d = state.store.documents.find(r => r.ID === b.dataset.id); if (d && confirm(`Delete "${d.Name}"? The file moves to your Drive trash.`)) queue({ action: 'delete', tab: 'Documents', id: d.ID }); }
    else if (act === 'connect') openConnect();
  });
  $app.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.pack) setPackStatus(t.dataset.pack, t.checked ? 'Packed' : 'Unpacked');
    else if (t.dataset.packStatus) setPackStatus(t.dataset.packStatus, t.value);
  });
  window.addEventListener('online', flush);
  // tuck the + button away while scrolling down so it doesn't cover cards
  let lastY = window.scrollY;
  const fab = document.getElementById('fab');
  window.addEventListener('scroll', () => {
    const y = window.scrollY;
    fab.classList.toggle('tucked', y > lastY + 4 && y > 200);
    if (y < lastY - 4) fab.classList.remove('tucked');
    lastY = y;
  }, { passive: true });
  updateSyncStatus();
  flush();
}
