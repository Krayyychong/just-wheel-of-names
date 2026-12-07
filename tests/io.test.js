// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { serializeState, parseImport } from '../js/io.js';
import { createEmptyState } from '../js/state.js';

describe('serializeState', () => {
  it('produces parseable JSON for v2 state', () => {
    const s = { ...createEmptyState(), title: 'HEINZ' };
    const json = serializeState(s);
    expect(JSON.parse(json).title).toBe('HEINZ');
    expect(JSON.parse(json).version).toBe(2);
  });
});

describe('parseImport', () => {
  it('round-trips a valid v2 state', () => {
    const s = { ...createEmptyState(), title: 'HEINZ' };
    const r = parseImport(serializeState(s));
    expect(r.ok).toBe(true);
    expect(r.state.title).toBe('HEINZ');
  });

  it('rejects malformed JSON', () => {
    const r = parseImport('not json');
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/invalid json/i);
  });

  it('rejects v1 state (shape changed)', () => {
    const r = parseImport(JSON.stringify({ version: 1, entries: [], prizes: [] }));
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/version/i);
  });

  it('rejects missing required fields', () => {
    const r = parseImport(JSON.stringify({ version: 2 }));
    expect(r.ok).toBe(false);
  });
});
