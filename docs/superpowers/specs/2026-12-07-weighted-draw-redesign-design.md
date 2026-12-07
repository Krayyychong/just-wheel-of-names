# Pickwheel Redesign — Weighted Lottery Draw with xlsx Import

Status: Draft
Date: 2026-12-07
Author: Krayyychong (via brainstorming with Claude)

## Problem

The current Pickwheel app works for simple events where every name has one entry and every prize has one winner. For real-world lucky draws (e.g., the HEINZ Contest reference dataset) it has three gaps:

1. **No weighted entries.** Contestants who entered a contest multiple times should have proportionally higher odds, but the app treats every name as a single entry.
2. **No multi-pax prizes.** Each prize draws exactly one winner. Real events have prizes like "Consolation × 40 vouchers".
3. **The wheel UI doesn't scale.** A wheel with 500 names is unreadable. The current interaction also forces one-spin-per-winner, so 40 consolation winners means 40 spins.

The Manual/Random preset feature is also removed in this redesign because the audience sees the setup screen during live events — any preset UI or JSON preset field would be visible.

## Goals

- Operator uploads an xlsx file, picks column mappings, and goes live with zero code.
- Weighted draws: a contestant with 5 rows has 5× the chance of any single-row contestant.
- Multi-pax prizes: operator sets a quantity per prize and a default batch size; live view draws a batch at a time.
- Each contestant can win **at most one prize** across the whole event.
- At end of event, operator downloads an xlsx file mapping prizes to winners.
- Autosave to localStorage so a page refresh never loses event state.

## Non-goals

- Preset ("manual") winners — explicitly removed from this redesign. Will be reintroduced later as a hidden mechanism in a separate project (see Open Questions).
- Multi-operator / networked / server-side state. App stays single-page, local-only.
- Support for >20 winners in one batch draw. Prizes larger than 20 pax are split across multiple batches (e.g., 50 pax = 20+20+10).
- Preserving the wheel UI as a user-facing option. Code stays in the tree for reference but is unreferenced.

## Design Overview

The app keeps its two-view structure (Setup → Live) and its single-page vanilla-JS architecture. The changes:

- **Setup** adds an event title field, an xlsx dropzone with column mapping, and a per-prize quantity + default batch size.
- **Live** replaces the wheel with two picker animations: a vertical slot machine for 1-winner draws, and a flash-tile grid for 2–20-winner batch draws.
- **State** gains a separation between **entries** (rows in the xlsx, what the random draw samples from) and **contestants** (unique people, what gets removed when someone wins).
- A new **winners export** produces an xlsx file with one row per winner.

## Data Model

```
Entry        := { id, name, ic, phone?, contestantKey }
Contestant   := { key, name, ic, phone?, entryIds[], prizeWonId? }
Prize        := { id, name, description, quantity, defaultBatchSize,
                  drawn: [{ batchIndex, winnerKeys[], timestamp }] }
EventState   := { title, columnMapping, entries[], contestants[], prizes[],
                  currentPrizeIndex, currentBatchIndex, status }
```

**Identity (`contestantKey`)** is a composite of the columns the operator ticked as "identity columns" during import. Default for Malaysia IC-style data: `name | ic | phone`. If a row has no value for an identity column the empty string is used, so two rows with the same name+IC but one missing phone are treated as the same contestant (phone is confirmation, not required for identity). Each field is normalized before key construction: trim leading/trailing whitespace, collapse internal whitespace to a single space, and lowercase. This means "John  Tan " and "john tan" collapse to the same contestant.

**Status transitions:**
- `setup` → `live` when operator clicks "Enter Live Mode" (requires entries loaded and ≥1 prize)
- `live` → `done` when the last batch of the last prize is drawn
- `done` → `setup` only via "Start New Event" (clears all state)

## Setup View

Vertical layout:

1. **Event title** (full-width text input, sticky top). Placeholder: a fake event name. Autosaved. Shown on live screen header.

