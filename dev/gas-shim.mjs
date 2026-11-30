// Runs the real Code.gs in Node against an in-memory fake of the Apps Script services it uses.
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const appDir = path.join(here, '..');

class FakeSheet {
  constructor(name) {
    this.name = name;
    this.cells = [];
  }
  set(r, c, v) {
    while (this.cells.length < r) this.cells.push([]);
    this.cells[r - 1][c - 1] = v;
  }
  get(r, c) {
    const row = this.cells[r - 1];
    const v = row ? row[c - 1] : undefined;
    return v === undefined ? '' : v;
  }
  getLastRow() {
    for (let r = this.cells.length; r > 0; r--) {
      if (this.cells[r - 1].some(v => v !== '' && v !== undefined)) return r;
    }
    return 0;
  }
  getLastColumn() {
    return this.cells.reduce((m, row) => Math.max(m, row.length), 0);
  }
  getRange(row, col, rows = 1, cols = 1) {
    return new FakeRange(this, row, col, rows, cols);
  }
  getDataRange() {
    return new FakeRange(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn()));
  }
  setFrozenRows() {}
}

class FakeRange {
  constructor(sheet, row, col, rows, cols) {
    Object.assign(this, { sheet, row, col, rows, cols });
  }
  getValues() {
    const out = [];
    for (let r = 0; r < this.rows; r++) {
      const line = [];
      for (let c = 0; c < this.cols; c++) line.push(this.sheet.get(this.row + r, this.col + c));
      out.push(line);
    }
    return out;
  }
  setValues(values) {
    if (values.length !== this.rows || values.some(v => v.length !== this.cols)) {
      throw new Error('The number of rows or columns in the data does not match the range.');
    }
    values.forEach((line, r) => line.forEach((v, c) => this.sheet.set(this.row + r, this.col + c, v)));
    return this;
  }
  clearContent() {
    for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) this.sheet.set(this.row + r, this.col + c, '');
    return this;
  }
  setNumberFormat() { return this; }
  setFontWeight() { return this; }
}

export const testPassword = crypto.randomUUID();

export function createBackend({ familyCode = testPassword } = {}) {
  let src = fs.readFileSync(path.join(appDir, 'Code.gs'), 'utf8');
  const sheets = new Map();
  const spreadsheet = {
    getSheetByName: name => sheets.get(name) || null,
    insertSheet: name => {
      const sh = new FakeSheet(name);
      sheets.set(name, sh);
      return sh;
    },
  };
  const context = {
    console,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: name => name === 'FAMILY_PASSWORD' ? familyCode : null,
    }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => spreadsheet },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { getUuid: () => crypto.randomUUID() },
    Logger: { log() {} },
  };
  vm.createContext(context);
  vm.runInContext(src, context, { filename: 'Code.gs' });
  return {
    // JSON round trip mirrors what google.script.run and doPost do to return values.
    api: req => JSON.parse(JSON.stringify(context.api(req))),
    makeDraw: () => context.makeDraw_(),
    people: () => JSON.parse(JSON.stringify(context.people_())),
    sheets,
  };
}
