# Pickwheel Weighted-Draw Redesign — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the Pickwheel app so it imports xlsx entry lists with weighted contestants (multiple rows = higher odds), supports multi-pax prizes drawn in batches, replaces the wheel with a slot-machine / flash-tile picker, and exports winners as an xlsx file. The Manual/Random preset feature is removed in this redesign (deferred — see Section 15).

**Architecture:** Vanilla-JS single-page app. Keep the existing 2-view (Setup / Live) structure and module boundaries. New data model separates **entries** (one row from xlsx = one lottery ticket, what's sampled) from **contestants** (unique people by composite identity, what gets permanently removed when someone wins).

**Tech Stack:** Vanilla JS (ES modules), vanilla CSS, vitest + jsdom, SheetJS (`xlsx`) for xlsx parse + write. No bundler; files served statically.

**Reference spec:** `docs/superpowers/specs/2026-12-07-weighted-draw-redesign-design.md`

---

## File Structure

### New files
| Path | Responsibility |
|---|---|
| `js/identity.js` | Field normalization + composite contestant key derivation + contestant deduplication |
| `js/xlsx-io.js` | xlsx/xls/csv parsing (via SheetJS), header auto-detection, winners workbook builder |
| `js/picker.js` | Vertical slot-machine animation (batch=1) + flash-tile grid animation (batch 2–20), grid-shape helper |
| `tests/identity.test.js` | Unit tests for identity module |
| `tests/xlsx-io.test.js` | Unit tests for xlsx parse + winners export |
| `tests/picker.test.js` | Light tests for grid-shape helper (animations tested manually) |

### Modified files
| Path | Change |
|---|---|
| `package.json` | Add `xlsx` dependency |
| `js/state.js` | New `EventState` shape; weighted single-winner draw; batch draw with within-event uniqueness; re-draw / undo; global debounce |
| `js/setup.js` | Replace Names/CSV tabs with xlsx dropzone + column mapping; add event title input; prize rows get qty + default batch size; remove Manual/Random toggle |
| `js/live.js` | Replace single-spin wheel flow with batch draws, picker integration, footer controls (draw/continue/re-draw/download/exit), end-of-event screen |
| `js/io.js` | Keep JSON export/import but update for new state shape |
| `js/app.js` | Wire new flows; detect mid-event resume with new shape |
| `index.html` | Rewrite setup and live view markup |
| `css/style.css` | New styles: dropzone, mapping controls, prize row, slot machine, flash tiles, control bar, end-of-event screen |
| `tests/state.test.js` | Rewrite for new state shape and draw logic |
| `tests/io.test.js` | Update for new state shape |

### Unchanged (kept in tree, unreferenced)
- `js/wheel.js`
- `tests/wheel.test.js`

### Branch
Work directly on `main`. The spec has already been committed to `main`. Each task below ends with a commit so the history reads cleanly.

---

## Testing conventions

- All tests run under vitest. Use `// @vitest-environment jsdom` at the top of any test that touches `document` or `localStorage`.
- Before marking a task complete: `npm test` must pass end-to-end (not just the new test).
- Run a specific test: `npx vitest run tests/<file>.test.js -t '<test name>'`.
- For manual QA tasks, start a local server from the project root: `python3 -m http.server 8765` then open `http://localhost:8765`.

---

## Task 1: Install SheetJS dependency

**Files:**
- Modify: `package.json`
- Create: `package-lock.json` (auto)

- [ ] **Step 1: Add `xlsx` to dependencies**

Edit `package.json` and add a `dependencies` block (currently the file only has `devDependencies`). The `xlsx` package is a runtime dependency because the browser loads it at runtime.

```json
{
  "name": "wheel-of-names",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "dependencies": {
    "xlsx": "^0.18.5"
  },
  "devDependencies": {
    "vitest": "^2.1.0",
    "jsdom": "^25.0.0"
  }
}
```

- [ ] **Step 2: Install**

Run: `npm install`
Expected: creates/updates `package-lock.json` and installs `xlsx` into `node_modules/`.

- [ ] **Step 3: Verify the package is importable from the browser path we'll use**

The browser will load xlsx from `node_modules/xlsx/dist/xlsx.full.min.js` via a `<script>` tag (since we have no bundler). Confirm the file exists:

Run: `ls node_modules/xlsx/dist/xlsx.full.min.js`
Expected: file exists, no error.

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore: add SheetJS (xlsx) dependency for xlsx import and winners export"
```

---

## Task 2: Identity module — normalization and contestant key

**Files:**
- Create: `js/identity.js`
- Create: `tests/identity.test.js`

- [ ] **Step 1: Write the failing tests**

Create `tests/identity.test.js`:

```javascript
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/identity.test.js`
Expected: fails with "Cannot find module '../js/identity.js'".

- [ ] **Step 3: Implement `js/identity.js`**

```javascript
export function normalizeField(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim().replace(/\s+/g, ' ').toLowerCase();
}

export function buildContestantKey(row, identityColumns) {
  return identityColumns.map(col => normalizeField(row[col])).join('|');
}

function buildDisplaySuffix(row, spec) {
  if (!spec || spec.kind === 'none') return '';
  const raw = row[spec.column];
  if (raw === null || raw === undefined) return '';
  const str = String(raw).trim();
  if (spec.kind === 'last4') {
    const digits = str.replace(/\D/g, '');
    return digits.length >= 4 ? '****' + digits.slice(-4) : '****' + digits;
  }
  if (spec.kind === 'full') return str;
  // kind === 'column'
  return str;
}

export function dedupeIntoContestants(entries, mapping) {
  const byKey = new Map();
  for (const entry of entries) {
    const key = buildContestantKey(entry.row, mapping.identityColumns);
    if (!byKey.has(key)) {
      byKey.set(key, {
        key,
        displayName: String(entry.row[mapping.nameColumn] ?? '').trim(),
        displaySuffix: buildDisplaySuffix(entry.row, mapping.displaySuffix),
        entryIds: [],
        prizeWonId: null,
      });
    }
    byKey.get(key).entryIds.push(entry.id);
  }
  return [...byKey.values()];
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/identity.test.js`
Expected: all pass.

- [ ] **Step 5: Run full suite**

Run: `npm test`
Expected: all existing tests still pass (nothing else touched).

- [ ] **Step 6: Commit**

```bash
git add js/identity.js tests/identity.test.js
git commit -m "feat: add identity module for contestant deduplication"
```

---

## Task 3: New state shape — empty state and migration

**Files:**
- Modify: `js/state.js`
- Modify: `tests/state.test.js`

The old state shape is being fully replaced. Existing autosaved state (from the old wheel app) is `version: 1` — the new shape bumps to `version: 2` so old state is detected and discarded on load (operator sees a fresh setup page, which is fine — this is a redesign, not an upgrade).

- [ ] **Step 1: Delete the old `tests/state.test.js` and write the new one**

Replace the whole file with:

```javascript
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/state.test.js`
Expected: existing tests fail because state shape is wrong (and because they reference deleted fields like `winners`).

- [ ] **Step 3: Rewrite `js/state.js`** (initial version — more functions added in subsequent tasks)

```javascript
export const STORAGE_KEY = 'pickwheel.state.v2';

export function createEmptyState() {
  return {
    version: 2,
    title: '',
    columnMapping: null, // { nameColumn, identityColumns, displaySuffix }
    entries: [],         // [{ id, row, contestantKey }]
    contestants: [],     // [{ key, displayName, displaySuffix, entryIds, prizeWonId }]
    prizes: [],          // [{ id, name, description, quantity, defaultBatchSize, drawn: [] }]
    currentPrizeIndex: 0,
    currentBatchIndex: 0,
    status: 'setup',     // 'setup' | 'live' | 'done'
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyState();
    const parsed = JSON.parse(raw);
    if (parsed?.version !== 2) return createEmptyState();
    return parsed;
  } catch {
    return createEmptyState();
  }
}

export function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}
```

- [ ] **Step 4: Run tests — should pass**

Run: `npx vitest run tests/state.test.js`
Expected: all pass.

- [ ] **Step 5: Run full suite — existing tests will now fail (expected, fixed in later tasks)**

Run: `npm test`
Expected: `tests/io.test.js` still passes for now (serializeState/parseImport still work on whatever object shape), but setup.js/live.js/app.js imports will break IF we had tests for them. Since we don't, just confirm state.test.js passes and move on. Note any other failures — we'll fix them as we rebuild the affected modules.

- [ ] **Step 6: Commit**

```bash
git add js/state.js tests/state.test.js
git commit -m "feat: new state shape (v2) for weighted-draw redesign"
```

---

## Task 4: Weighted single-winner draw

**Files:**
- Modify: `js/state.js`
- Modify: `tests/state.test.js`

The core draw logic. Entries are sampled uniformly at random — weighting is implicit because contestants with more entries have more rows.

- [ ] **Step 1: Append failing tests to `tests/state.test.js`**

```javascript
import { pickWeightedWinner, currentPool } from '../js/state.js';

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
    // Make 'heavy' have 50 entries, 'light' have 10 entries. Draw many times.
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
    // Expected ratio 50:10 = 5:1. Allow 15% tolerance.
    const ratio = heavy / light;
    expect(ratio).toBeGreaterThan(4.25);
    expect(ratio).toBeLessThan(5.75);
  });

  it('throws when pool is empty', () => {
    const s = { entries: [], contestants: [] };
    expect(() => pickWeightedWinner(s)).toThrow();
  });
});
```

- [ ] **Step 2: Run — expect failure**

Run: `npx vitest run tests/state.test.js -t 'pickWeightedWinner'`
Expected: fails because `pickWeightedWinner` doesn't exist.

- [ ] **Step 3: Implement in `js/state.js`**

Append to `js/state.js`:

```javascript
export function currentPool(state) {
  const excludedKeys = new Set(
    state.contestants.filter(c => c.prizeWonId !== null).map(c => c.key)
  );
  return state.entries.filter(e => !excludedKeys.has(e.contestantKey));
}

