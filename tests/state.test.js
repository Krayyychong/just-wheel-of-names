// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  createEmptyState,
  loadState,
  saveState,
  STORAGE_KEY,
  currentPool,
  pickWeightedWinner,
} from '../js/state.js';

describe('createEmptyState', () => {
  it('returns a well-formed empty state (v2 shape)', () => {
    const s = createEmptyState();
    expect(s.version).toBe(2);
    expect(s.title).toBe('');
    expect(s.columnMapping).toBeNull();
    expect(s.entries).toEqual([]);
    expect(s.contestants).toEqual([]);
    expect(s.prizes).toEqual([]);
    expect(s.currentPrizeIndex).toBe(0);
    expect(s.currentBatchIndex).toBe(0);
    expect(s.status).toBe('setup');
  });
});

describe('persistence', () => {
  beforeEach(() => localStorage.clear());

  it('returns an empty state when nothing is stored', () => {
    expect(loadState().entries).toEqual([]);
  });

  it('round-trips state through localStorage', () => {
    const s = { ...createEmptyState(), title: 'HEINZ 2026' };
    saveState(s);
    expect(loadState().title).toBe('HEINZ 2026');
  });

  it('returns empty state if stored JSON is corrupt', () => {
    localStorage.setItem(STORAGE_KEY, 'not json');
    expect(loadState().entries).toEqual([]);
  });

  it('discards old v1 state (returns fresh empty state)', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, entries: ['Alice'] }));
    expect(loadState().entries).toEqual([]);
    expect(loadState().version).toBe(2);
  });
});

describe('currentPool', () => {
  it('returns all entries when no one has won', () => {
    const s = {
      entries: [
        { id: 1, row: {}, contestantKey: 'a' },
        { id: 2, row: {}, contestantKey: 'b' },
      ],
      contestants: [
        { key: 'a', entryIds: [1], prizeWonId: null },
        { key: 'b', entryIds: [2], prizeWonId: null },
      ],
    };
    expect(currentPool(s)).toHaveLength(2);
  });

  it('excludes entries of contestants who have already won a prize', () => {
    const s = {
      entries: [
        { id: 1, row: {}, contestantKey: 'a' },
        { id: 2, row: {}, contestantKey: 'a' },
        { id: 3, row: {}, contestantKey: 'b' },
      ],
      contestants: [
        { key: 'a', entryIds: [1, 2], prizeWonId: 'p1' },
        { key: 'b', entryIds: [3], prizeWonId: null },
      ],
    };
    const pool = currentPool(s);
    expect(pool).toHaveLength(1);
    expect(pool[0].id).toBe(3);
  });
});

describe('pickWeightedWinner', () => {
  it('returns an entry whose contestant has not won', () => {
    const s = {
      entries: [
        { id: 1, row: {}, contestantKey: 'a' },
        { id: 2, row: {}, contestantKey: 'b' },
        { id: 3, row: {}, contestantKey: 'c' },
      ],
      contestants: [
        { key: 'a', entryIds: [1], prizeWonId: 'p1' },
        { key: 'b', entryIds: [2], prizeWonId: null },
        { key: 'c', entryIds: [3], prizeWonId: null },
      ],
    };
    for (let i = 0; i < 100; i++) {
      const winner = pickWeightedWinner(s);
      expect(['b', 'c']).toContain(winner.contestantKey);
    }
  });

  it('weights contestants by entry count (5x entries → ~5x wins)', () => {
    const entries = [];
    for (let i = 0; i < 50; i++) entries.push({ id: i, row: {}, contestantKey: 'heavy' });
    for (let i = 50; i < 60; i++) entries.push({ id: i, row: {}, contestantKey: 'light' });
    const s = {
      entries,
      contestants: [
        { key: 'heavy', entryIds: entries.filter(e => e.contestantKey === 'heavy').map(e => e.id), prizeWonId: null },
        { key: 'light', entryIds: entries.filter(e => e.contestantKey === 'light').map(e => e.id), prizeWonId: null },
      ],
    };
    let heavy = 0, light = 0;
    const iterations = 10000;
    for (let i = 0; i < iterations; i++) {
      const w = pickWeightedWinner(s);
      if (w.contestantKey === 'heavy') heavy++; else light++;
    }
    const ratio = heavy / light;
    expect(ratio).toBeGreaterThan(4.25);
    expect(ratio).toBeLessThan(5.75);
  });

  it('throws when pool is empty', () => {
    const s = { entries: [], contestants: [] };
    expect(() => pickWeightedWinner(s)).toThrow();
  });
});
