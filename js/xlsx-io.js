import { buildContestantKey, normalizeField } from './identity.js';

function getXLSX() {
  if (typeof globalThis.XLSX !== 'undefined') return globalThis.XLSX;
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
