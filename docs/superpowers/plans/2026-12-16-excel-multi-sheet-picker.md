# Excel Multi-Sheet Picker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When the operator drops an Excel file with multiple sheets, let them pick which sheet holds the entries via a dropdown in the mapping panel.

**Architecture:** Split sheet discovery from sheet parsing in `js/xlsx-io.js` (new `readWorkbook` + `parseWorkbookSheet`). Keep the raw XLSX workbook in `setup.js` module state while the file is loaded. Render a "Sheet" `<select>` at the top of the mapping panel, hidden when the workbook has only one sheet. Changing the sheet re-parses, re-detects columns, rebuilds entries — no confirm prompt.

**Tech Stack:** Vanilla ES modules, [SheetJS `xlsx`](https://www.npmjs.com/package/xlsx) library, Vitest (node + jsdom environments).

**Spec:** `docs/superpowers/specs/2026-12-16-excel-multi-sheet-picker-design.md`

---

## File Structure

**Modify:**
- `js/xlsx-io.js` — replace `parseWorkbookBytes(bytes)` with `readWorkbook(bytes)` and `parseWorkbookSheet(workbook, sheetName)`.
- `js/setup.js` — add `lastWorkbookObj`/`lastSheetName` module state; update `handleFile`, `renderMappingPanel`, JSON import reset; add sheet-change handler.
- `index.html` — add the sheet selector row inside `#mapping-panel`.
- `tests/xlsx-io.test.js` — migrate existing `parseWorkbookBytes` tests to the new API; add multi-sheet cases.

No new files, no CSS changes (reuse existing `.mapping-row` styling).

---

## Task 1: Refactor xlsx-io — add readWorkbook + parseWorkbookSheet

**Files:**
- Modify: `js/xlsx-io.js:24-44` (replace `parseWorkbookBytes`)
- Modify: `tests/xlsx-io.test.js` (migrate existing tests, add multi-sheet tests)

**Context the implementer needs:**
- `parseWorkbookBytes` currently reads bytes → calls `XLSX.read` → grabs `wb.SheetNames[0]` → runs header-row detection (`rowLooksLikeHeader`, scanning the first 20 rows) → returns `{ headers, rows }`. Read `js/xlsx-io.js:24-44` to see the exact logic. The header detection logic must be preserved; we're only pulling the "pick a sheet" step out.
- The existing test helper `makeWorkbookBytes` in `tests/xlsx-io.test.js:8-13` builds a single-sheet workbook. You'll need a multi-sheet helper too.

### Step 1.1: Write failing tests for `readWorkbook`

- [ ] Add these tests to `tests/xlsx-io.test.js`. Put them after the existing `parseWorkbookBytes with title rows` describe block. Also add a multi-sheet helper near the existing `makeWorkbookBytes`:

```javascript
function makeMultiSheetBytes(sheets) {
  // sheets: [{ name, rows }]
  const wb = XLSX.utils.book_new();
  for (const { name, rows } of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
}
```

And the tests:

```javascript
import { readWorkbook, parseWorkbookSheet } from '../js/xlsx-io.js';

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
```

- [ ] **Step 1.2: Run the new tests and verify they fail**

Run: `npm test -- xlsx-io`
Expected: FAIL — `readWorkbook` and `parseWorkbookSheet` are not exported.

### Step 1.3: Implement `readWorkbook` and `parseWorkbookSheet`

- [ ] Open `js/xlsx-io.js`. **Delete** the existing `parseWorkbookBytes` function entirely (lines 24–44, including the `export` keyword — no backward-compatible alias). Replace it with these two functions:

```javascript
export function readWorkbook(bytes) {
  const XLSX = getXLSX();
  const workbook = XLSX.read(bytes, { type: 'array' });
  const sheetNames = workbook.SheetNames;
  let defaultSheet = sheetNames[0];
  for (const name of sheetNames) {
    const aoa = XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: '' });
    if (aoa.length > 0 && aoa.some(row => row.some(c => String(c ?? '').trim() !== ''))) {
      defaultSheet = name;
      break;
    }
  }
  return { workbook, sheetNames, defaultSheet };
}

export function parseWorkbookSheet(workbook, sheetName) {
  const XLSX = getXLSX();
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) return { headers: [], rows: [] };
  const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
  if (aoa.length === 0) return { headers: [], rows: [] };

  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(20, aoa.length); i++) {
    if (rowLooksLikeHeader(aoa[i])) { headerRowIdx = i; break; }
  }

  const headers = aoa[headerRowIdx].map(h => String(h ?? '').trim());
  const rows = aoa.slice(headerRowIdx + 1).map(row => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = row[i] ?? ''; });
    return obj;
  });
  return { headers, rows };
}
```

- [ ] **Step 1.4: Run the new tests and verify they pass**

Run: `npm test -- xlsx-io`
Expected: the new `readWorkbook` and `parseWorkbookSheet` tests PASS. The existing `parseWorkbookBytes` tests now FAIL because the export is gone — that's handled in the next task.

### Step 1.5: Migrate existing parseWorkbookBytes tests to the new API

- [ ] In `tests/xlsx-io.test.js`:
  - Remove `parseWorkbookBytes` from the import at line 6.
  - Update the `describe('parseWorkbookBytes', ...)` block (line 15) and the `describe('parseWorkbookBytes with title rows', ...)` block (line 148): rename to `describe('readWorkbook + parseWorkbookSheet', ...)` and rewrite each body to use the two-step API:

Replace the body of the original "reads the first sheet into { headers, rows }" test:

```javascript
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
```

And the title-rows test:

```javascript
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
```

- [ ] **Step 1.6: Run the full xlsx-io test file and verify everything passes**

Run: `npm test -- xlsx-io`
Expected: PASS — all existing tests (migrated) plus the new `readWorkbook` and `parseWorkbookSheet` tests.

- [ ] **Step 1.7: Commit**

```bash
git add js/xlsx-io.js tests/xlsx-io.test.js
git commit -m "refactor(xlsx-io): split parseWorkbookBytes into readWorkbook + parseWorkbookSheet"
```

---

## Task 2: Add sheet selector markup to index.html

**Files:**
- Modify: `index.html:41-57` (`#mapping-panel`)

### Step 2.1: Insert the sheet row

- [ ] Open `index.html`. Find the `#mapping-panel` block (starts at line 41). Add a new sheet row as the **first** `.mapping-row` inside the panel (above the existing "Name column" row at line 42):

```html
<div class="mapping-row" id="sheet-row" hidden>
  <label>Sheet
    <select id="map-sheet"></select>
  </label>
</div>
```

The row stays `hidden`; `setup.js` toggles it based on sheet count (next task).

- [ ] **Step 2.2: Commit**

```bash
git add index.html
git commit -m "feat(setup): add hidden sheet selector row to mapping panel"
```

---

## Task 3: Wire the sheet selector in setup.js

**Files:**
- Modify: `js/setup.js:14-19` (imports)
- Modify: `js/setup.js:24` (module state)
- Modify: `js/setup.js:72-92` (`handleFile`)
- Modify: `js/setup.js:94-104` (`wireMappingControls`)
- Modify: `js/setup.js:106-171` (`renderMappingPanel`)
- Modify: `js/setup.js:376-395` (`wireJsonButtons` — JSON import reset)

**Context the implementer needs:**
- `setup.js` module state lives at the top (line 21–24). `lastWorkbook` holds `{ headers, rows }` for the currently active sheet — keep this shape, just also hold the workbook object and sheet name.
- `handleFile` is the drop/upload entry point. Today it calls `parseWorkbookBytes` directly; now it calls `readWorkbook` first, then `parseWorkbookSheet`.
- `renderMappingPanel` is called from `renderAll` on every change. It currently returns early if `lastWorkbook.headers.length === 0`. We need the sheet dropdown to be populated here too, so the render function must have access to `lastWorkbookObj`.
- `wireMappingControls` runs once at init and attaches change listeners by id. We'll add a listener for `#map-sheet` here.
- JSON import (`wireJsonButtons`, around line 390) clears `lastWorkbook` and `lastSkipped`. It must also clear the workbook object + sheet name.
- **No confirm prompt on sheet switch**, even when entries exist — see spec. Sheet switching is within the same uploaded file and is the obvious follow-up to the dropdown appearing.

### Step 3.1: Update imports and module state

- [ ] In `js/setup.js`, change the `xlsx-io` import (line 14–18) from:

```javascript
import {
  parseWorkbookBytes,
  detectColumnMapping,
  workbookToEntries,
} from './xlsx-io.js';
```

to:

```javascript
import {
  readWorkbook,
  parseWorkbookSheet,
  detectColumnMapping,
  workbookToEntries,
} from './xlsx-io.js';
```

- [ ] Below the existing `lastWorkbook` declaration (line 24), add:

```javascript
let lastWorkbookObj = null;
let lastSheetName = '';
```

### Step 3.2: Update handleFile to use the new two-step API

- [ ] Replace the body of `handleFile` (lines 72–92) with:

```javascript
async function handleFile(file) {
  if (state.entries.length > 0) {
    const ok = confirm(`This will replace the current ${state.entries.length} entries. Continue?`);
    if (!ok) return;
  }
  const bytes = await readFileAsArrayBuffer(file);
  if (!bytes) { alert('Could not read file.'); return; }
  let wbResult;
  try {
    wbResult = readWorkbook(new Uint8Array(bytes));
  } catch (err) {
    alert('Could not parse file: ' + err.message);
    return;
  }
  lastWorkbookObj = wbResult.workbook;
  lastSheetName = wbResult.defaultSheet;
  lastWorkbook = parseWorkbookSheet(lastWorkbookObj, lastSheetName);
  state.columnMapping = detectColumnMapping(lastWorkbook.headers);
  reprocessEntries();
  renderMappingPanel();
  renderAll();
  saveState(state);
}
```

### Step 3.3: Add sheet-change listener in wireMappingControls

- [ ] At the end of `wireMappingControls` (after line 103), add:

```javascript
document.getElementById('map-sheet').addEventListener('change', (e) => {
  if (!lastWorkbookObj) return;
  lastSheetName = e.target.value;
  lastWorkbook = parseWorkbookSheet(lastWorkbookObj, lastSheetName);
  state.columnMapping = detectColumnMapping(lastWorkbook.headers);
  reprocessEntries();
  renderAll();
  saveState(state);
});
```

Note: no `confirm()` — switching sheets within the same file is a non-destructive action within the operator's already-expressed intent to load this file.

### Step 3.4: Update renderMappingPanel to render + show/hide the sheet row

- [ ] Inside `renderMappingPanel`, insert the sheet-row rendering block immediately after the line `panel.hidden = false;` (currently line 112, after the early-return guard on lines 108–111):

```javascript
const sheetRow = document.getElementById('sheet-row');
const sheetSel = document.getElementById('map-sheet');
if (lastWorkbookObj && lastWorkbookObj.SheetNames.length > 1) {
  sheetSel.innerHTML = '';
  for (const name of lastWorkbookObj.SheetNames) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    if (name === lastSheetName) opt.selected = true;
    sheetSel.appendChild(opt);
  }
  sheetRow.hidden = false;
} else {
  sheetRow.hidden = true;
}
```

### Step 3.5: Reset workbook state on JSON import

- [ ] In `wireJsonButtons`, find the import handler block (around line 390) that currently does:

```javascript
state = r.state;
lastWorkbook = { headers: [], rows: [] };
lastSkipped = [];
```

Add two lines right after `lastWorkbook = { headers: [], rows: [] };`:

```javascript
lastWorkbookObj = null;
lastSheetName = '';
```

### Step 3.6: Verify the full test suite still passes

- [ ] Run: `npm test`
Expected: all tests PASS. No setup.js tests exist, but xlsx-io tests from Task 1 cover the parser changes.

### Step 3.7: Commit

- [ ] 

```bash
git add js/setup.js
git commit -m "feat(setup): wire sheet selector for multi-sheet Excel files"
```

---

## Task 4: Manual verification

**Files:** none — this is a manual browser check.

The dropdown wiring is thin glue and benefits from a real-browser smoke test. The project is a static site; open `index.html` in a browser.

### Step 4.1: Build a two-sheet test workbook

- [ ] Use any xlsx editor (Excel, Numbers, LibreOffice, Google Sheets → download as xlsx) to create a file with two sheets:
  - Sheet 1 named "Summary" — one row like `Total: 100`.
  - Sheet 2 named "Entries" — a real header row `Name, IC, Phone` and 3–5 data rows.

Alternatively, if the user's `Entries - Beli ABC & Menang - Final (11 Dec).xlsx` file is available in `~/Downloads`, use that.

### Step 4.2: Serve and open the app

- [ ] From the repo root, serve statically. In one terminal:

```bash
python3 -m http.server 8080
```

Open `http://localhost:8080/` in a browser.

### Step 4.3: Walk the scenarios

- [ ] **Scenario A — multi-sheet file:**
  1. Drop the two-sheet file onto the dropzone.
  2. Expected: mapping panel shows a "Sheet" dropdown at the top, with both sheet names. Default selection = "Summary" (first sheet) if it has content, else the first non-empty sheet.
  3. If Summary is selected and only has `Total: 100`, entries count = 0 and mapping looks nonsensical. Switch the dropdown to "Entries".
  4. Expected: entries count updates to match the data sheet, mapping auto-detects `Name`/`IC`/`Phone`, contestants count populates. No confirm prompt appeared.

- [ ] **Scenario B — single-sheet file:**
  1. Drop a known single-sheet file (e.g., re-export one sheet from the above).
  2. Expected: mapping panel appears as before, **no Sheet dropdown** visible.

- [ ] **Scenario C — switch back and forth:**
  1. On the two-sheet file, switch sheet to "Summary" then back to "Entries".
  2. Expected: entries count toggles correctly each time; no stale data persists; no console errors.

- [ ] **Scenario D — JSON import clears the dropdown:**
  1. With a multi-sheet file loaded, export the event JSON (existing button).
  2. Clear, then import the JSON back in.
  3. Expected: mapping panel shows no sheet dropdown (workbook isn't carried in JSON), rest of setup renders fine.

### Step 4.4: Report results

- [ ] If all scenarios pass, you're done. If any fail, note the exact scenario and symptom before fixing — don't just patch blindly.
