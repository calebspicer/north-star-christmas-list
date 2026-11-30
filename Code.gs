/**
 * North Star Christmas List: Google Apps Script backend.
 *
 * Data lives in the Google Sheet this script is bound to (tabs "Items" and "Draw").
 * The app (Index.html) talks to `api()` through google.script.run when served by
 * this script, or through doPost when Index.html is hosted on another domain.
 */

// Set FAMILY_PASSWORD privately in Project Settings > Script Properties.
// Never put the shared password in source code or the hosted HTML.

// Edit names here. Spouses share a household, so the draw never pairs them.
const FAMILY = [
  { name: 'Pat & Chris', adults: ['Pat Doe', 'Chris Doe'], kids: [] },
  { name: 'Jordan & Taylor', adults: ['Jordan Roe', 'Taylor Roe'], kids: ['Riley Roe', 'Casey Roe', 'Avery Roe'] },
  { name: 'Morgan & Sam', adults: ['Morgan Doe', 'Sam Doe'], kids: ['Quinn Doe', 'Reese Doe', 'Drew Doe'] },
];

// Admins can add to and edit everyone's list.
const ADMINS = ['Morgan Doe'];

const ITEM_COLS = ['id', 'season', 'owner', 'title', 'link', 'price', 'notes', 'top', 'addedBy', 'claimedBy', 'claimedAt', 'createdAt', 'updatedAt', 'deleted'];
const DRAW_COLS = ['season', 'giver', 'recipient', 'drawnAt'];

// ---------------------------------------------------------------- entry points

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('North Star Christmas List')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    // Allows embedding in a page on your own domain.
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function doPost(e) {
  let req = {};
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    req = {};
  }
  return ContentService.createTextOutput(JSON.stringify(api(req))).setMimeType(ContentService.MimeType.JSON);
}

/** Run once from the editor: authorizes the script and creates the tabs. */
function setup() {
  sheet_('Items', ITEM_COLS);
  sheet_('Draw', DRAW_COLS);
  Logger.log('Ready. Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).');
}

/** Single API surface for the app. Always returns { ok, data } or { ok: false, error }. */
function api(req) {
  try {
    return { ok: true, data: route_(req || {}) };
  } catch (err) {
    return { ok: false, error: (err && err.message) || String(err) };
  }
}

// ---------------------------------------------------------------- routing

function route_(req) {
  const password = PropertiesService.getScriptProperties().getProperty('FAMILY_PASSWORD');
  if (!password || !password.trim()) {
    throw new Error('The family password is not configured. Ask the admin to finish setup.');
  }
  if (typeof req.code !== 'string' || req.code !== password) {
    throw new Error('BAD_CODE');
  }
  const me = personById_(req.me);
  const action = String(req.action || 'load');
  if (action === 'load') return load_(me);
  if (!me) throw new Error('UNKNOWN_PERSON');

  switch (action) {
    case 'addItem': return withLock_(() => addItem_(me, req));
    case 'updateItem': return withLock_(() => updateItem_(me, req));
    case 'deleteItem': return withLock_(() => deleteItem_(me, req));
    case 'claim': return withLock_(() => setClaim_(me, req, true));
    case 'unclaim': return withLock_(() => setClaim_(me, req, false));
    case 'draw': return withLock_(() => draw_(me, req));
    default: throw new Error('Unknown action.');
  }
}

function load_(me) {
  const season = season_();
  const data = {
    season: season,
    households: FAMILY.map(h => ({ name: h.name, members: h.adults.concat(h.kids).map(idOf_) })),
    people: people_(),
    me: me ? me.id : '',
    admin: !!me && isAdmin_(me),
    items: [],
    exchange: null,
  };
  if (!me) return data;
  data.items = readItems_()
    .filter(r => r.season === season && r.deleted !== '1')
    .map(r => publicItem_(r, me));
  data.exchange = exchangeFor_(me);
  return data;
}

// ---------------------------------------------------------------- items

