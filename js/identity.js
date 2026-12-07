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