2. **Contestants panel** (left half):
   - Dropzone: "Drop .xlsx file here or click to browse". Accepts .xlsx, .xls, .csv.
   - After upload, three mapping controls appear:
     - **Name column** (dropdown, auto-filled with any column literally named "Name" if present)
     - **Identity columns** (checkbox list of all columns; defaults to ticking columns matching `IC` / `NRIC` / `IC Number` and `Phone` / `Contact` / `Mobile`; minimum 1 must be ticked)
     - **Display suffix** (dropdown: "Last 4 of IC" / "Full IC" / "Phone (last 4)" / `<pick any column>` / "None"; defaults to "Last 4 of IC" when an IC-like column exists, else "None")
   - Live summary below the mapping: `N entries loaded · M unique contestants · K rows skipped` (rows missing Name or missing all identity columns are skipped; skipped rows are accessible in a collapsible "Skipped rows" section).
   - Re-uploading clears the previous file, with a confirm dialog if entries exist.

3. **Prize sequence panel** (right half):
   - Each prize is a row with these fields side-by-side:
     - Prize Name (short)
     - Description (longer)
     - Qty (number input, min 1)
     - **Default batch size** (dropdown: 1 / 2 / 3 / 5 / 10 / 20, capped at Qty; only appears when Qty > 1)
   - Per-row buttons: move up, move down, delete.
   - Bottom: `+ Add Prize` button.
   - No Manual/Random toggle.

4. **Footer**:
   - Left: Export JSON, Import JSON, Clear All
   - Right: `Enter Live Mode →` (disabled until entries loaded AND ≥1 prize defined)

## Live View

Four fixed regions, top to bottom:

1. **Event title header** (large, centered). Below the title: a small progress pill `PRIZE 2 of 4 · Batch 2 of 2`.

2. **Prize bar**: prize name (highlighted color) and description (smaller).

3. **Stage** (fills remaining vertical space):
   - **Batch = 1**: full-width vertical slot machine. Names scroll upward, ~4-second deceleration (cubic-bezier ease-out), land in an orange-highlighted center band showing the winner as `Name (****1234)`.
   - **Batch = 2–20**: grid of flash tiles. Each tile cycles through names rapidly (~16 Hz) for ~3s, decelerates, locks on its final name. Tiles stagger their lock-in by 0.1s left-to-right for visual flow. Grid shape by batch size:
     - 2 → 2×1, 3 → 3×1, 5 → 5×1, 10 → 5×2, 20 → 5×4
     - 4/6/7/8/9/11..19 are derived by filling rows of 5 (e.g., 7 → 5+2, 12 → 5+5+2); last row left-aligned.

4. **Footer control bar** (fixed bottom):
   - Left (small text): `N contestants remaining in pool`
   - Center (primary button, large):
     - Before spin: `▶ DRAW NEXT N` where N = min(defaultBatchSize (or current override), remaining in prize)
     - During spin: disabled, `DRAWING…`
     - After spin landed: `✓ CONTINUE →`
   - Right (small controls):
     - Batch size override (dropdown with the same options as setup: 1 / 2 / 3 / 5 / 10 / 20, capped at remaining in prize; styled as a plain counter "20 ▾" so it reads as info not a menu to the audience)
     - ↺ Re-draw (visible only between spin landing and Continue click)
     - ⏹ Exit to Setup (confirm dialog)
     - 📥 Download Winners

**End-of-event screen**: appears after the last batch of the last prize. Shows "EVENT COMPLETE", summary count, a prominent "Download Winners (.xlsx)" button, and a "Start New Event" button.

## Draw Algorithm

**Single winner** (one tile):
1. Let `pool = entries filtered where contestant.prizeWonId == null`.
2. Pick a uniform random index in `pool`. The entry at that index is the winning entry.
3. Weighting is implicit: contestants with more entries have proportionally more rows in `pool`.

**Batch draw** (N winners):
1. Loop N times:
   - Single-winner draw from current pool.
   - Mark the winning contestant's `prizeWonId = currentPrize.id`.
   - Entries whose `contestantKey` equals the winner's key are now excluded from the pool automatically (by the filter in step 1).
2. Record the batch in `prize.drawn[batchIndex] = { winnerKeys, timestamp }`.
3. Uniqueness within the batch and across the whole event is guaranteed by step 1's filter.