function addItem_(me, req) {
  const owner = personById_(req.owner);
  if (!owner) throw new Error('Pick whose list this is for.');
  if (!canEdit_(me, owner)) throw new Error("You can only add to your own list or your kids' lists.");
  const fields = itemFields_(req);
  const now = String(Date.now());
  const row = {
    id: Utilities.getUuid(),
    season: season_(),
    owner: owner.id,
    title: fields.title,
    link: fields.link,
    price: fields.price,
    notes: fields.notes,
    top: fields.top,
    addedBy: me.id,
    claimedBy: '',
    claimedAt: '',
    createdAt: now,
    updatedAt: now,
    deleted: '',
  };
  const sh = sheet_('Items', ITEM_COLS);
  writeRow_(sh, sh.getLastRow() + 1, ITEM_COLS.map(c => row[c]));
  return publicItem_(row, me);
}

function updateItem_(me, req) {
  const row = findItem_(req.id);
  if (!canEdit_(me, personById_(row.owner))) throw new Error("You can only edit your own list or your kids' lists.");
  const fields = itemFields_(req);
  Object.keys(fields).forEach(k => { row[k] = fields[k]; });
  row.updatedAt = String(Date.now());
  saveItem_(row);
  return publicItem_(row, me);
}

function deleteItem_(me, req) {
  const row = findItem_(req.id);
  if (!canEdit_(me, personById_(row.owner))) throw new Error("You can only remove things from your own list or your kids' lists.");
  row.deleted = '1';
  row.updatedAt = String(Date.now());
  saveItem_(row);
  return { id: row.id };
}

function setClaim_(me, req, claiming) {
  const row = findItem_(req.id);
  if (row.owner === me.id) throw new Error("That's your own list.");
  if (claiming) {
    if (row.claimedBy && row.claimedBy !== me.id) throw new Error('Someone already has that one.');
    row.claimedBy = me.id;
    row.claimedAt = String(Date.now());
  } else {
    if (row.claimedBy !== me.id) throw new Error("That one isn't yours to release.");
    row.claimedBy = '';
    row.claimedAt = '';
  }
  saveItem_(row);
  return publicItem_(row, me);
}

function itemFields_(req) {
  const title = clean_(req.title, 140);
  if (!title) throw new Error('Give it a name.');
  return {
    title: title,
    link: cleanLink_(req.link),
    price: clean_(req.price, 24),
    notes: clean_(req.notes, 500),
    top: req.top ? '1' : '',
  };
}

/** Claims are hidden on your own list so nothing is spoiled. */
function publicItem_(r, me) {
  const item = {
    id: r.id,
    owner: r.owner,
    title: r.title,
    link: r.link,
    price: r.price,
    notes: r.notes,
    top: r.top === '1',
    addedBy: r.addedBy,
    createdAt: Number(r.createdAt) || 0,
  };
  if (r.owner !== me.id) item.claimedBy = r.claimedBy || '';
  return item;
}

function findItem_(id) {
  const row = readItems_().filter(r => r.id === String(id || '') && r.deleted !== '1')[0];
  if (!row) throw new Error('That item is gone. Refresh and try again.');
  return row;
}

function saveItem_(row) {
  writeRow_(sheet_('Items', ITEM_COLS), row._row, ITEM_COLS.map(c => row[c]));
}

function readItems_() {
  return readRows_(sheet_('Items', ITEM_COLS), ITEM_COLS);
}

// ---------------------------------------------------------------- adult exchange

function exchangeFor_(me) {
  const rows = readRows_(sheet_('Draw', DRAW_COLS), DRAW_COLS).filter(r => r.season === season_());
  const mine = rows.filter(r => r.giver === me.id)[0];
  return {
    drawn: rows.length > 0,
    drawnAt: rows.length ? Number(rows[0].drawnAt) || 0 : 0,
    recipient: !me.kid && mine ? mine.recipient : '',
  };
}

