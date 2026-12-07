import { loadState } from './state.js';
import { initSetup } from './setup.js';
import { initLive, syncLive } from './live.js';

const state = loadState();
let liveStarted = false;

function hasSetup() {
  return state.entries.length > 0 && state.prizes.length > 0;
}

function updateNavState() {
  const liveTab = document.querySelector('.view-toggle button[data-view="live"]');
  if (liveTab) {
    liveTab.disabled = !hasSetup();
    liveTab.title = hasSetup() ? '' : 'Add contestants and prizes in Setup first';
  }
}

function switchView(view) {
  if (view === 'live' && !hasSetup()) return;
  document.body.className = 'view-' + view;
  document.querySelectorAll('.view-toggle button').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === view);
  });
  if (view === 'live') {
    if (!liveStarted) { initLive(state); liveStarted = true; }
    else { syncLive(state); }
  }
}

initSetup(state, {
  onStart: () => switchView('live'),
  onStateChange: updateNavState,
});

document.querySelectorAll('[data-view]').forEach(btn => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

updateNavState();

const anyProgress = state.prizes.some(p => p.drawn && p.drawn.length > 0);
const allComplete = state.prizes.length > 0 &&
  state.prizes.every(p => (p.drawn || []).reduce((s, b) => s + b.winnerKeys.length, 0) >= p.quantity);
if (anyProgress && !allComplete && hasSetup()) {
  switchView('live');
}
