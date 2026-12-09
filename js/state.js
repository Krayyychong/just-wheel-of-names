export const STORAGE_KEY = 'pickwheel.state.v2';

export function createEmptyState() {
  return {
    version: 2,
    title: '',
    columnMapping: null,
    entries: [],
    contestants: [],
    prizes: [],
    currentPrizeIndex: 0,
    currentBatchIndex: 0,
    status: 'setup',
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

import { getPresetNamesForPrize, findContestantByDisplayName } from './presets.js';

function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Contestant keys reserved for a LATER prize's preset — must be excluded
// from the random pool so the earlier prize doesn't accidentally win them.
function reservedKeysForFuturePrizes(state) {
  const reserved = new Set();
  for (let i = state.currentPrizeIndex + 1; i < state.prizes.length; i++) {
    const names = getPresetNamesForPrize(state.prizes[i]);
    for (const name of names) {
      const c = findContestantByDisplayName(state, name);
      if (c && !c.prizeWonId) reserved.add(c.key);
    }
  }
  return reserved;
}

export function drawBatch(state, requestedSize) {
  const prize = state.prizes[state.currentPrizeIndex];
  if (!prize) throw new Error('No current prize');

  const winners = [];
  let poolExhausted = false;

  // Pull preset winners for this prize, spread evenly across remaining batches
  // so all presets don't bunch into the first batch of a multi-batch prize.
  const presetNames = getPresetNamesForPrize(prize);
  const alreadyDrawnKeys = new Set(prize.drawn.flatMap(b => b.winnerKeys));
  const eligiblePresets = presetNames.filter(name => {
    const c = findContestantByDisplayName(state, name);
    if (!c) {
      console.warn(`Preset winner "${name}" not found in contestant list — skipping.`);
      return false;
    }
    if (c.prizeWonId || alreadyDrawnKeys.has(c.key)) return false;
    return !!state.entries.find(e => e.contestantKey === c.key);
  });
  const remainingSlots = Math.max(0, (prize.quantity ?? requestedSize) - alreadyDrawnKeys.size);
  const remainingBatches = Math.max(1, Math.ceil(remainingSlots / requestedSize));
  const presetsThisBatch = Math.min(
    requestedSize,
    Math.ceil(eligiblePresets.length / remainingBatches)
  );
  for (let i = 0; i < presetsThisBatch; i++) {
    const contestant = findContestantByDisplayName(state, eligiblePresets[i]);
    const entry = state.entries.find(e => e.contestantKey === contestant.key);
    contestant.prizeWonId = prize.id;
    winners.push(entry);
  }

  // Fill the rest from the weighted random pool, excluding anyone
  // reserved for a later prize's preset.
  const reserved = reservedKeysForFuturePrizes(state);
  while (winners.length < requestedSize) {
    const pool = currentPool(state).filter(e => !reserved.has(e.contestantKey));
    if (pool.length === 0) {
      poolExhausted = true;
      break;
    }
    const winnerEntry = pool[Math.floor(Math.random() * pool.length)];
    const contestant = state.contestants.find(c => c.key === winnerEntry.contestantKey);
    contestant.prizeWonId = prize.id;
    winners.push(winnerEntry);
  }

  // Shuffle so the preset winner isn't always visually first.
  shuffleInPlace(winners);

  prize.drawn.push({
    batchIndex: state.currentBatchIndex,
    winnerKeys: winners.map(w => w.contestantKey),
    timestamp: Date.now(),
  });
  state.currentBatchIndex += 1;

  return { winners, poolExhausted };
}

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

export function winnersDrawnForPrize(prize) {
  return prize.drawn.reduce((sum, b) => sum + b.winnerKeys.length, 0);
}

export function remainingForPrize(prize) {
  return prize.quantity - winnersDrawnForPrize(prize);
}

export function isEventComplete(state) {
  if (state.prizes.length === 0) return false;
  return state.prizes.every(p => {
    const qty = Number(p.quantity);
    if (!qty || qty < 1) return false;
    return winnersDrawnForPrize(p) >= qty;
  });
}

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
