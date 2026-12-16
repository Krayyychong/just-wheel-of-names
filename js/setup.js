import {
  createEmptyState,
  saveState,
  debouncedSave,
  isEventComplete,
} from './state.js';
import {
  downloadStateAsFile,
  pickFile,
  readFileAsText,
  readFileAsArrayBuffer,
  parseImport,
} from './io.js';
import {
  readWorkbook,
  parseWorkbookSheet,
  detectColumnMapping,
  workbookToEntries,
} from './xlsx-io.js';
import { dedupeIntoContestants } from './identity.js';

let state;
let onStartEvent;
let onStateChangeCb;
let lastWorkbook = { headers: [], rows: [] };
let lastWorkbookObj = null;
let lastSheetName = '';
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

function wireEventTitle() {
  const el = document.getElementById('event-title-input');
  el.value = state.title || '';
  el.addEventListener('input', () => {
    state.title = el.value;
    debouncedSave(state);
    onStateChangeCb();
  });
}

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
  document.getElementById('map-sheet').addEventListener('change', (e) => {
    if (!lastWorkbookObj) return;
    lastSheetName = e.target.value;
    lastWorkbook = parseWorkbookSheet(lastWorkbookObj, lastSheetName);
    state.columnMapping = detectColumnMapping(lastWorkbook.headers);
    reprocessEntries();
    renderAll();
    saveState(state);
  });
}

function renderMappingPanel() {
  const panel = document.getElementById('mapping-panel');
  if (!state.columnMapping || lastWorkbook.headers.length === 0) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;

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

function wireAddPrize() {
  document.getElementById('add-prize').addEventListener('click', () => {
    state.prizes.push({
      id: 'p' + Date.now() + '-' + Math.floor(Math.random() * 1e6),
      name: '',
      description: '',
      quantity: null,
      defaultBatchSize: 1,
      drawn: [],
    });
    renderAll();
    debouncedSave(state);
  });
}

const BATCH_OPTIONS = [1, 2, 3, 4, 5, 10, 20];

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
    renderValidation();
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
  qtyInput.type = 'text';
  qtyInput.inputMode = 'numeric';
  qtyInput.placeholder = 'Qty';
  qtyInput.value = prize.quantity == null ? '' : String(prize.quantity);
  qtyInput.addEventListener('input', (e) => {
    const raw = e.target.value.replace(/[^\d]/g, '');
    prize.quantity = raw === '' ? null : parseInt(raw, 10);
    if (prize.quantity && prize.defaultBatchSize > prize.quantity) {
      const allowed = BATCH_OPTIONS.filter(o => o <= prize.quantity);
      prize.defaultBatchSize = allowed.pop() || 1;
    }
    renderValidation();
    debouncedSave(state);
  });
  qtyInput.addEventListener('blur', () => {
    renderPrizes();
  });
  card.appendChild(qtyInput);

  const batchSel = document.createElement('select');
  const cap = prize.quantity && prize.quantity > 0 ? prize.quantity : 1;
  const allowed = BATCH_OPTIONS.filter(o => o <= cap);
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
  if (cap === 1) {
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

function renderValidation() {
  const errors = [];
  state.prizes.forEach((p, i) => {
    if (!p.name.trim()) errors.push(`Prize ${i + 1} needs a name`);
    if (p.quantity == null || p.quantity < 1) {
      errors.push(`Prize ${i + 1} ("${p.name || 'unnamed'}") needs a quantity (minimum 1)`);
    }
  });
  const totalPrizeQty = state.prizes.reduce((s, p) => s + (p.quantity || 0), 0);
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
  const hasAnyDrawn = state.prizes.some(p => p.drawn && p.drawn.length > 0);
  const allComplete = canStart && isEventComplete(state);
  const midEvent = hasAnyDrawn && !allComplete;

  const resetAndStart = () => {
    state.prizes.forEach(p => { p.drawn = []; });
    state.contestants.forEach(c => { c.prizeWonId = null; });
    state.currentPrizeIndex = 0;
    state.currentBatchIndex = 0;
    saveState(state);
    onStartEvent(state);
  };

  if (midEvent) {
    container.appendChild(makeBtn('Resume Event →', 'btn-go-live', canStart, () => onStartEvent(state)));
    container.appendChild(makeBtn('Start Over', 'btn-restart', canStart, () => {
      if (!confirm('This will clear all drawn winners. Continue?')) return;
      resetAndStart();
    }));
  } else {
    const label = allComplete ? 'Start Over →' : 'Enter Live Mode →';
    container.appendChild(makeBtn(label, 'btn-go-live', canStart, resetAndStart));
  }
}

function makeBtn(label, cls, enabled, onClick) {
  const b = document.createElement('button');
  b.className = cls; b.textContent = label; b.disabled = !enabled;
  b.addEventListener('click', onClick);
  return b;
}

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
    lastWorkbook = { headers: [], rows: [] };
    lastWorkbookObj = null;
    lastSheetName = '';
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