export function pickWeightedWinner(state) {
  const pool = currentPool(state);
  if (pool.length === 0) throw new Error('Pool is empty — no eligible contestants');
  const idx = Math.floor(Math.random() * pool.length);
  return pool[idx];
}
```

- [ ] **Step 4: Run tests**

Run: `npx vitest run tests/state.test.js`
Expected: all pass. The 10,000-iteration chi-squared-ish test may take ~500ms; that's fine.

- [ ] **Step 5: Commit**

```bash
git add js/state.js tests/state.test.js
git commit -m "feat: weighted single-winner draw from current pool"
```

---

## Task 5: Batch draw with within-event uniqueness

**Files:**
- Modify: `js/state.js`
- Modify: `tests/state.test.js`

A batch draw loops the single-winner draw N times. Because each winner is marked with `prizeWonId` before the next pick, `currentPool` automatically excludes them, guaranteeing uniqueness.

- [ ] **Step 1: Append failing tests**

```javascript
import { drawBatch } from '../js/state.js';

describe('drawBatch', () => {
  function makeState() {
    // 10 contestants, 1 entry each (simple case)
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
    // Pre-mark 7 contestants as having won; only 3 left
    for (let i = 0; i < 7; i++) s.contestants[i].prizeWonId = 'other';
    const result = drawBatch(s, 5);
    expect(result.winners).toHaveLength(3);
    expect(result.poolExhausted).toBe(true);
  });

  it('prevents the same contestant from winning twice within a batch (weighted case)', () => {
    // One contestant with 100 entries, three with 1 each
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
    expect(new Set(keys).size).toBe(4); // all 4 unique even though 'heavy' dominates
  });
});
```

- [ ] **Step 2: Run — fail**

Run: `npx vitest run tests/state.test.js -t 'drawBatch'`
Expected: fails because `drawBatch` doesn't exist.

- [ ] **Step 3: Implement in `js/state.js`**

```javascript
export function drawBatch(state, requestedSize) {
  const prize = state.prizes[state.currentPrizeIndex];
  if (!prize) throw new Error('No current prize');

  const winners = [];
  let poolExhausted = false;
  for (let i = 0; i < requestedSize; i++) {
    const pool = currentPool(state);
    if (pool.length === 0) {
      poolExhausted = true;
      break;
    }
    const winnerEntry = pool[Math.floor(Math.random() * pool.length)];
    const contestant = state.contestants.find(c => c.key === winnerEntry.contestantKey);
    contestant.prizeWonId = prize.id;
    winners.push(winnerEntry);
  }

  prize.drawn.push({
    batchIndex: state.currentBatchIndex,
    winnerKeys: winners.map(w => w.contestantKey),
    timestamp: Date.now(),
  });
  state.currentBatchIndex += 1;

  return { winners, poolExhausted };
}
```

- [ ] **Step 4: Run tests**

Run: `npx vitest run tests/state.test.js`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add js/state.js tests/state.test.js
git commit -m "feat: batch draw with within-event uniqueness and pool exhaustion handling"
```

---

## Task 6: Re-draw / undo last batch; advance to next prize; detect end of event

**Files:**
- Modify: `js/state.js`
- Modify: `tests/state.test.js`

- [ ] **Step 1: Append failing tests**

```javascript
import { undoLastBatch, advancePrize, isEventComplete } from '../js/state.js';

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
```

- [ ] **Step 2: Run — fail, then implement**

```javascript
export function undoLastBatch(state) {
  const prize = state.prizes[state.currentPrizeIndex];
  if (!prize || prize.drawn.length === 0) return;
  const last = prize.drawn.pop();
  for (const key of last.winnerKeys) {
    const c = state.contestants.find(x => x.key === key);
    if (c) c.prizeWonId = null;
  }
  state.currentBatchIndex = Math.max(0, state.currentBatchIndex - 1);
}

export function advancePrize(state) {
  state.currentPrizeIndex += 1;
  state.currentBatchIndex = 0;
}

export function isEventComplete(state) {
  return state.prizes.every(p => {
    const drawn = p.drawn.reduce((sum, b) => sum + b.winnerKeys.length, 0);
    return drawn >= p.quantity;
  });
}

export function winnersDrawnForPrize(prize) {
  return prize.drawn.reduce((sum, b) => sum + b.winnerKeys.length, 0);
}

export function remainingForPrize(prize) {
  return prize.quantity - winnersDrawnForPrize(prize);
}
```

(Added `winnersDrawnForPrize` and `remainingForPrize` as helpers used later by `live.js`.)

- [ ] **Step 3: Run tests, commit**

Run: `npm test`
Expected: all pass.

```bash
git add js/state.js tests/state.test.js
git commit -m "feat: undo last batch, advance prize, event-complete check"
```

---

## Task 7: Global-debounced autosave

**Files:**
- Modify: `js/state.js`
- Modify: `tests/state.test.js`

- [ ] **Step 1: Append failing test (use fake timers)**

```javascript
import { describe as d2, it as i2, expect as e2, vi } from 'vitest';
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
```

- [ ] **Step 2: Implement in `js/state.js`**

```javascript
let _saveTimer = null;
let _pendingState = null;
export function debouncedSave(state, delay = 250) {
  _pendingState = state;
  if (_saveTimer) clearTimeout(_saveTimer);
  _saveTimer = setTimeout(() => {
    saveState(_pendingState);
    _saveTimer = null;
    _pendingState = null;
  }, delay);
}
```

- [ ] **Step 3: Run tests, commit**

Run: `npm test`
Expected: all pass.

```bash
git add js/state.js tests/state.test.js
git commit -m "feat: global-debounced autosave (250ms)"
```

---

## Task 8: xlsx import module — parse workbook + header detection

**Files:**
- Create: `js/xlsx-io.js`
- Create: `tests/xlsx-io.test.js`

SheetJS is browser-global as `XLSX` when loaded via the `<script>` tag we'll add in index.html. For Node tests we import it as a module.

- [ ] **Step 1: Write failing tests**

```javascript
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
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
      { Name: 'Alice', IC: '111', Phone: '999' }, // dup → same contestantKey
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

  it('skips rows missing name or missing all identity columns', () => {
    const rows = [
      { Name: 'Alice', IC: '111' },
      { Name: '', IC: '222' },        // skipped — no name
      { Name: 'Charlie' },             // skipped — no identity values besides name (fine if Name is identity col)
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
    expect(skipped[0].reason).toMatch(/name/i);
  });
});
```

- [ ] **Step 2: Implement `js/xlsx-io.js`**

```javascript
// In the browser, XLSX is loaded as a global via <script>. In tests, we import it.
// Inside the module we read from globalThis.XLSX if present (browser), else expect
// callers to have imported it. For the parse function, callers supply the lib.
// Simpler: make parseWorkbookBytes accept an XLSX lib. But cleanest for both
// environments: use a dynamic import fallback.

function getXLSX() {
  if (typeof globalThis.XLSX !== 'undefined') return globalThis.XLSX;
  // In test / Node, synchronous require isn't available in ESM. Callers that
  // need parseWorkbookBytes in Node should import xlsx themselves and pass it,
  // or we lazily require it. Use the test-friendly path: throw a helpful error
  // if neither is available — the test file imports * as XLSX from 'xlsx' and
  // sets it on globalThis before calling.
  throw new Error('XLSX library not available. Load it via <script> or set globalThis.XLSX.');
}

export function parseWorkbookBytes(bytes) {
  const XLSX = getXLSX();
  const wb = XLSX.read(bytes, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];
  const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
  if (aoa.length === 0) return { headers: [], rows: [] };
  const headers = aoa[0].map(h => String(h ?? '').trim());
  const rows = aoa.slice(1).map(row => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = row[i] ?? ''; });
    return obj;
  });
  return { headers, rows };
}

const NAME_PATTERNS = [/^name$/i, /^full\s*name$/i, /^participant$/i];
const IC_PATTERNS = [/^ic$/i, /^nric$/i, /^ic\s*(no|number|num)$/i, /^identity/i];
const PHONE_PATTERNS = [/^phone$/i, /^contact$/i, /^mobile$/i, /^tel/i, /^hp$/i];

function matchAny(str, patterns) {
  return patterns.some(p => p.test(str));
}

export function detectColumnMapping(headers) {
  const nameCol = headers.find(h => matchAny(h, NAME_PATTERNS)) || headers[0] || '';
  const icCol = headers.find(h => matchAny(h, IC_PATTERNS));
  const phoneCol = headers.find(h => matchAny(h, PHONE_PATTERNS));

  const identityColumns = [nameCol];
  if (icCol) identityColumns.push(icCol);
  if (phoneCol) identityColumns.push(phoneCol);

  const displaySuffix = icCol
    ? { kind: 'last4', column: icCol }
    : { kind: 'none' };

  return { nameColumn: nameCol, identityColumns, displaySuffix };
}

import { buildContestantKey, normalizeField } from './identity.js';

export function workbookToEntries(rows, mapping) {
  const entries = [];
  const skipped = [];
  let nextId = 1;
  for (const row of rows) {
    const nameVal = String(row[mapping.nameColumn] ?? '').trim();
    if (!nameVal) {
      skipped.push({ row, reason: 'missing name' });
      continue;
    }
    // Need at least one non-name identity column populated, OR name alone must be sufficient
    // Simplification: if identityColumns is just [name], then name alone is enough. Otherwise
    // require at least one other identity column to be present.
    const nonNameId = mapping.identityColumns.filter(c => c !== mapping.nameColumn);
    if (nonNameId.length > 0) {
      const anyPresent = nonNameId.some(c => normalizeField(row[c]) !== '');
      if (!anyPresent) {
        skipped.push({ row, reason: 'missing all identity columns besides name' });
        continue;
      }
    }
    entries.push({
      id: nextId++,
      row,
      contestantKey: buildContestantKey(row, mapping.identityColumns),
    });
  }
  return { entries, skipped };
}
```

- [ ] **Step 3: Make XLSX available in tests**

In `tests/xlsx-io.test.js`, add before the describe blocks:

```javascript
import * as XLSX from 'xlsx';
globalThis.XLSX = XLSX;
```

(This ensures `getXLSX()` inside the module returns the imported xlsx in the Node test environment.)

- [ ] **Step 4: Run tests**

