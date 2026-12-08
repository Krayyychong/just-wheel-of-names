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
