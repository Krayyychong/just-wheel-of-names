// @vitest-environment node
import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
globalThis.XLSX = XLSX;

import { parseWorkbookBytes, detectColumnMapping, workbookToEntries } from '../js/xlsx-io.js';

function makeWorkbookBytes(rows) {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
}

describe('parseWorkbookBytes', () => {
  it('reads the first sheet into { headers, rows }', () => {
    const bytes = makeWorkbookBytes([
      ['Name', 'IC', 'Phone'],
      ['Alice', '900101-14-1234', '0123456789'],
      ['Bob', '910202-10-5678', '0129876543'],
    ]);
    const result = parseWorkbookBytes(bytes);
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