Run: `npx vitest run tests/xlsx-io.test.js`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add js/xlsx-io.js tests/xlsx-io.test.js
git commit -m "feat: xlsx workbook parse + column mapping auto-detection"
```

---

## Task 9: xlsx winners export

**Files:**
- Modify: `js/xlsx-io.js`
- Modify: `tests/xlsx-io.test.js`

- [ ] **Step 1: Append failing tests**

```javascript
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
    expect(aoa).toHaveLength(4); // header + 3 winners
    expect(aoa[1].slice(0, 5)).toEqual([1, 'Grand Prize', 'RM10000', 1, 'Alice']);
    expect(aoa[2].slice(0, 5)).toEqual([2, 'Consolation', 'Voucher', 1, 'Bob']);
  });

  it('skips prizes with no drawn batches (omits unfinished prizes gracefully)', () => {
    const state = {
      prizes: [{ id: 'pz1', name: 'Grand', description: '', quantity: 1, drawn: [] }],
      contestants: [], entries: [],
      columnMapping: { nameColumn: 'Name', identityColumns: ['Name'], displaySuffix: { kind: 'none' } },
    };
    const wb = buildWinnersWorkbook(state);
    const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
    expect(aoa).toHaveLength(1); // just headers
  });
});

describe('winnersFilename', () => {
  it('sanitizes the event title and appends timestamp', () => {
    const name = winnersFilename('HEINZ Contest 2026!', new Date('2026-12-07T15:30:00Z'));
    expect(name).toMatch(/^HEINZ_Contest_2026_-winners-\d{8}-\d{4}\.xlsx$/);
  });

  it('falls back to "event" for empty title', () => {
    const name = winnersFilename('', new Date('2026-12-07T15:30:00Z'));
    expect(name).toMatch(/^event-winners-/);
  });
});
```

- [ ] **Step 2: Implement — append to `js/xlsx-io.js`**

```javascript
const WINNER_HEADERS = ['Prize #', 'Prize Name', 'Prize Description', 'Winner #', 'Name', 'IC', 'Phone', 'Drawn At'];

function findOriginalRow(state, contestantKey) {
  const contestant = state.contestants.find(c => c.key === contestantKey);
  if (!contestant) return {};
  // Use the first entry's row to get Name / IC / Phone values
  const entry = state.entries.find(e => e.id === contestant.entryIds[0]);
  return entry?.row || {};
}

function findColumn(mapping, patterns) {
  // Find an identity column matching any pattern, used to pull IC/Phone values
  for (const col of mapping.identityColumns) {
    if (patterns.some(p => p.test(col))) return col;
  }
  return null;
}

export function buildWinnersWorkbook(state) {
  const XLSX = getXLSX();
  const nameCol = state.columnMapping?.nameColumn;
  const icCol = findColumn(state.columnMapping, [/^ic$/i, /^nric$/i, /^ic\s*(no|number|num)$/i]);
  const phoneCol = findColumn(state.columnMapping, [/^phone$/i, /^contact$/i, /^mobile$/i, /^tel/i]);

  const rows = [WINNER_HEADERS];
  state.prizes.forEach((prize, pIdx) => {
    let winnerSeq = 0;
    for (const batch of prize.drawn) {
      for (const key of batch.winnerKeys) {
        winnerSeq += 1;
        const row = findOriginalRow(state, key);
        rows.push([
          pIdx + 1,
          prize.name,
          prize.description,
          winnerSeq,
          nameCol ? String(row[nameCol] ?? '') : '',
          icCol ? String(row[icCol] ?? '') : '',
          phoneCol ? String(row[phoneCol] ?? '') : '',
          new Date(batch.timestamp).toISOString(),
        ]);
      }
    }
  });

  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Winners');
  return wb;
}

export function winnersFilename(eventTitle, now = new Date()) {
  const base = (eventTitle || '').trim().replace(/[^\w]+/g, '_').slice(0, 60) || 'event';
  const pad = n => String(n).padStart(2, '0');
  const stamp =
    now.getFullYear().toString() +
    pad(now.getMonth() + 1) +
    pad(now.getDate()) +
    '-' + pad(now.getHours()) + pad(now.getMinutes());
  return `${base}-winners-${stamp}.xlsx`;
}

export function downloadWorkbook(wb, filename) {
  const XLSX = getXLSX();
  XLSX.writeFile(wb, filename);
}
```

- [ ] **Step 3: Run tests, commit**

Run: `npx vitest run tests/xlsx-io.test.js`
Expected: all pass. Note: filename tests use locale-free date math. If a tester's local timezone changes the day, adjust the test to accept both days or use UTC methods (switch `getFullYear` to `getUTCFullYear` etc. in the impl if that's preferred — pick one and make the test match).

```bash
git add js/xlsx-io.js tests/xlsx-io.test.js
git commit -m "feat: winners xlsx export with sanitized filename"
```

---

## Task 10: JSON import/export for new state shape

**Files:**
- Modify: `js/io.js`
- Modify: `tests/io.test.js`

JSON is now version-2 shape. Keep the existing download / file-pick infrastructure; just update `parseImport` to validate the new shape.

- [ ] **Step 1: Rewrite `tests/io.test.js`**

```javascript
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
```

- [ ] **Step 2: Update `js/io.js`**

```javascript
export function serializeState(state) {
  return JSON.stringify(state, null, 2);
}

export function parseImport(text) {
  let parsed;
  try { parsed = JSON.parse(text); }
  catch { return { ok: false, error: 'Invalid JSON file.' }; }
  if (parsed?.version !== 2) {
    return { ok: false, error: `Unsupported version: ${parsed?.version} (expected 2)` };
  }
  const required = ['entries', 'contestants', 'prizes', 'currentPrizeIndex', 'currentBatchIndex'];
  for (const k of required) {
    if (!(k in parsed)) return { ok: false, error: `Missing field: ${k}` };
  }
  return { ok: true, state: parsed };
}

export function downloadStateAsFile(state, filename) {
  const blob = new Blob([serializeState(state)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function pickFile(accept = 'application/json,.json') {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => {
      const file = input.files?.[0];
      resolve(file || null);
    };
    input.click();
  });
}

export function readFileAsText(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => resolve(null);
    reader.readAsText(file);
  });
}

export function readFileAsArrayBuffer(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => resolve(null);
    reader.readAsArrayBuffer(file);
  });
}
```

Note: `pickFile` now returns the File object (not the text), and `readFileAsText` / `readFileAsArrayBuffer` are separate helpers. Existing callers in `setup.js` will be updated in Task 13.

- [ ] **Step 3: Run tests, commit**

Run: `npm test`
Expected: state and io tests pass. `tests/wheel.test.js` still passes (unchanged). Setup.js is now importing functions whose signatures changed — but that's fine, setup.js itself has no tests yet and will be rewritten in Tasks 13–14.

```bash
git add js/io.js tests/io.test.js
git commit -m "feat: JSON import/export updated for v2 state shape"
```

---

## Task 11: Picker module — grid shape helper

**Files:**
- Create: `js/picker.js`
- Create: `tests/picker.test.js`

Start with the pure logic (grid shape for N tiles) before touching animations.

- [ ] **Step 1: Failing tests**

```javascript
import { describe, it, expect } from 'vitest';
import { gridShapeForBatchSize } from '../js/picker.js';

