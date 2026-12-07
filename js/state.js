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
