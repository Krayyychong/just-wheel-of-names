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