describe('gridShapeForBatchSize', () => {
  it('matches the spec sizes', () => {
    expect(gridShapeForBatchSize(2)).toEqual({ cols: 2, rows: 1 });
    expect(gridShapeForBatchSize(3)).toEqual({ cols: 3, rows: 1 });
    expect(gridShapeForBatchSize(5)).toEqual({ cols: 5, rows: 1 });
    expect(gridShapeForBatchSize(10)).toEqual({ cols: 5, rows: 2 });
    expect(gridShapeForBatchSize(20)).toEqual({ cols: 5, rows: 4 });
  });
  it('derives in-between sizes by filling rows of 5', () => {
    expect(gridShapeForBatchSize(7)).toEqual({ cols: 5, rows: 2 });
    expect(gridShapeForBatchSize(12)).toEqual({ cols: 5, rows: 3 });
    expect(gridShapeForBatchSize(4)).toEqual({ cols: 4, rows: 1 });
    expect(gridShapeForBatchSize(6)).toEqual({ cols: 5, rows: 2 });
  });
});
```

- [ ] **Step 2: Implement in `js/picker.js`**

```javascript
export function gridShapeForBatchSize(n) {
  if (n <= 5) return { cols: n, rows: 1 };
  const cols = 5;
  const rows = Math.ceil(n / cols);
  return { cols, rows };
}
```

- [ ] **Step 3: Run, commit**

Run: `npx vitest run tests/picker.test.js`

```bash
git add js/picker.js tests/picker.test.js
git commit -m "feat: picker grid-shape helper"
```

---

## Task 12: Picker module — vertical slot machine animation (batch=1)

**Files:**
- Modify: `js/picker.js`
- Modify: `css/style.css` (add slot-machine styles)

Animations are DOM-manipulation driven. Not practical to unit-test — manual QA covers correctness.

- [ ] **Step 1: Add CSS to `css/style.css`**

Append:

```css
/* ===== Slot picker (single winner) ===== */
.slot-stage {
  position: relative;
  width: 100%;
  height: 100%;
  background: #0f0f12;
  border-radius: 8px;
  overflow: hidden;
}
.slot-stage::before,
.slot-stage::after {
  content: '';
  position: absolute;
  left: 0; right: 0;
  height: 30%;
  z-index: 3;
  pointer-events: none;
}
.slot-stage::before { top: 0; background: linear-gradient(to bottom, #0f0f12, transparent); }
.slot-stage::after  { bottom: 0; background: linear-gradient(to top, #0f0f12, transparent); }
.slot-band {
  position: absolute; left: 0; right: 0;
  top: 35%; height: 30%;
  border-top: 3px solid #f59e0b;
  border-bottom: 3px solid #f59e0b;
  background: rgba(245, 158, 11, 0.08);
  z-index: 1;
  pointer-events: none;
}
.slot-strip {
  position: absolute;
  left: 0; right: 0;
  top: 35%;
  transform: translateY(0);
  transition: transform 4s cubic-bezier(.12,.72,.18,1);
}
.slot-row {
  height: var(--slot-row-height, 80px);
  display: flex; align-items: center; justify-content: center;
  color: #ddd;
  font-size: 2.4rem;
  font-weight: 600;
}
.slot-row.winner { color: #f59e0b; }
.slot-row .suffix {
  font-size: 1rem;
  color: #888;
  margin-left: 0.6rem;
  font-weight: 400;
}
```

- [ ] **Step 2: Add `renderSlotPicker` to `js/picker.js`**

```javascript
/**
 * Animate a single-winner vertical slot picker in `stageEl`.
 * - pool: array of contestant objects (for scrolling names)
 * - winner: the contestant object that should land in the center
 * Returns a promise that resolves once the animation lands.
 */
export function renderSlotPicker(stageEl, pool, winner) {
  const ROW_HEIGHT = 80;
  const rowHeightPx = ROW_HEIGHT + 'px';
  // Build a strip of ~30 rows ending with the winner
  const stripNames = [];
  const sampleCount = Math.max(30, pool.length);
  for (let i = 0; i < sampleCount; i++) {
    stripNames.push(pool[Math.floor(Math.random() * pool.length)]);
  }
  stripNames.push(winner); // winner is the final visible row

  stageEl.innerHTML = '';
  stageEl.classList.add('slot-stage');
  stageEl.style.setProperty('--slot-row-height', rowHeightPx);

  const band = document.createElement('div');
  band.className = 'slot-band';
  stageEl.appendChild(band);

  const strip = document.createElement('div');
  strip.className = 'slot-strip';
  for (const c of stripNames) {
    const row = document.createElement('div');
    row.className = 'slot-row';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = c.displayName;
    row.appendChild(nameSpan);
    if (c.displaySuffix) {
      const suf = document.createElement('span');
      suf.className = 'suffix';
      suf.textContent = `(${c.displaySuffix})`;
      row.appendChild(suf);
    }
    strip.appendChild(row);
  }
  stageEl.appendChild(strip);

  return new Promise(resolve => {
    requestAnimationFrame(() => {
      const winnerIndex = stripNames.length - 1;
      const stageHeight = stageEl.clientHeight;
      // We want the winner row centered inside the band. The strip starts at top:35% of stage.
      // The band is at top:35%-65% of stage, so the center of the band is at 50% of stage.
      // Winner row center lives at (winnerIndex * ROW_HEIGHT + ROW_HEIGHT/2) within the strip.
      // The strip must be translated by -(winnerIndex * ROW_HEIGHT) so winner row is at the top
      // of the band. To center it in the 30%-tall band, shift back up by (bandHeight/2 - rowHeight/2).
      const bandHeight = stageHeight * 0.30;
      const translateY = -(winnerIndex * ROW_HEIGHT) + (bandHeight / 2 - ROW_HEIGHT / 2);
      strip.style.transform = `translateY(${translateY}px)`;
      const winnerRow = strip.children[winnerIndex];
      winnerRow.classList.add('winner');
      setTimeout(resolve, 4100); // 4s transition + small buffer
    });
  });
}
```

- [ ] **Step 3: Manual visual check**

Create a scratch file `/tmp/picker-test.html` with:

```html
<!DOCTYPE html>
<html><head>
<link rel="stylesheet" href="/css/style.css">
<style> body { background:#000; margin:0 } #stage { width: 100vw; height: 100vh; } </style>
</head><body>
<div id="stage"></div>
<script type="module">
import { renderSlotPicker } from '/js/picker.js';
const pool = Array.from({length: 50}, (_, i) => ({ displayName: `Person ${i+1}`, displaySuffix: `****${(1000+i).toString().slice(-4)}` }));
const winner = pool[33];
renderSlotPicker(document.getElementById('stage'), pool, winner).then(() => console.log('landed on', winner.displayName));
</script>
</body></html>
```

Start server: `python3 -m http.server 8765` (from project root). Open `http://localhost:8765/tmp/picker-test.html`. (If `/tmp` isn't served, drop the file into the project root as `picker-test.html` instead; remove after QA.)

Expected: names scroll upward, decelerate smoothly over ~4s, land with "Person 34" highlighted in orange inside the center band. Delete scratch file when done.

- [ ] **Step 4: Commit**

```bash
git add js/picker.js css/style.css
git commit -m "feat: single-winner vertical slot picker animation"
```

---

## Task 13: Picker module — flash-tile grid animation (batch 2–20)

**Files:**
- Modify: `js/picker.js`
- Modify: `css/style.css`

- [ ] **Step 1: Add CSS**

Append to `css/style.css`:

```css
/* ===== Flash-tile grid ===== */
.tile-grid {
  width: 100%;
  height: 100%;
  display: grid;
  gap: 8px;
  padding: 8px;
  box-sizing: border-box;
  background: #0f0f12;
  border-radius: 8px;
}
.tile {
  background: #1a1a1f;
  border: 1px solid #333;
  border-radius: 6px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: #ddd;
  font-weight: 600;
  overflow: hidden;
  text-align: center;
  padding: 6px;
  transition: color 0.2s ease, background 0.2s ease, border-color 0.2s ease, transform 0.2s ease;
}
.tile.landed {
  color: #f59e0b;
  background: #2a1a05;
  border-color: #f59e0b;
  transform: scale(1.03);
}
.tile .nm { line-height: 1.15; font-size: 1.1rem; }
.tile .suffix { color: #777; font-size: 0.75em; margin-top: 3px; font-weight: 400; }
```

- [ ] **Step 2: Add `renderFlashGrid` to `js/picker.js`**

```javascript
/**
 * Animate a multi-winner flash grid in `stageEl`.
 * - pool: all pool contestants (used for cycling display)
 * - winners: array of contestant objects, length between 2 and 20
 * Returns a promise that resolves after all tiles have locked in.
 */
export function renderFlashGrid(stageEl, pool, winners) {
  const n = winners.length;
  const { cols, rows } = gridShapeForBatchSize(n);
  stageEl.innerHTML = '';
  stageEl.classList.remove('slot-stage');
  const grid = document.createElement('div');
  grid.className = 'tile-grid';
  grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  grid.style.gridTemplateRows = `repeat(${rows}, 1fr)`;

  const tiles = [];
  for (let i = 0; i < n; i++) {
    const tile = document.createElement('div');
    tile.className = 'tile';
    const nm = document.createElement('div');
    nm.className = 'nm';
    const suf = document.createElement('div');
    suf.className = 'suffix';
    tile.appendChild(nm); tile.appendChild(suf);
    grid.appendChild(tile);
    tiles.push({ el: tile, nm, suf });
  }
  stageEl.appendChild(grid);

  // Cycle each tile's name rapidly. Each tile stops at a different time (staggered left→right).
  const CYCLE_INTERVAL_MS = 60;
  const CYCLE_DURATION_MS = 3000;
  const STAGGER_MS = 100;

  const intervals = [];
  tiles.forEach((t, i) => {
    const iv = setInterval(() => {
      const sample = pool[Math.floor(Math.random() * pool.length)];
      t.nm.textContent = sample.displayName;
      t.suf.textContent = sample.displaySuffix ? `(${sample.displaySuffix})` : '';
    }, CYCLE_INTERVAL_MS);
    intervals.push(iv);
  });

  return new Promise(resolve => {
    tiles.forEach((t, i) => {
      setTimeout(() => {
        clearInterval(intervals[i]);
        const w = winners[i];
        t.nm.textContent = w.displayName;
        t.suf.textContent = w.displaySuffix ? `(${w.displaySuffix})` : '';
        t.el.classList.add('landed');
        if (i === tiles.length - 1) {
          setTimeout(resolve, 200);
        }
      }, CYCLE_DURATION_MS + i * STAGGER_MS);
    });
  });
}
```

- [ ] **Step 3: Manual visual QA**

Update the scratch `picker-test.html` to test a grid of 10 then a grid of 20:

```javascript
import { renderFlashGrid } from '/js/picker.js';
const pool = Array.from({length: 100}, (_, i) => ({ displayName: `Person ${i+1}`, displaySuffix: `****${(1000+i).toString().slice(-4)}` }));
const winners = pool.slice(0, 20); // or 10
renderFlashGrid(document.getElementById('stage'), pool, winners);
```

Expected: 20 tiles in a 5×4 grid, each flashing random names at ~16Hz for ~3s, then locking in staggered 0.1s apart, landing in orange highlighted state. Verify readability of the 20-tile case especially.

- [ ] **Step 4: Commit**

```bash
git add js/picker.js css/style.css
git commit -m "feat: multi-winner flash-tile grid animation"
```

---

## Task 14: Rewrite index.html for new setup and live markup

**Files:**
- Modify: `index.html`

This is a wholesale rewrite of both views. Keep the top-level structure (header with view toggle; one main per view).

- [ ] **Step 1: Replace `index.html` with the new markup**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Pickwheel</title>
  <link rel="stylesheet" href="css/style.css">
  <script src="node_modules/xlsx/dist/xlsx.full.min.js"></script>
</head>
<body class="view-setup">

  <header class="top-bar">
    <div class="brand">PICKWHEEL</div>
    <nav class="view-toggle">
      <button data-view="setup" class="active">Setup</button>
      <button data-view="live">Live</button>
    </nav>
    <div class="autosave" id="autosave-indicator">Autosaved ✓</div>
  </header>

  <!-- ============ SETUP VIEW ============ -->
  <main class="setup-view">
    <div class="event-title-row">
      <input id="event-title-input" type="text" placeholder="Event title — e.g. HEINZ Contest 2026 Grand Lucky Draw" spellcheck="false" />
    </div>

    <div class="grid">
      <section class="panel entries-panel">
        <h4>Contestants</h4>
        <p class="hint">Upload an Excel (.xlsx), Excel 97 (.xls), or CSV file with one row per entry. Duplicate rows = higher odds of winning.</p>

        <div id="dropzone" class="dropzone">
          <div class="dz-main">Drop .xlsx file here</div>
          <div class="dz-sub">or click to browse</div>
          <input type="file" id="file-input" accept=".xlsx,.xls,.csv" hidden />
        </div>

        <div id="mapping-panel" class="mapping-panel" hidden>
          <div class="mapping-row">
            <label>Name column
              <select id="map-name"></select>
            </label>
          </div>
          <div class="mapping-row">
            <label>Identity columns (what makes someone "the same person")
              <div id="map-identity" class="checkbox-list"></div>
            </label>
          </div>
          <div class="mapping-row">
            <label>Display suffix (shown after name on screen)
              <select id="map-suffix"></select>
            </label>
          </div>
        </div>

        <div class="counter">
          <b id="entry-count">0</b> entries · <b id="contestant-count">0</b> unique contestants
          <a href="#" id="skipped-toggle" hidden>· <b id="skipped-count">0</b> skipped</a>
        </div>
        <div id="skipped-list" class="skipped-list" hidden></div>
      </section>

      <section class="panel prizes-panel">
        <h4>Prize Sequence</h4>
        <p class="hint">Each prize can have multiple winners. Set a default batch size to control how many winners are drawn per click during the live event.</p>
        <div id="prize-list" class="prize-list"></div>
        <button class="add-prize" id="add-prize">+ Add prize</button>
      </section>
    </div>

    <div class="validation-errors" id="validation-errors" hidden></div>

    <footer class="setup-footer">
      <div class="footer-left">
        <button id="export-btn" class="btn-sm">↓ Export JSON</button>
        <button id="import-btn" class="btn-sm">↑ Import JSON</button>
        <button id="clear-btn" class="btn-sm btn-danger">Clear all</button>
      </div>
      <div class="footer-actions" id="footer-actions"></div>
    </footer>
  </main>

  <!-- ============ LIVE VIEW ============ -->
  <main class="live-view">
    <header class="live-header">
      <div class="live-title" id="live-title">Event Title</div>
      <div class="live-progress" id="live-progress">PRIZE 1 of 1 · Batch 1 of 1</div>
    </header>

    <div class="prize-bar" id="prize-bar">
      <div class="prize-name" id="live-prize-name"></div>
      <div class="prize-desc" id="live-prize-desc"></div>
    </div>

    <div class="stage" id="stage"></div>

    <div class="banner" id="live-banner" hidden></div>

    <footer class="live-controls">
      <div class="controls-left">
        <span id="pool-remaining">0</span> contestants remaining in pool
      </div>
      <div class="controls-center">
        <button class="btn-primary" id="draw-btn">▶ DRAW NEXT</button>
      </div>
      <div class="controls-right">
        <select id="batch-override" class="batch-override" title="Batch size"></select>
        <button id="redraw-btn" class="btn-ghost" hidden>↺ Re-draw</button>
        <button id="download-btn" class="btn-ghost">📥 Download</button>
        <button id="exit-btn" class="btn-ghost">⏹ Exit</button>
      </div>
    </footer>

    <!-- End of event overlay -->
    <div class="eoe-overlay" id="eoe-overlay" hidden>
      <div class="eoe-card">
        <h1>EVENT COMPLETE</h1>
        <p id="eoe-summary">— winners drawn across — prizes</p>
        <button id="eoe-download-btn" class="btn-primary">📥 Download Winners (.xlsx)</button>
        <button id="eoe-new-btn" class="btn-ghost">Start New Event</button>
      </div>
    </div>
  </main>

  <script type="module" src="js/app.js"></script>
</body>
</html>
```

- [ ] **Step 2: Manual check**

Start server (`python3 -m http.server 8765`), open `http://localhost:8765`. Expect unstyled-but-structurally-correct setup view with event title input, dropzone, empty mapping panel, empty prize list, footer. Live view should be visible after clicking the "Live" tab but will be mostly empty (no JS wiring yet — handled in later tasks).

- [ ] **Step 3: Commit**

```bash
git add index.html
git commit -m "feat: new HTML structure for setup and live views"
```

---

## Task 15: CSS — setup view styling

**Files:**
- Modify: `css/style.css`

- [ ] **Step 1: Add setup styles**

Append to `css/style.css`:

```css
/* ===== Event title bar ===== */
.event-title-row { margin-bottom: 1rem; }
#event-title-input {
  width: 100%;
  padding: 12px 16px;
  font-size: 1.1rem;
  background: var(--panel, #1a1a1a);
  color: #f5f5f7;
  border: 1px solid #333;
  border-radius: 6px;
}
#event-title-input::placeholder { color: #666; }

/* ===== Dropzone ===== */
.dropzone {
  border: 2px dashed #444;
  border-radius: 8px;
  padding: 2rem;
  text-align: center;
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
  margin: 1rem 0;
}
.dropzone.drag-over,
.dropzone:hover { border-color: #f59e0b; background: rgba(245, 158, 11, 0.05); }
.dz-main { font-size: 1rem; font-weight: 600; color: #ddd; margin-bottom: 0.3rem; }
.dz-sub { font-size: 0.85rem; color: #888; }

/* ===== Mapping panel ===== */
.mapping-panel {
  margin: 1rem 0;
  padding: 1rem;
  background: #141418;
  border: 1px solid #2a2a2e;
  border-radius: 6px;
}
.mapping-row { margin-bottom: 0.75rem; }
.mapping-row label { display: block; font-size: 0.85rem; color: #aaa; margin-bottom: 0.3rem; }
.mapping-row select,
.mapping-row .checkbox-list {
  background: var(--panel, #1a1a1a);
  color: #eee; border: 1px solid #333; border-radius: 4px; padding: 6px 10px;
  font-size: 0.9rem;
  width: 100%;
  box-sizing: border-box;
}
.checkbox-list {
  display: flex; flex-wrap: wrap; gap: 0.75rem;
  padding: 0.5rem 0.75rem;
}
.checkbox-list label { display: inline-flex; align-items: center; gap: 0.3rem; margin: 0; cursor: pointer; }

/* ===== Skipped list ===== */
.counter { font-size: 0.9rem; color: #888; margin-top: 0.5rem; }
.counter a { color: #f59e0b; text-decoration: none; margin-left: 0.3rem; }
.skipped-list {
  margin-top: 0.5rem; padding: 0.75rem;
  background: #1a1a1f; border-radius: 4px; max-height: 200px; overflow-y: auto;
  font-size: 0.8rem; color: #aaa; font-family: monospace;
}

/* ===== Prize cards ===== */
.prize-list { display: flex; flex-direction: column; gap: 0.5rem; }
.prize {
  display: grid;
  grid-template-columns: 2rem 2fr 3fr 4.5rem 6rem 2rem;
  gap: 0.5rem;
  align-items: center;
  padding: 0.75rem;
  background: #141418;
  border: 1px solid #2a2a2e;
  border-radius: 6px;
}
.prize .num {
  text-align: center;
  color: #888;
  font-weight: 600;
}
.prize input[type="text"],
.prize input[type="number"],
.prize select {
  background: var(--panel, #1a1a1a);
  color: #eee;
  border: 1px solid #333;
  border-radius: 4px;
  padding: 6px 10px;
  font-size: 0.9rem;
  width: 100%;
  box-sizing: border-box;
}
.prize input[type="number"]::-webkit-inner-spin-button { opacity: 1; }
.remove-prize {
  background: transparent; color: #666; border: none; font-size: 1.3rem; cursor: pointer;
  padding: 0 0.3rem;
}
.remove-prize:hover { color: #f87171; }
.add-prize {
  margin-top: 0.5rem;
  background: transparent;
  color: #aaa;
  border: 1px dashed #444;
  border-radius: 4px;
  padding: 0.6rem;
  width: 100%;
  cursor: pointer;
  font-size: 0.9rem;
}
.add-prize:hover { color: #f59e0b; border-color: #f59e0b; }
```

- [ ] **Step 2: Visual check**

Reload the page. Setup view should look clean: dark panels, orange dashed dropzone, prize rows with 6 columns (num, name, desc, qty, batch dropdown, remove). Inputs should be dark-themed. No prize rows exist yet so the panel is empty — that's fine.

- [ ] **Step 3: Commit**

```bash
git add css/style.css
git commit -m "style: setup view — event title, dropzone, mapping panel, prize rows"
```

---

## Task 16: CSS — live view styling

**Files:**
- Modify: `css/style.css`

- [ ] **Step 1: Add live view styles**

Append to `css/style.css`:

```css
/* ===== Live view layout ===== */
body.view-live .top-bar { display: none; } /* live view fills the screen */
body.view-live { background: #0a0a0d; }

.live-view {
  display: none;
  flex-direction: column;
  height: 100vh;
  width: 100vw;
  background: #0a0a0d;
  color: #eee;
  overflow: hidden;
}
body.view-live .live-view { display: flex; }

.live-header {
  flex-shrink: 0;
  text-align: center;
  padding: 1rem 2rem 0.5rem;
  background: linear-gradient(90deg, #7c2d12, #c2410c);
  color: #fff;
}
.live-title {
  font-size: 1.5rem;
  font-weight: 700;
  letter-spacing: 2px;
}
.live-progress {
  font-size: 0.75rem;
  opacity: 0.8;
  margin-top: 0.2rem;
}

.prize-bar {
  flex-shrink: 0;
  text-align: center;
  padding: 0.6rem 2rem;
  border-bottom: 1px solid #222;
}
.prize-bar .prize-name {
  color: #f59e0b;
  font-size: 1.3rem;
  font-weight: 700;
  letter-spacing: 1px;
}
.prize-bar .prize-desc {
  color: #888;
  font-size: 0.9rem;
  margin-top: 0.2rem;
}

.stage {
  flex: 1;
  margin: 1rem 2rem;
  position: relative;
  min-height: 0;
}

.banner {
  flex-shrink: 0;
  background: #7f1d1d;
  color: #fff;
  padding: 0.5rem 2rem;
  text-align: center;
  font-size: 0.9rem;
}

.live-controls {
  flex-shrink: 0;
  background: #141418;
  padding: 0.75rem 1.5rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1px solid #222;
  gap: 1rem;
}
.controls-left { color: #888; font-size: 0.8rem; min-width: 12rem; }
.controls-center { display: flex; justify-content: center; }
.controls-right { display: flex; gap: 0.5rem; align-items: center; min-width: 12rem; justify-content: flex-end; }

.btn-primary {
  background: #f59e0b;
  color: #000;
  border: none;
  padding: 0.75rem 2.5rem;
  font-size: 1rem;
  font-weight: 700;
  letter-spacing: 1px;
  border-radius: 4px;
  cursor: pointer;
}
.btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-ghost {
  background: #2a2a30;
  color: #ccc;
  border: 1px solid #3a3a40;
  padding: 0.45rem 0.9rem;
  border-radius: 4px;
  font-size: 0.78rem;
  cursor: pointer;
}
.btn-ghost:hover { background: #3a3a40; }
.batch-override {
  background: #2a2a30;
  color: #ccc;
  border: 1px solid #3a3a40;
  padding: 0.45rem 0.9rem;
  border-radius: 4px;
  font-size: 0.78rem;
}

/* ===== End-of-event overlay ===== */
.eoe-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.9);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 50;
}
.eoe-card {
  background: #141418;
  border: 2px solid #f59e0b;
  border-radius: 12px;
  padding: 3rem;
  text-align: center;
  max-width: 500px;
}
.eoe-card h1 {
  color: #f59e0b;
  font-size: 2rem;
  margin-bottom: 1rem;
  letter-spacing: 3px;
}
.eoe-card p { color: #ccc; margin-bottom: 1.5rem; }
.eoe-card button { display: block; margin: 0.5rem auto; min-width: 250px; }
```

- [ ] **Step 2: Check**

Switch to Live view via the top-bar tab. Expect dark page, orange gradient header area (empty), prize bar, large empty stage, control bar at bottom. Nothing functional yet.

- [ ] **Step 3: Commit**

```bash
git add css/style.css
git commit -m "style: live view — header, prize bar, stage, control bar, end-of-event overlay"
```

---

## Task 17: Setup.js rewrite — event title, xlsx dropzone, column mapping UI

**Files:**
- Modify: `js/setup.js`

This is a substantial rewrite but there are no automated tests to break — just end-to-end manual QA after wiring.

- [ ] **Step 1: Replace the whole `js/setup.js` file**

```javascript
import {
  createEmptyState,
  saveState,
  debouncedSave,
} from './state.js';
import {
  downloadStateAsFile,
  pickFile,
  readFileAsText,
  readFileAsArrayBuffer,
  parseImport,
} from './io.js';
import {
  parseWorkbookBytes,
  detectColumnMapping,
  workbookToEntries,
} from './xlsx-io.js';
import { dedupeIntoContestants } from './identity.js';

let state;
let onStartEvent;
let onStateChangeCb;
let lastWorkbook = { headers: [], rows: [] }; // in-memory only, not persisted
let lastSkipped = [];

export function initSetup(initialState, { onStart, onStateChange } = {}) {
  state = initialState;
  onStartEvent = onStart;
  onStateChangeCb = onStateChange || (() => {});

  wireEventTitle();
  wireDropzone();
  wireMappingControls();
  wireSkippedToggle();
  wireAddPrize();
  wireJsonButtons();
  wireClear();

  renderAll();
}

/* ---------- Event title ---------- */

function wireEventTitle() {
  const el = document.getElementById('event-title-input');
  el.value = state.title || '';
  el.addEventListener('input', () => {
    state.title = el.value;
    debouncedSave(state);
    onStateChangeCb();
  });
}

/* ---------- Dropzone ---------- */

function wireDropzone() {
  const dz = document.getElementById('dropzone');
  const input = document.getElementById('file-input');
  dz.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (file) await handleFile(file);
    input.value = '';
  });
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag-over'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
  dz.addEventListener('drop', async (e) => {
    e.preventDefault();
    dz.classList.remove('drag-over');
    const file = e.dataTransfer.files?.[0];
    if (file) await handleFile(file);
  });
}

async function handleFile(file) {
  if (state.entries.length > 0) {
    const ok = confirm(`This will replace the current ${state.entries.length} entries. Continue?`);
    if (!ok) return;
  }
  const bytes = await readFileAsArrayBuffer(file);
  if (!bytes) { alert('Could not read file.'); return; }
  let parsed;
  try {
    parsed = parseWorkbookBytes(new Uint8Array(bytes));
  } catch (err) {
    alert('Could not parse file: ' + err.message);
    return;
  }
  lastWorkbook = parsed;
  state.columnMapping = detectColumnMapping(parsed.headers);
  reprocessEntries();
  renderMappingPanel();
  renderAll();
  saveState(state);
}

/* ---------- Mapping panel ---------- */

function wireMappingControls() {
  document.getElementById('map-name').addEventListener('change', (e) => {
    state.columnMapping.nameColumn = e.target.value;
    reprocessEntries(); renderAll(); saveState(state);
  });
  document.getElementById('map-suffix').addEventListener('change', (e) => {
    const [kind, column] = e.target.value.split(':');
    state.columnMapping.displaySuffix = column ? { kind, column } : { kind };
    reprocessEntries(); renderAll(); saveState(state);
  });
  // identity columns wired dynamically when the checkbox list is built
}

function renderMappingPanel() {
  const panel = document.getElementById('mapping-panel');
  if (!state.columnMapping || lastWorkbook.headers.length === 0) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;

  const nameSel = document.getElementById('map-name');
  nameSel.innerHTML = '';
  for (const h of lastWorkbook.headers) {
    const opt = document.createElement('option');
    opt.value = h; opt.textContent = h;
    if (h === state.columnMapping.nameColumn) opt.selected = true;
    nameSel.appendChild(opt);
  }

  const idList = document.getElementById('map-identity');
  idList.innerHTML = '';
  for (const h of lastWorkbook.headers) {
    const label = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = h;
    cb.checked = state.columnMapping.identityColumns.includes(h);
    cb.addEventListener('change', () => {
      const cols = state.columnMapping.identityColumns;
      if (cb.checked && !cols.includes(h)) cols.push(h);
      if (!cb.checked) {
        state.columnMapping.identityColumns = cols.filter(c => c !== h);
      }
      if (state.columnMapping.identityColumns.length === 0) {
        cb.checked = true;
        state.columnMapping.identityColumns.push(h);
        alert('At least one identity column is required.');
      }
      reprocessEntries(); renderAll(); saveState(state);
    });
    label.appendChild(cb);
    label.appendChild(document.createTextNode(' ' + h));
    idList.appendChild(label);
  }

  const sufSel = document.getElementById('map-suffix');
  sufSel.innerHTML = '';
  const addOpt = (value, text) => {
    const o = document.createElement('option');
    o.value = value; o.textContent = text;
    sufSel.appendChild(o);
    return o;
  };
  addOpt('none:', 'None');
  const icCol = lastWorkbook.headers.find(h => /^(ic|nric)/i.test(h));
  if (icCol) {
    addOpt(`last4:${icCol}`, `Last 4 of ${icCol}`);
    addOpt(`full:${icCol}`, `Full ${icCol}`);
  }
  for (const h of lastWorkbook.headers) {
    if (h === state.columnMapping.nameColumn) continue;
    addOpt(`column:${h}`, `Full ${h}`);
  }
  const current = state.columnMapping.displaySuffix;
  const currentValue = current.column ? `${current.kind}:${current.column}` : `${current.kind}:`;
  sufSel.value = currentValue;
  if (!sufSel.value) sufSel.value = 'none:';
}

function reprocessEntries() {
  if (!state.columnMapping || lastWorkbook.rows.length === 0) {
    state.entries = [];
    state.contestants = [];
    lastSkipped = [];
    return;
  }
  const { entries, skipped } = workbookToEntries(lastWorkbook.rows, state.columnMapping);
  state.entries = entries;
  state.contestants = dedupeIntoContestants(entries, state.columnMapping);
  lastSkipped = skipped;
}

function wireSkippedToggle() {
  document.getElementById('skipped-toggle').addEventListener('click', (e) => {
    e.preventDefault();
    const list = document.getElementById('skipped-list');
    list.hidden = !list.hidden;
  });
}

function renderCounts() {
  document.getElementById('entry-count').textContent = state.entries.length;
  document.getElementById('contestant-count').textContent = state.contestants.length;
  const skipCountEl = document.getElementById('skipped-count');
  const toggle = document.getElementById('skipped-toggle');
  if (lastSkipped.length > 0) {
    skipCountEl.textContent = lastSkipped.length;
    toggle.hidden = false;
  } else {
    toggle.hidden = true;
    document.getElementById('skipped-list').hidden = true;
  }
  const listEl = document.getElementById('skipped-list');
  listEl.innerHTML = lastSkipped
    .map(s => `<div>— ${s.reason}: ${JSON.stringify(s.row).slice(0, 120)}</div>`)
    .join('');
}

/* ---------- Prizes ---------- */

function wireAddPrize() {
  document.getElementById('add-prize').addEventListener('click', () => {
    state.prizes.push({
      id: 'p' + Date.now() + '-' + Math.floor(Math.random() * 1e6),
      name: '',
      description: '',
      quantity: 1,
      defaultBatchSize: 1,
      drawn: [],
    });
    renderAll();
    debouncedSave(state);
  });
}

const BATCH_OPTIONS = [1, 2, 3, 5, 10, 20];

function renderPrizes() {
  const list = document.getElementById('prize-list');
  list.innerHTML = '';
  state.prizes.forEach((prize, idx) => list.appendChild(buildPrizeCard(prize, idx)));
}

function buildPrizeCard(prize, idx) {
  const card = document.createElement('div');
  card.className = 'prize';

  const num = document.createElement('div');
  num.className = 'num'; num.textContent = String(idx + 1);
  card.appendChild(num);

  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.placeholder = 'Prize name — e.g. Grand Prize';
  nameInput.value = prize.name;
  nameInput.addEventListener('input', (e) => {
    prize.name = e.target.value;
    debouncedSave(state); onStateChangeCb();
  });
  card.appendChild(nameInput);

  const descInput = document.createElement('input');
  descInput.type = 'text';
  descInput.placeholder = 'Description — e.g. Travel Voucher RM10,000';
  descInput.value = prize.description;
  descInput.addEventListener('input', (e) => {
    prize.description = e.target.value;
    debouncedSave(state);
  });
  card.appendChild(descInput);

  const qtyInput = document.createElement('input');
  qtyInput.type = 'number';
  qtyInput.min = '1';
  qtyInput.value = prize.quantity;
  qtyInput.addEventListener('input', (e) => {
    const n = Math.max(1, parseInt(e.target.value, 10) || 1);
    prize.quantity = n;
    if (prize.defaultBatchSize > n) prize.defaultBatchSize = Math.min(n, BATCH_OPTIONS.filter(o => o <= n).pop() || 1);
    renderPrizes(); // re-render to update the batch dropdown options
    debouncedSave(state);
    onStateChangeCb();
  });
  card.appendChild(qtyInput);

  const batchSel = document.createElement('select');
  const allowed = BATCH_OPTIONS.filter(o => o <= prize.quantity);
  if (allowed.length === 0) allowed.push(1);
  for (const n of allowed) {
    const opt = document.createElement('option');
    opt.value = n; opt.textContent = `Batch ${n}`;
    if (n === prize.defaultBatchSize) opt.selected = true;
    batchSel.appendChild(opt);
  }
  batchSel.addEventListener('change', (e) => {
    prize.defaultBatchSize = parseInt(e.target.value, 10);
    debouncedSave(state);
  });
  // Hide batch selector when quantity is 1 (irrelevant)
  if (prize.quantity === 1) {
    batchSel.style.visibility = 'hidden';
    prize.defaultBatchSize = 1;
  }
  card.appendChild(batchSel);

  const remove = document.createElement('button');
  remove.className = 'remove-prize';
  remove.textContent = '×';
  remove.title = 'Remove prize';
  remove.addEventListener('click', () => {
    state.prizes.splice(idx, 1);
    renderAll();
    debouncedSave(state);
  });
  card.appendChild(remove);

  return card;
}

/* ---------- Validation / footer ---------- */

function renderValidation() {
  const errors = [];
  for (const p of state.prizes) {
    if (!p.name.trim()) errors.push(`Prize ${state.prizes.indexOf(p) + 1} needs a name`);
    if (p.quantity < 1) errors.push(`Prize "${p.name}" needs quantity ≥ 1`);
  }
  const totalPrizeQty = state.prizes.reduce((s, p) => s + p.quantity, 0);
  if (state.entries.length > 0 && totalPrizeQty > state.contestants.length) {
    errors.push(`Total prize quantity (${totalPrizeQty}) exceeds unique contestants (${state.contestants.length})`);
  }
  const el = document.getElementById('validation-errors');
  if (errors.length === 0) {
    el.hidden = true; el.innerHTML = '';
  } else {
    el.hidden = false;
    el.innerHTML = errors.map(m => `<div>⚠ ${escapeHtml(m)}</div>`).join('');
  }
  renderFooterActions(errors.length === 0);
}

function renderFooterActions(noErrors) {
  const container = document.getElementById('footer-actions');
  container.innerHTML = '';
  const canStart = noErrors && state.entries.length > 0 && state.prizes.length > 0;
  const hasProgress = state.prizes.some(p => p.drawn.length > 0);

  if (hasProgress) {
    container.appendChild(makeBtn('Resume Event →', 'btn-go-live', canStart, () => onStartEvent(state)));
    container.appendChild(makeBtn('Start Over', 'btn-restart', canStart, () => {
      if (!confirm('This will clear all drawn winners. Continue?')) return;
      state.prizes.forEach(p => { p.drawn = []; });
      state.contestants.forEach(c => { c.prizeWonId = null; });
      state.currentPrizeIndex = 0;
      state.currentBatchIndex = 0;
      saveState(state);
      onStartEvent(state);
    }));
  } else {
    container.appendChild(makeBtn('Enter Live Mode →', 'btn-go-live', canStart, () => {
      state.currentPrizeIndex = 0;
      state.currentBatchIndex = 0;
      saveState(state);
      onStartEvent(state);
    }));
  }
}

function makeBtn(label, cls, enabled, onClick) {
  const b = document.createElement('button');
  b.className = cls; b.textContent = label; b.disabled = !enabled;
  b.addEventListener('click', onClick);
  return b;
}

/* ---------- JSON import/export ---------- */

function wireJsonButtons() {
  document.getElementById('export-btn').addEventListener('click', () => {
    const name = (state.title || 'event').replace(/\s+/g, '-').toLowerCase() || 'event';
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    downloadStateAsFile(state, `pickwheel-${name}-${date}.json`);
  });
  document.getElementById('import-btn').addEventListener('click', async () => {
    const file = await pickFile('application/json,.json');
    if (!file) return;
    const text = await readFileAsText(file);
    if (!text) { alert('Could not read file'); return; }
    const r = parseImport(text);
    if (!r.ok) { alert('Import failed: ' + r.error); return; }
    state = r.state;
    lastWorkbook = { headers: [], rows: [] }; // JSON import doesn't restore workbook; mapping panel will be hidden
    lastSkipped = [];
    saveState(state);
    location.reload();
  });
}

function wireClear() {
  document.getElementById('clear-btn').addEventListener('click', () => {
    if (!confirm('Erase all entries, prizes, winners, and event title. Continue?')) return;
    state = createEmptyState();
    saveState(state);
    location.reload();
  });
}

function renderAll() {
  renderMappingPanel();
  renderCounts();
  renderPrizes();
  renderValidation();
  onStateChangeCb();
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
}
```

- [ ] **Step 2: Manual QA — Setup page**

Open `http://localhost:8765` in a browser. Checklist:

1. Type an event title → verify autosaved (reload page, title persists)
2. Upload the sample xlsx file at `/Users/krayyychong/Downloads/HEINZ Contest Entries - Final (7 Dec).xlsx` (drag or click browse)
3. Mapping panel appears with Name=Name, identity ticked for Name+NRIC+Contact (or whatever matches), suffix = Last 4 of IC
4. Count line shows `N entries · M unique contestants`
5. Click a column in identity list → entries/contestants recount
6. Change suffix dropdown → still works (no error)
7. Click "+ Add prize" → empty row appears. Fill name="Grand Prize", desc="Travel Voucher", qty=1 (batch hidden). Add another with qty=20 (batch dropdown appears)
8. Change qty on a prize to 50 → batch dropdown options = 1/2/3/5/10/20
9. "Enter Live Mode →" button enabled when entries loaded + ≥1 valid prize
10. Export JSON → downloads a file. Import same JSON → re-loads correctly
11. Clear all → confirm → page empties

- [ ] **Step 3: Commit**

```bash
git add js/setup.js
git commit -m "feat: setup view — event title, xlsx dropzone, column mapping, prizes with qty+batch"
```

---

## Task 18: Live.js rewrite — render current state, draw action, controls

**Files:**
- Modify: `js/live.js`

- [ ] **Step 1: Replace `js/live.js`**

```javascript
import {
  drawBatch,
  undoLastBatch,
  advancePrize,
  isEventComplete,
  currentPool,
  remainingForPrize,
  winnersDrawnForPrize,
  saveState,
  createEmptyState,
} from './state.js';
import { renderSlotPicker, renderFlashGrid } from './picker.js';
import { buildWinnersWorkbook, winnersFilename, downloadWorkbook } from './xlsx-io.js';

let state;
let drawing = false;
let awaitingContinue = false;
let currentOverride = null; // numeric override of defaultBatchSize for THIS draw
let lastDrawnBatchWinners = [];

export function initLive(initialState) {
  state = initialState;
  wireButtons();
  renderCurrent();
}

export function syncLive(nextState) {
  state = nextState;
  renderCurrent();
}

function wireButtons() {
  document.getElementById('draw-btn').addEventListener('click', onDrawOrContinue);
  document.getElementById('redraw-btn').addEventListener('click', onRedraw);
  document.getElementById('batch-override').addEventListener('change', (e) => {
    currentOverride = parseInt(e.target.value, 10);
    renderDrawButtonLabel();
  });
  document.getElementById('download-btn').addEventListener('click', downloadWinners);
  document.getElementById('exit-btn').addEventListener('click', () => {
    if (!confirm('Exit to Setup? Live progress is preserved.')) return;
    document.querySelector('[data-view="setup"]').click();
  });
  document.getElementById('eoe-download-btn').addEventListener('click', downloadWinners);
  document.getElementById('eoe-new-btn').addEventListener('click', () => {
    if (!confirm('Start a new event? This clears everything.')) return;
    const fresh = createEmptyState();
    saveState(fresh);
    location.reload();
  });
}

function currentPrize() {
  return state.prizes[state.currentPrizeIndex];
}

function effectiveBatchSize() {
  const prize = currentPrize();
  if (!prize) return 0;
  const base = currentOverride ?? prize.defaultBatchSize ?? 1;
  const remaining = remainingForPrize(prize);
  return Math.min(base, remaining);
}

function renderCurrent() {
  document.getElementById('live-title').textContent = state.title || 'Untitled Event';
  document.getElementById('eoe-overlay').hidden = true;

  if (!state.prizes.length || !state.entries.length) {
    renderEmpty();
    return;
  }
  if (isEventComplete(state)) {
    renderEndOfEvent();
    return;
  }
  const prize = currentPrize();
  const totalBatches = Math.max(1, Math.ceil(prize.quantity / (prize.defaultBatchSize || 1)));
  const currentBatchHuman = Math.min(state.currentBatchIndex + 1, totalBatches);
  document.getElementById('live-progress').textContent =
    `PRIZE ${state.currentPrizeIndex + 1} of ${state.prizes.length} · Batch ${currentBatchHuman} of ${totalBatches}`;
  document.getElementById('live-prize-name').textContent =
    `${prize.name.toUpperCase()} · ${prize.quantity} Winner${prize.quantity > 1 ? 's' : ''}`;
  document.getElementById('live-prize-desc').textContent = prize.description;

  const poolEntries = currentPool(state);
  const uniqueInPool = new Set(poolEntries.map(e => e.contestantKey)).size;
  document.getElementById('pool-remaining').textContent = uniqueInPool;

  // Populate batch override
  renderBatchOverride(prize);
  renderDrawButtonLabel();

  // Show re-draw only if a batch was just drawn (awaitingContinue)
  document.getElementById('redraw-btn').hidden = !awaitingContinue;

  // Clear stage unless we're mid-reveal
  if (!awaitingContinue) {
    document.getElementById('stage').innerHTML = '';
  }
  document.getElementById('live-banner').hidden = true;
}

function renderBatchOverride(prize) {
  const sel = document.getElementById('batch-override');
  sel.innerHTML = '';
  const options = [1, 2, 3, 5, 10, 20].filter(o => o <= prize.quantity);
  if (options.length === 0) options.push(1);
  const defaultVal = currentOverride ?? prize.defaultBatchSize;
  for (const n of options) {
    const opt = document.createElement('option');
    opt.value = n; opt.textContent = `${n} ▾`;
    if (n === defaultVal) opt.selected = true;
    sel.appendChild(opt);
  }
  sel.disabled = drawing || awaitingContinue;
}

function renderDrawButtonLabel() {
  const btn = document.getElementById('draw-btn');
  if (drawing) {
    btn.disabled = true;
    btn.textContent = 'DRAWING…';
    return;
  }
  if (awaitingContinue) {
    btn.disabled = false;
    btn.textContent = '✓ CONTINUE →';
    return;
  }
  const n = effectiveBatchSize();
  btn.disabled = n === 0;
  btn.textContent = n === 0 ? 'NO WINNERS LEFT' : `▶ DRAW NEXT ${n}`;
}

function renderEmpty() {
  document.getElementById('live-progress').textContent = 'NO SETUP';
  document.getElementById('live-prize-name').textContent = 'Go to Setup to add contestants and prizes';
  document.getElementById('live-prize-desc').textContent = '';
  document.getElementById('stage').innerHTML = '';
  document.getElementById('draw-btn').disabled = true;
  document.getElementById('draw-btn').textContent = 'GO TO SETUP';
}

function renderEndOfEvent() {
  const overlay = document.getElementById('eoe-overlay');
  overlay.hidden = false;
  const total = state.prizes.reduce((s, p) => s + winnersDrawnForPrize(p), 0);
  document.getElementById('eoe-summary').textContent =
    `${total} winners drawn across ${state.prizes.length} prizes`;
}

async function onDrawOrContinue() {
  if (drawing) return;
  if (awaitingContinue) {
    awaitingContinue = false;
    currentOverride = null; // reset override after each draw
    const prize = currentPrize();
    if (winnersDrawnForPrize(prize) >= prize.quantity) {
      advancePrize(state);
    }
    saveState(state);
    renderCurrent();
    return;
  }
  if (!state.prizes.length || !state.entries.length) {
    document.querySelector('[data-view="setup"]').click();
    return;
  }

  const n = effectiveBatchSize();
  if (n === 0) return;

  drawing = true;
  renderDrawButtonLabel();

  let result;
  try {
    result = drawBatch(state, n);
  } catch (err) {
    alert(err.message);
    drawing = false;
    renderCurrent();
    return;
  }
  lastDrawnBatchWinners = result.winners;

  const stage = document.getElementById('stage');
  const winnersAsContestants = result.winners.map(e =>
    state.contestants.find(c => c.key === e.contestantKey)
  );
  const pool = currentPool(state).map(e =>
    state.contestants.find(c => c.key === e.contestantKey)
  );
  // Pool for cycling animation: include all contestants who still exist. Deduped
  // version (one per contestant) prevents the same name appearing many times in
  // the flash cycler because of weighted entries.
  const uniquePool = [...new Map(pool.map(c => [c.key, c])).values()];
  if (uniquePool.length === 0) uniquePool.push(...winnersAsContestants);

  if (n === 1) {
    await renderSlotPicker(stage, uniquePool, winnersAsContestants[0]);
  } else {
    await renderFlashGrid(stage, uniquePool, winnersAsContestants);
  }

  if (result.poolExhausted && winnersDrawnForPrize(currentPrize()) < currentPrize().quantity) {
    const banner = document.getElementById('live-banner');
    banner.textContent = `Pool exhausted — only ${result.winners.length} winners drawn for this prize.`;
    banner.hidden = false;
  }

  drawing = false;
  awaitingContinue = true;
  saveState(state);
  renderDrawButtonLabel();
  document.getElementById('redraw-btn').hidden = false;
  document.getElementById('batch-override').disabled = true;
}

function onRedraw() {
  if (!awaitingContinue) return;
  if (!confirm('Undo the last batch and re-draw?')) return;
  undoLastBatch(state);
  awaitingContinue = false;
  currentOverride = null;
  lastDrawnBatchWinners = [];
  saveState(state);
  renderCurrent();
}

function downloadWinners() {
  const wb = buildWinnersWorkbook(state);
  const filename = winnersFilename(state.title);
  downloadWorkbook(wb, filename);
}
```

- [ ] **Step 2: Manual QA — full end-to-end run**

1. Go to Setup, upload the HEINZ xlsx, add prizes:
   - Grand Prize / Travel Voucher RM10,000 / qty 1
   - 2nd Prize / Travel Voucher RM5,000 / qty 2
   - 3rd Prize / Air Wheel Smart Luggage / qty 2
   - Consolation Prize / JG Voucher RM100 / qty 20 (keep small for test speed)
2. Enter Live mode. Confirm:
   - Grand Prize: button says "▶ DRAW NEXT 1", vertical slot picker runs, one winner lands
   - Continue → 2nd Prize, 2 winners in a 2×1 grid (flash tiles)
   - Continue → 3rd Prize, 2 winners
   - Consolation: "▶ DRAW NEXT 20", 5×4 grid flashes and lands
   - Continue → end-of-event overlay appears
3. Click 📥 Download → xlsx file downloads with 25 rows (1+2+2+20) + header
4. Open the xlsx — confirm columns and that winners match what was shown
5. Mid-event: click Re-draw after a reveal, verify prior winner's entries return to pool
6. Mid-event: refresh the page → should resume at current prize/batch
7. Batch override: set to "5" before a 20-winner draw, verify button says "▶ DRAW NEXT 5" and only 5 tiles appear; next draw returns to default 20

- [ ] **Step 3: Commit**

```bash
git add js/live.js
git commit -m "feat: live view — batch draws, picker integration, re-draw, download, end-of-event"
```

---

## Task 19: app.js — wire new flows and mid-event resume

**Files:**
- Modify: `js/app.js`

- [ ] **Step 1: Replace `js/app.js`**

```javascript
import { loadState } from './state.js';
import { initSetup } from './setup.js';
import { initLive, syncLive } from './live.js';

const state = loadState();
let liveStarted = false;

function hasSetup() {
  return state.entries.length > 0 && state.prizes.length > 0;
}

function updateNavState() {
  const liveTab = document.querySelector('.view-toggle button[data-view="live"]');
  if (liveTab) {
    liveTab.disabled = !hasSetup();
    liveTab.title = hasSetup() ? '' : 'Add contestants and prizes in Setup first';
  }
}

function switchView(view) {
  if (view === 'live' && !hasSetup()) return;
  document.body.className = 'view-' + view;
  document.querySelectorAll('.view-toggle button').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === view);
  });
  if (view === 'live') {
    if (!liveStarted) { initLive(state); liveStarted = true; }
    else { syncLive(state); }
  }
}

initSetup(state, {
  onStart: () => switchView('live'),
  onStateChange: updateNavState,
});

document.querySelectorAll('[data-view]').forEach(btn => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

updateNavState();

// Mid-event resume: if any prize has drawn batches and the event isn't complete,
// land on Live view.
const anyProgress = state.prizes.some(p => p.drawn.length > 0);
const allComplete = state.prizes.length > 0 &&
  state.prizes.every(p => p.drawn.reduce((s, b) => s + b.winnerKeys.length, 0) >= p.quantity);
if (anyProgress && !allComplete && hasSetup()) {
  switchView('live');
}
```

- [ ] **Step 2: Manual check**

Reload the page after a partial draw; expect to land on Live view at the next undrawn prize. After the full event completes, reload → should still land on Live and show the end-of-event overlay.

- [ ] **Step 3: Commit**

```bash
git add js/app.js
git commit -m "feat: app.js — wire new flows and mid-event resume"
```

---

## Task 20: Full-suite verification + cross-browser manual QA

**Files:** none (QA + any small fixes found)

- [ ] **Step 1: Full automated suite**

Run: `npm test`
Expected: all tests pass (state, identity, io, xlsx-io, picker, wheel). `tests/wheel.test.js` is kept but references the unchanged `js/wheel.js`, so it stays green.

- [ ] **Step 2: Lighthouse-style sanity check in Chrome DevTools**

Open `http://localhost:8765`, DevTools console. Confirm:
- No JS errors or 404s on page load
- No warnings about localStorage quota (xlsx state can get large)
- Autosave indicator doesn't thrash while typing

- [ ] **Step 3: Full dress rehearsal with real HEINZ data**

Open the HEINZ xlsx. Run through the full prize list from the spec:
- Grand Prize × 1
- 2nd Prize × 2
- 3rd Prize × 2
- Consolation × 40

Verify:
- 40-pax Consolation with default batch 20 draws cleanly (2 × 20 or 2 × 20 configured per user prefs — their actual case)
- Download winners xlsx opens cleanly in Excel / Numbers
- No contestant appears in more than one prize

- [ ] **Step 4: Fix anything found; commit as separate small fixes**

If anything breaks, fix it and commit with a descriptive message. Do not bundle QA fixes into feature commits.

```bash
# Example:
git add js/live.js
git commit -m "fix: live-view pool count did not refresh after Continue"
```

---

## Task 21: Surface the deferred preset-winner reminder

**Files:** none (conversation handoff)

- [ ] **Step 1: Before declaring the project complete, surface this message to the user:**

> "Project done. You asked me earlier to remind you — this redesign deleted the Manual/Random preset feature because the audience views the setup screen, so any UI for it would be visible. Want to design a hidden mechanism for preset winners now, or save it for a later session?"

This is intentionally not an implementation task — it's a conversational checkpoint. The agent completing this plan should pause for user input before considering the project truly finished.

---

## Deferred / Future

- **Hidden preset-winner mechanism** — design and implement after this redesign ships. Likely paths: offline JSON hand-edit of exported state before import; hidden keyboard shortcut; or a separate standalone admin tool that bakes presets into an importable JSON.
- **Multi-sheet xlsx support** — current parser reads sheet 1 only. Fine for the HEINZ format.
- **IC-based duplicate detection with fuzzy matching** — e.g., tolerating spaces in IC numbers like `900101 14 1234` vs `900101-14-1234`. Current implementation treats these as different keys; add a normalizer later if needed.
