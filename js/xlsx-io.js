import { buildContestantKey, normalizeField } from './identity.js';

function getXLSX() {
  if (typeof globalThis.XLSX !== 'undefined') return globalThis.XLSX;
  throw new Error('XLSX library not available. Load it via <script> or set globalThis.XLSX.');
}

const HEADER_HINTS = [
  /^name$/i, /^full\s*name$/i, /^participant$/i,
  /^ic$/i, /^nric$/i, /^ic\s*(no|number|num)$/i, /^identity/i,
  /^phone$/i, /^contact$/i, /^mobile$/i, /^tel/i, /^hp$/i,
  /^email$/i,
];

function rowLooksLikeHeader(row) {
  const nonEmpty = row.filter(c => String(c ?? '').trim() !== '');
  if (nonEmpty.length < 2) return false;
  return nonEmpty.some(c => {
    const str = String(c).trim();
    return HEADER_HINTS.some(p => p.test(str));
  });
}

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

const WINNER_HEADERS = ['Prize #', 'Prize Name', 'Prize Description', 'Winner #', 'Name', 'IC', 'Phone', 'Drawn At'];

function findOriginalRow(state, contestantKey) {
  const contestant = state.contestants.find(c => c.key === contestantKey);
  if (!contestant) return {};
  const entry = state.entries.find(e => e.id === contestant.entryIds[0]);
  return entry?.row || {};
}

function findColumn(mapping, patterns) {
  if (!mapping) return null;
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