**Re-draw (undo):**
- Clear the last `prize.drawn[]` entry.
- Clear `prizeWonId` on each contestant in that batch.
- All their entries re-enter the pool automatically.
- Only allowed between "spin landed" and "Continue". Permanent after Continue.

**Pool exhaustion (edge case):** if `pool.size < batch size`, draw only `pool.size` winners and show a non-blocking banner on the live screen. If the pool empties before a prize's quantity is satisfied, the remaining tiles for that prize are skipped, the prize is marked done with its partial winner list, and the event proceeds to the next prize (or to `status: done` if it was the last). The user said this won't happen in practice, but handling is minimal and safe.

## Persistence & Export

**Autosave (localStorage):**
- Full `EventState` serialized on every mutation. A single global debounce of ~250ms (not per-field) coalesces bursts of input (e.g., typing in the event title) into one write per quiet period.
- Loaded on page init; if present, the operator resumes exactly where they left off, including mid-event.

**JSON export/import** (kept from current app):
- Full state snapshot. Useful as a mid-event backup (e.g., operator's laptop dies, load JSON on backup machine).

**Winners xlsx export:**
- Triggered by the 📥 button in the live footer or the end-of-event screen.
- One sheet, columns: `Prize # | Prize Name | Prize Description | Winner # (within prize) | Name | IC | Phone | Drawn At`.
- Includes all winners drawn so far (safe to download mid-event).
- Filename: `<EventTitle>-winners-<YYYYMMDD-HHMM>.xlsx` (title sanitized for filesystem).
- Uses the same SheetJS library used for import.

## Code Structure

Changes to existing files (same module boundaries, same vanilla-JS architecture):

| File | Change |
|---|---|
| `index.html` | Rewrite setup/live markup for new layouts |
| `css/style.css` | New styles for dropzone, grid tiles, slot machine, flash animation, control bar |
| `js/state.js` | New data model (entries, contestants, prizes with qty/batchSize, drawn log) |
| `js/setup.js` | Replace Names/CSV tabs with xlsx dropzone + column mapping UI; prize rows with qty + batch; delete Manual/Random |
| `js/live.js` | Batch draws; weighted sampling; within-event uniqueness; re-draw support |
| `js/picker.js` | **New.** Vertical slot machine (batch=1) and flash-tile grid (batch 2–20) |
| `js/wheel.js` | **Keep in tree, unreferenced.** Not deleted (operator preference). |
| `js/io.js` | Add xlsx import (parse + header detection) and xlsx winner export; keep JSON export/import |
| `js/app.js` | Wire the new flows |
| `tests/` | Update for new state shape; add tests for weighted draws, within-event uniqueness, xlsx parse/export; keep existing wheel.test.js as-is |

## Dependencies

- **SheetJS Community Edition (`xlsx`)** — MIT licensed. Handles xlsx/xls/csv parse and write. Loaded via npm (project already uses npm for vitest). Replaces the current hand-rolled CSV parser in `io.js`.

No other new dependencies.

## Testing

- Keep vitest (already configured).
- **Unit tests:**
  - Identity key derivation from column mapping (including missing values, whitespace normalization, case sensitivity).
  - Weighted sampling correctness: chi-squared test over many iterations to verify a 5-entry contestant wins ~5× as often as a 1-entry contestant.
  - Within-event uniqueness: no contestant appears in two prizes' winner lists.
  - Pool state after each draw: all entries of winners are removed.
  - xlsx header detection fuzzy-matching.
- **Integration tests:**
  - End-to-end event flow: import xlsx → run all prizes → export winners.
  - Autosave/resume: mid-event state survives a simulated page reload.
  - Re-draw undoes exactly the last batch.
- **Manual QA:** picker animations (slot deceleration, flash lock-in stagger), live view layout at 1920×1080 with 1 / 5 / 10 / 20 tile batches.

## Open Questions

- **Preset winners** are deferred. Operator will want to re-add this as a hidden mechanism (likely offline JSON hand-edit, hidden keyboard shortcut, or separate admin tool) after this redesign ships. **Reminder should be surfaced at the end of this project** before declaring it done.
