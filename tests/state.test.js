// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { createEmptyState, loadState, saveState, STORAGE_KEY } from '../js/state.js';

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
