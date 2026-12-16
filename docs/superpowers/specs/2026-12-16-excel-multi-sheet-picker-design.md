# Excel Multi-Sheet Picker

Status: Draft
Date: 2026-12-16
Author: Krayyychong (via brainstorming with Claude)

## Problem

When an operator drops an Excel file onto the setup dropzone, the app silently uses the first sheet (`wb.SheetNames[0]` in `js/xlsx-io.js`). Real-world files from clients routinely contain multiple sheets — summary tabs, instructions, raw exports, pivot tables — and the entries live in a tab that may not be the first. There is no UI signal that more sheets exist, and no way to switch to a different one. The operator has to re-export or re-arrange the file outside the app.

## Goals

- Operator drops a multi-sheet Excel file and can pick which sheet holds the entries.
- Single-sheet files behave exactly as today — no new UI appears.
- Switching sheets is non-blocking: data loads immediately with a sensible default, and the operator can change the sheet at any time while the file is still in session memory.

## Non-goals

- Persisting the sheet choice across page reloads. The raw workbook isn't stored; a reload means a re-upload. (Same pattern as the current app.)
- Combining multiple sheets into one entries list.
- Previewing sheet contents inside the dropdown. The mapping panel and counts already act as the preview once a sheet is active.
- Pre-selecting a sheet based on name heuristics (e.g., "Entries", "Data"). Default is the first non-empty sheet, which is good enough; the operator confirms via the dropdown.

## Design Overview

Split sheet discovery from sheet parsing in `xlsx-io.js`. Keep the full XLSX workbook object in `setup.js` module state while the file is loaded, so switching sheets doesn't require re-reading bytes. Render a sheet dropdown at the top of the mapping panel; hide it when the workbook has only one sheet. On sheet change, re-parse that sheet, re-run column auto-detection (columns differ per sheet), rebuild entries and contestants, re-render.

No change to persistence, JSON import/export, or the live view.

## Components

### `js/xlsx-io.js`

Replace the single `parseWorkbookBytes(bytes)` function with two:

- **`readWorkbook(bytes)`** → `{ workbook, sheetNames, defaultSheet }`
  - `workbook`: the raw `XLSX.read` result, kept for subsequent sheet parses.
  - `sheetNames`: `wb.SheetNames` as-is.
  - `defaultSheet`: the first sheet whose `sheet_to_json(..., { header: 1 })` returns a non-empty array; falls back to `sheetNames[0]` if every sheet is empty.
- **`parseWorkbookSheet(workbook, sheetName)`** → `{ headers, rows }`
  - Houses the existing header-row-detection + row-mapping logic from the current `parseWorkbookBytes`, operating on the chosen sheet.
  - Returns `{ headers: [], rows: [] }` for an empty sheet (same contract as today).

The old `parseWorkbookBytes` export is removed — nothing else in the app imports it (verified by grep).

### `js/setup.js`

- Module-level state: add `lastWorkbookObj` (the XLSX workbook) and `lastSheetName` (string). Keep `lastWorkbook` as the parsed `{ headers, rows }` for the active sheet (no shape change there).
- `handleFile(file)`:
  1. Read bytes.
  2. Call `readWorkbook(bytes)` → store `lastWorkbookObj`, set `lastSheetName = defaultSheet`.
  3. Call `parseWorkbookSheet(lastWorkbookObj, lastSheetName)` → store in `lastWorkbook`.
  4. `state.columnMapping = detectColumnMapping(lastWorkbook.headers)`.
  5. Reprocess entries, render, save.
- `renderMappingPanel()`:
  - Render a sheet `<select>` at the top of the panel. Options = `lastWorkbookObj.SheetNames`, selected = `lastSheetName`.
  - Row (label + select) is hidden when `SheetNames.length <= 1`.
  - On change: set `lastSheetName`, re-parse via `parseWorkbookSheet`, reset `state.columnMapping` via `detectColumnMapping` (not preserved from the previous sheet — columns likely differ), reprocess entries, re-render, save.
  - **No confirm prompt on sheet switch**, even when `state.entries.length > 0`. Unlike `handleFile` (which confirms because a new file replaces everything), switching sheets is still within the same uploaded file and is the natural follow-up to the dropdown appearing. The confirm would be noise.
- JSON import path: clear `lastWorkbookObj` and `lastSheetName` alongside the existing `lastWorkbook` reset. The dropdown disappears because the imported state has no workbook attached (same as today for any post-import session).

### `index.html`

Add one row inside the existing `#mapping-panel`, above the name selector:

```html
<label class="mapping-row" id="sheet-row" hidden>
  Sheet
  <select id="map-sheet"></select>
</label>
```

`hidden` is toggled by `renderMappingPanel` based on sheet count.

### `css`

No new rules required — the row reuses the `.mapping-row` / label-select styling already used by the name and suffix selectors. Confirm during implementation; add minimal spacing only if needed.

## Data Flow

```
File drop
  → readFileAsArrayBuffer
  → readWorkbook(bytes)                        [new]
      → { workbook, sheetNames, defaultSheet }
  → parseWorkbookSheet(workbook, defaultSheet) [new]
      → { headers, rows }
  → detectColumnMapping(headers)
  → workbookToEntries(rows, mapping)
  → render

Sheet dropdown change
  → parseWorkbookSheet(workbook, newSheet)     [new]
  → detectColumnMapping(headers)               [reset, not preserved]
  → workbookToEntries(rows, mapping)
  → render
```

## State

No shape change to `state`. The sheet choice is session-ephemeral, held in `setup.js` module state (same place `lastWorkbook` already lives). This mirrors the existing model: `state` captures the operator's event (title, prizes, drawn winners, mapping, entries), not the file it came from.

Confirmed consequence: if the user picks sheet B, draws some winners, then reloads the page, they'll need to re-upload the file to change the sheet. They can still keep drawing against the already-materialised entries. This is acceptable — identical to today's behaviour where column-mapping tweaks after a reload also require a re-upload.

## Error Handling

- Workbook with zero sheets (malformed file) — `readWorkbook` throws; `handleFile` catches as today and shows "Could not parse file: …".
- Workbook where every sheet is empty — `defaultSheet` is `sheetNames[0]`, parse returns zero rows, entry count shows 0. Operator can switch sheets or re-upload. No special-case alert.
- Switching to an empty sheet — entries become 0, the existing "At least one identity column is required" / validation paths already handle the empty state gracefully.

## Testing

Add `tests/xlsx-io-multi-sheet.test.js` (or extend an existing xlsx-io test file if one exists):

- **Two-sheet workbook, both populated.** Build in-memory via `XLSX.utils` → bytes → `readWorkbook` returns both sheet names; `parseWorkbookSheet` on each returns that sheet's headers and rows.
- **Three sheets, first empty.** `defaultSheet` is the second (first non-empty) sheet.
- **All sheets empty.** `defaultSheet` falls back to `sheetNames[0]`; `parseWorkbookSheet` returns `{ headers: [], rows: [] }`.
- **Single-sheet workbook.** `sheetNames.length === 1`, `defaultSheet === sheetNames[0]` — preserves today's behaviour.

No UI test required; the dropdown wiring is thin glue and will be exercised manually using a multi-sheet xlsx fixture.

## Open Questions

None.
