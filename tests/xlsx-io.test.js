// @vitest-environment node
import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
globalThis.XLSX = XLSX;

import { readWorkbook, parseWorkbookSheet, detectColumnMapping, workbookToEntries } from '../js/xlsx-io.js';

function makeWorkbookBytes(rows) {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
}

function makeMultiSheetBytes(sheets) {
  // sheets: [{ name, rows }]
  const wb = XLSX.utils.book_new();
  for (const { name, rows } of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
}

describe('readWorkbook + parseWorkbookSheet', () => {
  it('reads the first sheet into { headers, rows }', () => {
    const bytes = makeWorkbookBytes([
      ['Name', 'IC', 'Phone'],
      ['Alice', '900101-14-1234', '0123456789'],
      ['Bob', '910202-10-5678', '0129876543'],
    ]);
    const { workbook, defaultSheet } = readWorkbook(bytes);
    const result = parseWorkbookSheet(workbook, defaultSheet);
    expect(result.headers).toEqual(['Name', 'IC', 'Phone']);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toEqual({ Name: 'Alice', IC: '900101-14-1234', Phone: '0123456789' });
  });
});

describe('detectColumnMapping', () => {
  it('detects Name / IC / Phone from common header variants', () => {
    const headers = ['No', 'Name', 'Contact', 'NRIC', 'Receipt'];
    const mapping = detectColumnMapping(headers);
    expect(mapping.nameColumn).toBe('Name');
    expect(mapping.identityColumns).toEqual(expect.arrayContaining(['Name', 'NRIC', 'Contact']));
    expect(mapping.displaySuffix).toEqual({ kind: 'last4', column: 'NRIC' });
  });

  it('falls back to no-suffix when there is no IC-like column', () => {
    const headers = ['Name', 'Email', 'Department'];
    const mapping = detectColumnMapping(headers);
    expect(mapping.nameColumn).toBe('Name');
    expect(mapping.displaySuffix).toEqual({ kind: 'none' });
  });

  it('nameColumn defaults to first column if nothing named "Name"', () => {
    const mapping = detectColumnMapping(['Participant', 'IC']);
    expect(mapping.nameColumn).toBe('Participant');
  });
});

describe('workbookToEntries', () => {
  it('converts rows into entries, assigning contestantKey from mapping', () => {
    const rows = [
      { Name: 'Alice', IC: '111', Phone: '999' },
      { Name: 'Alice', IC: '111', Phone: '999' },
      { Name: 'Bob', IC: '222', Phone: '888' },
    ];
    const mapping = {
      nameColumn: 'Name',
      identityColumns: ['Name', 'IC', 'Phone'],
      displaySuffix: { kind: 'last4', column: 'IC' },
    };
    const { entries, skipped } = workbookToEntries(rows, mapping);
    expect(entries).toHaveLength(3);
    expect(entries[0].contestantKey).toBe(entries[1].contestantKey);
    expect(entries[2].contestantKey).not.toBe(entries[0].contestantKey);
    expect(skipped).toHaveLength(0);
  });

  it('skips rows missing name or missing all identity columns besides name', () => {
    const rows = [
      { Name: 'Alice', IC: '111' },
      { Name: '', IC: '222' },
      { Name: 'Charlie' },
    ];
    const mapping = {
      nameColumn: 'Name',
      identityColumns: ['IC'],
      displaySuffix: { kind: 'none' },
    };
    const { entries, skipped } = workbookToEntries(rows, mapping);
    expect(entries).toHaveLength(1);
    expect(entries[0].row.Name).toBe('Alice');
    expect(skipped).toHaveLength(2);
  });
});

import { buildWinnersWorkbook, winnersFilename } from '../js/xlsx-io.js';

describe('buildWinnersWorkbook', () => {
  it('produces a workbook with correct columns and rows per winner', () => {
    const state = {
      prizes: [
        {
          id: 'pz1', name: 'Grand Prize', description: 'RM10000', quantity: 1,
          drawn: [{ batchIndex: 0, winnerKeys: ['a'], timestamp: 1700000000000 }]
        },
        {
          id: 'pz2', name: 'Consolation', description: 'Voucher', quantity: 2,
          drawn: [{ batchIndex: 0, winnerKeys: ['b', 'c'], timestamp: 1700000100000 }]
        },
      ],
      contestants: [
        { key: 'a', displayName: 'Alice', entryIds: [1] },
        { key: 'b', displayName: 'Bob', entryIds: [2] },
        { key: 'c', displayName: 'Charlie', entryIds: [3] },
      ],
      entries: [
        { id: 1, row: { Name: 'Alice', IC: '111', Phone: '999' }, contestantKey: 'a' },
        { id: 2, row: { Name: 'Bob', IC: '222', Phone: '888' }, contestantKey: 'b' },
        { id: 3, row: { Name: 'Charlie', IC: '333', Phone: '' }, contestantKey: 'c' },
      ],
      columnMapping: { nameColumn: 'Name', identityColumns: ['Name', 'IC', 'Phone'], displaySuffix: { kind: 'last4', column: 'IC' } },
    };
    const wb = buildWinnersWorkbook(state);
    const ws = wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1 });
    expect(aoa[0]).toEqual(['Prize #', 'Prize Name', 'Prize Description', 'Winner #', 'Name', 'IC', 'Phone', 'Drawn At']);
    expect(aoa).toHaveLength(4);
    expect(aoa[1].slice(0, 5)).toEqual([1, 'Grand Prize', 'RM10000', 1, 'Alice']);
    expect(aoa[2].slice(0, 5)).toEqual([2, 'Consolation', 'Voucher', 1, 'Bob']);
  });

  it('skips prizes with no drawn batches', () => {
    const state = {
      prizes: [{ id: 'pz1', name: 'Grand', description: '', quantity: 1, drawn: [] }],
      contestants: [], entries: [],
      columnMapping: { nameColumn: 'Name', identityColumns: ['Name'], displaySuffix: { kind: 'none' } },
    };
    const wb = buildWinnersWorkbook(state);
    const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
    expect(aoa).toHaveLength(1);
  });
});

