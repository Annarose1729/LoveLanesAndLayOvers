/**
 * LoveLanesAndLayOvers: write side of the trip app.
 *
 * Paste this into the trip sheet (Extensions → Apps Script), run setup() once,
 * then Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone).
 * Every request must carry the passcode that setup() prints to the log.
 *
 * Writes go to three tabs in this sheet: Expenses, Bookings and Uploads.
 * (The app calls the uploads list "Documents"; the sheet tab is "Uploads" because
 * "Documents" is already the packing checklist.)
 * Uploaded files go to a private Drive folder owned by you.
 */

const TABS = {
  Expenses: ['ID', 'Date', 'Category', 'Description', 'Amount', 'Paid by', 'Receipt', 'Added at'],
  Bookings: ['ID', 'Dates', 'Stop', 'Name', 'Source', 'Amount', 'Confirmation', 'Address', 'Phone', 'Link', 'Notes', 'Receipt', 'Expense ID', 'Added at'],
  Uploads: ['ID', 'Name', 'Category', 'Date', 'Link', 'File ID', 'Uploaded at'],
};
// The app's name for each list → the sheet tab it lives in
const TAB_FOR = { Expenses: 'Expenses', Bookings: 'Bookings', Documents: 'Uploads' };
const PACKING_STATUSES = ['Packed', 'Unpacked', 'To Buy', 'Ordered'];
const FOLDER_NAME = 'LoveLanesAndLayOvers: trip documents';
const MAX_FILE_BYTES = 20 * 1024 * 1024;

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const props = PropertiesService.getScriptProperties();
  props.setProperty('SHEET_ID', ss.getId());
  Object.keys(TABS).forEach(name => {
    const head = TABS[name];
    let sh = ss.getSheetByName(name) || ss.insertSheet(name);
    const existing = sh.getLastRow() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0] : [];
    if (existing.length && existing[0] !== 'ID') throw new Error('A tab called "' + name + '" already exists with other data. Rename it and run setup again.');
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
    sh.getRange('A:Z').setNumberFormat('@'); // keep dates and IDs exactly as sent
    const amount = head.indexOf('Amount');
    if (amount >= 0) sh.getRange(2, amount + 1, sh.getMaxRows() - 1, 1).setNumberFormat('#,##0');
  });
  if (!props.getProperty('FOLDER_ID')) props.setProperty('FOLDER_ID', DriveApp.createFolder(FOLDER_NAME).getId());
  if (!props.getProperty('PASSCODE')) props.setProperty('PASSCODE', Math.random().toString(36).slice(2, 10));
  Logger.log('Passcode for the app: ' + props.getProperty('PASSCODE'));
  Logger.log('Documents folder: ' + DriveApp.getFolderById(props.getProperty('FOLDER_ID')).getUrl());
}

function doGet() {
  return json({ ok: true, app: 'LoveLanesAndLayOvers' });
}

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties();
    if (!req.key || req.key !== props.getProperty('PASSCODE')) return json({ ok: false, error: 'Wrong passcode' });
    return json(route(req, props));
  } catch (err) {
    return json({ ok: false, error: String(err && err.message || err) });
  }
}

function route(req, props) {
  const ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
  if (req.action === 'list') {
    return { ok: true, data: { expenses: rows(ss, 'Expenses'), bookings: rows(ss, 'Bookings'), documents: rows(ss, 'Uploads') } };
  }
  if (req.action === 'setPacking') return setPacking(ss, req);
  const tab = TAB_FOR[req.tab];
  if (!tab && req.action !== 'upload') throw new Error('Unknown tab');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (req.action === 'add') {
      const record = Object.assign({}, req.record);
      let document = null;
      if (req.file) {
        document = saveFile(ss, props, req.file, req.fileMeta || {});
        record.Receipt = document.Link;
      }
      record['Added at'] = new Date().toISOString();
      if (!findRow(ss, tab, record.ID)) append(ss, tab, record);
      return { ok: true, record: record, document: document };
    }
    if (req.action === 'upload') {
      return { ok: true, document: saveFile(ss, props, req.file, req.fileMeta || {}) };
    }
    if (req.action === 'delete') {
      const sh = ss.getSheetByName(tab);
      const row = findRow(ss, tab, req.id);
      if (row) {
        if (tab === 'Uploads') {
          const fileId = sh.getRange(row, TABS.Uploads.indexOf('File ID') + 1).getValue();
          if (fileId) try { DriveApp.getFileById(fileId).setTrashed(true); } catch (e) { /* already gone */ }
        }
        sh.deleteRow(row);
      }
      return { ok: true };
    }
    throw new Error('Unknown action');
  } finally {
    lock.releaseLock();
  }
}

/* Change one item's Status in a packing tab (any tab with Item + Status columns).
 * The tab is picked by its id (gid); the row by item name and which occurrence it is. */
function setPacking(ss, req) {
  if (PACKING_STATUSES.indexOf(req.status) < 0) throw new Error('Unknown status');
  const sh = ss.getSheets().filter(x => String(x.getSheetId()) === String(req.gid))[0];
  if (!sh || TAB_FOR.Documents === sh.getName() || TABS[sh.getName()]) throw new Error('Not a packing tab');
  const values = sh.getDataRange().getValues();
  const head = values[0].map(h => String(h).trim());
  const itemCol = head.indexOf('Item'), statusCol = head.indexOf('Status');
  if (itemCol < 0 || statusCol < 0) throw new Error('Not a packing tab');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    let seen = 0;
    for (let r = 1; r < values.length; r++) {
      if (String(values[r][itemCol]).trim() !== String(req.item).trim()) continue;
      if (seen++ === (req.nth || 0)) {
        sh.getRange(r + 1, statusCol + 1).setValue(req.status);
        return { ok: true };
      }
    }
    throw new Error('Item not found: ' + req.item);
  } finally {
    lock.releaseLock();
  }
}

function saveFile(ss, props, file, meta) {
  const bytes = Utilities.base64Decode(file.data);
  if (bytes.length > MAX_FILE_BYTES) throw new Error('File is larger than 20 MB');
  const folder = DriveApp.getFolderById(props.getProperty('FOLDER_ID'));
  const f = folder.createFile(Utilities.newBlob(bytes, file.mime || 'application/octet-stream', file.name || 'upload'));
  const doc = {
    ID: meta.ID || Utilities.getUuid(),
    Name: meta.Name || file.name,
    Category: meta.Category || 'Other',
    Date: meta.Date || '',
    Link: f.getUrl(),
    'File ID': f.getId(),
    'Uploaded at': new Date().toISOString(),
  };
  append(ss, 'Uploads', doc);
  return doc;
}

function rows(ss, name) {
  const sh = ss.getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return [];
  const values = sh.getDataRange().getValues();
  const head = values[0];
  const tz = ss.getSpreadsheetTimeZone();
  return values.slice(1).filter(r => r.some(v => v !== '')).map(r => {
    const o = {};
    head.forEach((h, i) => { const v = r[i]; o[h] = v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : v; });
    return o;
  });
}

function append(ss, name, record) {
  const sh = ss.getSheetByName(name);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  sh.appendRow(head.map(h => (record[h] === undefined || record[h] === null) ? '' : record[h]));
}

function findRow(ss, name, id) {
  if (!id) return 0;
  const sh = ss.getSheetByName(name);
  if (sh.getLastRow() < 2) return 0;
  const ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return 0;
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
