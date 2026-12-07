import { describe, it, expect } from 'vitest';
import { normalizeField, buildContestantKey, dedupeIntoContestants } from '../js/identity.js';

describe('normalizeField', () => {
  it('trims leading and trailing whitespace', () => {
    expect(normalizeField('  John  ')).toBe('john');
  });
  it('collapses internal whitespace to a single space', () => {
    expect(normalizeField('John   Tan')).toBe('john tan');
  });
  it('lowercases', () => {
    expect(normalizeField('ALICE')).toBe('alice');
  });
  it('returns empty string for null / undefined', () => {
    expect(normalizeField(null)).toBe('');
    expect(normalizeField(undefined)).toBe('');
  });
  it('coerces numbers to strings', () => {
    expect(normalizeField(12345)).toBe('12345');
  });
});

describe('buildContestantKey', () => {
  it('joins identity fields with pipe', () => {
    const row = { Name: 'John Tan', IC: '900101-14-1234', Phone: '0123456789' };
    expect(buildContestantKey(row, ['Name', 'IC', 'Phone']))
      .toBe('john tan|900101-14-1234|0123456789');
  });
  it('treats missing fields as empty strings', () => {
    const row = { Name: 'John Tan', IC: '900101-14-1234' };
    expect(buildContestantKey(row, ['Name', 'IC', 'Phone']))
      .toBe('john tan|900101-14-1234|');
  });
  it('normalizes each field before joining', () => {
    const row = { Name: '  John   Tan ', IC: '900101-14-1234' };
    expect(buildContestantKey(row, ['Name', 'IC']))
      .toBe('john tan|900101-14-1234');
  });
});

describe('dedupeIntoContestants', () => {
  const mapping = {
    nameColumn: 'Name',
    identityColumns: ['Name', 'IC', 'Phone'],
    displaySuffix: { kind: 'last4', column: 'IC' },
  };

  it('returns one contestant per unique composite key with aggregated entry ids', () => {
    const entries = [
      { id: 1, row: { Name: 'John Tan', IC: '900101-14-1234', Phone: '0123456789' } },
      { id: 2, row: { Name: 'JOHN TAN', IC: '900101-14-1234', Phone: '0123456789' } },
      { id: 3, row: { Name: 'Alice Chen', IC: '910202-10-5678', Phone: '0129876543' } },
    ];
    const contestants = dedupeIntoContestants(entries, mapping);
    expect(contestants).toHaveLength(2);
    const john = contestants.find(c => c.displayName.toLowerCase().includes('john'));
    expect(john.entryIds).toEqual([1, 2]);
    const alice = contestants.find(c => c.displayName.toLowerCase().includes('alice'));
    expect(alice.entryIds).toEqual([3]);
  });

  it('attaches display label with last-4 IC suffix', () => {
    const entries = [
      { id: 1, row: { Name: 'John Tan', IC: '900101-14-1234', Phone: '0123456789' } },
    ];
    const [c] = dedupeIntoContestants(entries, mapping);
    expect(c.displayName).toBe('John Tan');
    expect(c.displaySuffix).toBe('****1234');
  });

  it('uses "None" suffix when mapping says so', () => {
    const entries = [{ id: 1, row: { Name: 'John' } }];
    const [c] = dedupeIntoContestants(entries, {
      nameColumn: 'Name',
      identityColumns: ['Name'],
      displaySuffix: { kind: 'none' },
    });
    expect(c.displaySuffix).toBe('');
  });

  it('supports arbitrary column as suffix (for non-Malaysia events)', () => {
    const entries = [{ id: 1, row: { Name: 'Jane', Dept: 'Engineering' } }];
    const [c] = dedupeIntoContestants(entries, {
      nameColumn: 'Name',
      identityColumns: ['Name'],
      displaySuffix: { kind: 'column', column: 'Dept' },
    });
    expect(c.displaySuffix).toBe('Engineering');
  });
});