function draw_(me, req) {
  if (me.kid) throw new Error('The draw is for the adults.');
  const season = season_();
  const sh = sheet_('Draw', DRAW_COLS);
  const rows = readRows_(sh, DRAW_COLS);
  if (rows.some(r => r.season === season) && !req.redraw) throw new Error('Names are already drawn.');

  // Keep other seasons, replace this one. Clearing (not deleting rows) avoids
  // Sheets refusing to delete every non-frozen row.
  const pairs = makeDraw_();
  const now = String(Date.now());
  const kept = rows.filter(r => r.season !== season).map(r => DRAW_COLS.map(c => r[c]));
  const fresh = Object.keys(pairs).map(giver => [season, giver, pairs[giver], now]);
  if (rows.length) sh.getRange(2, 1, rows.length, DRAW_COLS.length).clearContent();
  kept.concat(fresh).forEach((values, i) => writeRow_(sh, i + 2, values));
  return exchangeFor_(me);
}

/**
 * One loop through all adults: each buys for the next person in a shuffled circle.
 * Nobody draws themselves, their spouse, or the person who drew them.
 */
function makeDraw_() {
  const adults = people_().filter(p => !p.kid);
  if (adults.length < 3) throw new Error('Need at least three adults to draw names.');
  for (let attempt = 0; attempt < 10000; attempt++) {
    const order = shuffle_(adults.slice());
    let ok = true;
    for (let i = 0; i < order.length; i++) {
      if (order[i].household === order[(i + 1) % order.length].household) { ok = false; break; }
    }
    if (!ok) continue;
    const pairs = {};
    order.forEach((p, i) => { pairs[p.id] = order[(i + 1) % order.length].id; });
    return pairs;
  }
  throw new Error('Could not draw names with these households.');
}

function shuffle_(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}

// ---------------------------------------------------------------- people

function people_() {
  const out = [];
  FAMILY.forEach((h, i) => {
    h.adults.forEach(name => out.push(person_(name, i, false)));
    h.kids.forEach(name => out.push(person_(name, i, true)));
  });
  return out;
}

function person_(name, household, kid) {
  return { id: idOf_(name), name: name, first: name.split(' ')[0], household: household, kid: kid };
}

function idOf_(name) {
  return String(name).split(' ')[0].toLowerCase();
}

function personById_(id) {
  return people_().filter(p => p.id === String(id || ''))[0] || null;
}

/** You can edit your own list and your kids' lists. Admins can edit every list. */
function canEdit_(me, owner) {
  if (!owner) return false;
  if (me.id === owner.id || isAdmin_(me)) return true;
  return !me.kid && owner.kid && me.household === owner.household;
}

function isAdmin_(me) {
  return ADMINS.map(idOf_).indexOf(me.id) >= 0;
}

// ---------------------------------------------------------------- sheet helpers

function season_() {
  return String(new Date().getFullYear());
}

function sheet_(name, cols) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    writeRow_(sh, 1, cols);
    sh.getRange(1, 1, 1, cols.length).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function readRows_(sh, cols) {
  const values = sh.getDataRange().getValues();
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const r = { _row: i + 1 };
    cols.forEach((c, j) => { r[c] = values[i][j] === undefined ? '' : String(values[i][j]); });
    rows.push(r);
  }
  return rows;
}

/** Plain-text format first so Sheets never turns "3/4" or "1" into a date or number. */
function writeRow_(sh, rowNumber, values) {
  const range = sh.getRange(rowNumber, 1, 1, values.length);
  range.setNumberFormat('@');
  range.setValues([values.map(v => (v === undefined || v === null ? '' : String(v)))]);
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function clean_(value, max) {
  return String(value === undefined || value === null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanLink_(value) {
  let link = String(value || '').trim().slice(0, 2000);
  if (!link) return '';
  if (!/^https?:\/\//i.test(link)) link = 'https://' + link;
  if (!/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(link)) throw new Error("That link doesn't look right.");
  return link;
}