describe('winnersFilename', () => {
  it('sanitizes the event title and appends timestamp', () => {
    const name = winnersFilename('HEINZ Contest 2026!', new Date(2026, 11, 7, 15, 30));
    expect(name).toMatch(/^HEINZ_Contest_2026_-winners-20261207-1530\.xlsx$/);
  });

  it('falls back to "event" for empty title', () => {
    const name = winnersFilename('', new Date(2026, 11, 7, 15, 30));
    expect(name).toMatch(/^event-winners-/);
  });
});

describe('readWorkbook + parseWorkbookSheet with title rows', () => {
  it('skips leading title/metadata rows and finds the real header row', () => {
    const bytes = makeWorkbookBytes([
      ['HEINZ Great Taste Contest'],
      ['Contest No: 011-3302 6020'],
      ['Product: HEINZ'],
      [''],
      ['No', 'Name', 'Contact', 'IC'],
      ['1', 'Alice', '019-111', '900101-14-1234'],
      ['2', 'Bob', '019-222', '910202-10-5678'],
    ]);
    const { workbook, defaultSheet } = readWorkbook(bytes);
    const result = parseWorkbookSheet(workbook, defaultSheet);
    expect(result.headers).toEqual(['No', 'Name', 'Contact', 'IC']);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({ Name: 'Alice', IC: '900101-14-1234' });
  });
});

describe('readWorkbook', () => {
  it('returns sheetNames and defaultSheet for a single-sheet workbook', () => {
    const bytes = makeWorkbookBytes([
      ['Name', 'IC'],
      ['Alice', '111'],
    ]);
    const { workbook, sheetNames, defaultSheet } = readWorkbook(bytes);
    expect(sheetNames).toEqual(['Sheet1']);
    expect(defaultSheet).toBe('Sheet1');
    expect(workbook).toBeDefined();
  });

  it('returns all sheet names for a multi-sheet workbook', () => {
    const bytes = makeMultiSheetBytes([
      { name: 'Summary', rows: [['Total'], [100]] },
      { name: 'Entries', rows: [['Name', 'IC'], ['Alice', '111']] },
    ]);
    const { sheetNames, defaultSheet } = readWorkbook(bytes);
    expect(sheetNames).toEqual(['Summary', 'Entries']);
    expect(defaultSheet).toBe('Summary');
  });

  it('defaultSheet skips leading empty sheets', () => {
    const bytes = makeMultiSheetBytes([
      { name: 'Blank', rows: [] },
      { name: 'Data', rows: [['Name'], ['Alice']] },
    ]);
    const { defaultSheet } = readWorkbook(bytes);
    expect(defaultSheet).toBe('Data');
  });

  it('defaultSheet falls back to sheet 0 when all sheets are empty', () => {
    const bytes = makeMultiSheetBytes([
      { name: 'A', rows: [] },
      { name: 'B', rows: [] },
    ]);
    const { defaultSheet } = readWorkbook(bytes);
    expect(defaultSheet).toBe('A');
  });
});

describe('parseWorkbookSheet', () => {
  it('parses headers and rows from a named sheet', () => {
    const bytes = makeMultiSheetBytes([
      { name: 'Summary', rows: [['Total'], [100]] },
      { name: 'Entries', rows: [['Name', 'IC'], ['Alice', '111']] },
    ]);
    const { workbook } = readWorkbook(bytes);
    const result = parseWorkbookSheet(workbook, 'Entries');
    expect(result.headers).toEqual(['Name', 'IC']);
    expect(result.rows).toEqual([{ Name: 'Alice', IC: '111' }]);
  });

  it('applies header-row detection on the selected sheet', () => {
    const bytes = makeMultiSheetBytes([
      { name: 'Entries', rows: [
        ['HEINZ Contest'],
        [''],
        ['Name', 'IC'],
        ['Alice', '111'],
      ] },
    ]);
    const { workbook } = readWorkbook(bytes);
    const result = parseWorkbookSheet(workbook, 'Entries');
    expect(result.headers).toEqual(['Name', 'IC']);
    expect(result.rows).toHaveLength(1);
  });

  it('returns empty headers/rows for an empty sheet', () => {
    const bytes = makeMultiSheetBytes([
      { name: 'Empty', rows: [] },
    ]);
    const { workbook } = readWorkbook(bytes);
    const result = parseWorkbookSheet(workbook, 'Empty');
    expect(result.headers).toEqual([]);
    expect(result.rows).toEqual([]);
  });
});
