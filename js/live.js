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
import { renderSlotPicker, renderFlashGrid, burstConfetti } from './picker.js';
import { playPopper } from './sfx.js';
import { buildWinnersWorkbook, winnersFilename, downloadWorkbook } from './xlsx-io.js';

let state;
let drawing = false;
let awaitingContinue = false;
let currentOverride = null;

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
  document.getElementById('eoe-setup-btn').addEventListener('click', () => {
    document.querySelector('[data-view="setup"]').click();
  });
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
  const hasAnyDrawn = state.prizes.some(p => (p.drawn || []).length > 0);
  if (hasAnyDrawn && isEventComplete(state)) {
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
  document.getElementById('pool-entries-remaining').textContent = poolEntries.length;
  document.getElementById('pool-remaining').textContent = uniqueInPool;

  renderBatchOverride(prize);
  renderDrawButtonLabel();

  document.getElementById('redraw-btn').hidden = !awaitingContinue;

  if (!awaitingContinue) {
    const stageEl = document.getElementById('stage');
    stageEl.innerHTML = '';
    stageEl.classList.remove('slot-stage');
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
    currentOverride = null;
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

  const stage = document.getElementById('stage');
  const winnersAsContestants = result.winners.map(e =>
    state.contestants.find(c => c.key === e.contestantKey)
  );
  const poolEntries = currentPool(state).concat(result.winners);
  const poolContestants = poolEntries.map(e =>
    state.contestants.find(c => c.key === e.contestantKey)
  ).filter(Boolean);
  const uniquePool = [...new Map(poolContestants.map(c => [c.key, c])).values()];
  if (uniquePool.length === 0) uniquePool.push(...winnersAsContestants);

  if (n === 1) {
    await renderSlotPicker(stage, uniquePool, winnersAsContestants[0]);
  } else {
    await renderFlashGrid(stage, uniquePool, winnersAsContestants);
  }
  burstConfetti(stage, n === 1 ? 60 : Math.min(40 + n * 6, 160));
  playPopper();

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
  saveState(state);
  renderCurrent();
}

function downloadWinners() {
  const wb = buildWinnersWorkbook(state);
  const filename = winnersFilename(state.title);
  downloadWorkbook(wb, filename);
}
