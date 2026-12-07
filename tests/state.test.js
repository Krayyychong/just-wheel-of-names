// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  createEmptyState,
  loadState,
  saveState,
  STORAGE_KEY,
  currentPool,
  pickWeightedWinner,
  drawBatch,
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

describe('drawBatch', () => {
  function makeState() {
    const entries = [];
    const contestants = [];
    for (let i = 0; i < 10; i++) {
      const key = 'c' + i;
      entries.push({ id: i, row: { Name: 'Name' + i }, contestantKey: key });
      contestants.push({ key, displayName: 'Name' + i, displaySuffix: '', entryIds: [i], prizeWonId: null });
    }
    return {
      entries,
      contestants,
      prizes: [{ id: 'pz1', name: 'Consolation', description: '', quantity: 5, defaultBatchSize: 5, drawn: [] }],
      currentPrizeIndex: 0,
      currentBatchIndex: 0,
    };
  }

  it('draws N unique contestants and marks them with the prize id', () => {
    const s = makeState();
    const result = drawBatch(s, 5);
    expect(result.winners).toHaveLength(5);
    const keys = result.winners.map(w => w.contestantKey);
    expect(new Set(keys).size).toBe(5);
    for (const key of keys) {
      const c = s.contestants.find(x => x.key === key);
      expect(c.prizeWonId).toBe('pz1');
    }
  });

  it('records the batch in prize.drawn with a timestamp', () => {
    const s = makeState();
    drawBatch(s, 3);
    expect(s.prizes[0].drawn).toHaveLength(1);
    expect(s.prizes[0].drawn[0].batchIndex).toBe(0);
    expect(s.prizes[0].drawn[0].winnerKeys).toHaveLength(3);
    expect(typeof s.prizes[0].drawn[0].timestamp).toBe('number');
  });

  it('increments currentBatchIndex', () => {
    const s = makeState();
    drawBatch(s, 2);
    expect(s.currentBatchIndex).toBe(1);
    drawBatch(s, 2);
    expect(s.currentBatchIndex).toBe(2);
  });

  it('caps batch size at pool.size (pool exhaustion)', () => {
    const s = makeState();
    for (let i = 0; i < 7; i++) s.contestants[i].prizeWonId = 'other';
    const result = drawBatch(s, 5);
    expect(result.winners).toHaveLength(3);
    expect(result.poolExhausted).toBe(true);
  });

  it('prevents the same contestant from winning twice within a batch (weighted case)', () => {
    const entries = [];
    for (let i = 0; i < 100; i++) entries.push({ id: i, row: {}, contestantKey: 'heavy' });
    entries.push({ id: 100, row: {}, contestantKey: 'a' });
    entries.push({ id: 101, row: {}, contestantKey: 'b' });
    entries.push({ id: 102, row: {}, contestantKey: 'c' });
    const contestants = [
      { key: 'heavy', entryIds: Array.from({length: 100}, (_, i) => i), prizeWonId: null },
      { key: 'a', entryIds: [100], prizeWonId: null },
      { key: 'b', entryIds: [101], prizeWonId: null },
      { key: 'c', entryIds: [102], prizeWonId: null },
    ];
    const s = {
      entries, contestants,
      prizes: [{ id: 'pz1', name: 'P', description: '', quantity: 4, defaultBatchSize: 4, drawn: [] }],
      currentPrizeIndex: 0, currentBatchIndex: 0,
    };
    const result = drawBatch(s, 4);
    const keys = result.winners.map(w => w.contestantKey);
    expect(new Set(keys).size).toBe(4);
  });
});

import {
  undoLastBatch,
  advancePrize,
  isEventComplete,
  winnersDrawnForPrize,
  remainingForPrize,
} from '../js/state.js';

describe('undoLastBatch', () => {
  it('restores contestants to the pool and removes the last batch entry', () => {
    const s = {
      entries: [
        { id: 1, row: {}, contestantKey: 'a' },
        { id: 2, row: {}, contestantKey: 'b' },
      ],
      contestants: [
        { key: 'a', entryIds: [1], prizeWonId: 'pz1' },
        { key: 'b', entryIds: [2], prizeWonId: null },
      ],
      prizes: [{ id: 'pz1', name: 'P', description: '', quantity: 1, defaultBatchSize: 1,
                drawn: [{ batchIndex: 0, winnerKeys: ['a'], timestamp: 1 }] }],
      currentPrizeIndex: 0,
      currentBatchIndex: 1,
    };
    undoLastBatch(s);
    expect(s.contestants[0].prizeWonId).toBeNull();
    expect(s.prizes[0].drawn).toHaveLength(0);
    expect(s.currentBatchIndex).toBe(0);
  });
});

describe('advancePrize', () => {
  it('increments currentPrizeIndex and resets currentBatchIndex', () => {
    const s = { currentPrizeIndex: 0, currentBatchIndex: 3, prizes: [{}, {}] };
    advancePrize(s);
    expect(s.currentPrizeIndex).toBe(1);
    expect(s.currentBatchIndex).toBe(0);
  });
});

describe('isEventComplete', () => {
  it('false when a prize has undrawn quantity', () => {
    const s = {
      currentPrizeIndex: 0,
      prizes: [{ quantity: 5, drawn: [{ winnerKeys: ['a', 'b'] }] }],
    };
    expect(isEventComplete(s)).toBe(false);
  });
  it('true when all prizes exhausted their quantity', () => {
    const s = {
      currentPrizeIndex: 1,
      prizes: [
        { quantity: 2, drawn: [{ winnerKeys: ['a', 'b'] }] },
        { quantity: 1, drawn: [{ winnerKeys: ['c'] }] },
      ],
    };
    expect(isEventComplete(s)).toBe(true);
  });
});

describe('winnersDrawnForPrize / remainingForPrize', () => {
  it('sum winnerKeys across all batches', () => {
    const p = { quantity: 10, drawn: [{ winnerKeys: ['a','b','c'] }, { winnerKeys: ['d'] }] };
    expect(winnersDrawnForPrize(p)).toBe(4);
    expect(remainingForPrize(p)).toBe(6);
  });
});

import { vi } from 'vitest';
import { debouncedSave } from '../js/state.js';

describe('debouncedSave', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });

  it('coalesces multiple rapid calls into one write', () => {
    const s1 = { ...createEmptyState(), title: 'v1' };
    const s2 = { ...createEmptyState(), title: 'v2' };
    const s3 = { ...createEmptyState(), title: 'v3' };
    debouncedSave(s1);
    debouncedSave(s2);
    debouncedSave(s3);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    vi.advanceTimersByTime(250);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)).title).toBe('v3');
    vi.useRealTimers();
  });
});
