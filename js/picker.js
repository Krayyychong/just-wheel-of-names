import { playTick, playWinChime, startTickSequence } from './sfx.js';

const CONFETTI_COLORS = ['#f59e0b', '#ef4444', '#10b981', '#3b82f6', '#a855f7', '#ec4899', '#eab308', '#ffffff'];

function spawnBurst(layer, originX, originY, direction, count) {
  const w = layer.clientWidth;
  const h = layer.clientHeight;
  for (let i = 0; i < count; i++) {
    const piece = document.createElement('div');
    const shape = Math.random();
    if (shape < 0.5) piece.className = 'confetti-piece ribbon';
    else if (shape < 0.8) piece.className = 'confetti-piece';
    else piece.className = 'confetti-piece circle';

    const angle = (direction - 50 + Math.random() * 100) * Math.PI / 180;
    const velocity = 420 + Math.random() * 480;
    const dx = Math.cos(angle) * velocity;
    const upwardBoost = 180 + Math.random() * 260;
    const peak = -(Math.abs(Math.sin(angle)) * velocity * 0.7 + upwardBoost);
    const dy = h + 80;
    const rot = (Math.random() * 1600) - 800;
    const color = CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)];
    const delay = Math.random() * 120;
    const duration = 1800 + Math.random() * 900;

    const isRibbon = piece.classList.contains('ribbon');
    const isCircle = piece.classList.contains('circle');
    if (isRibbon) {
      piece.style.setProperty('--w', (3 + Math.random() * 2) + 'px');
      piece.style.setProperty('--h', (14 + Math.random() * 14) + 'px');
    } else if (isCircle) {
      const s = 5 + Math.random() * 5;
      piece.style.setProperty('--w', s + 'px');
      piece.style.setProperty('--h', s + 'px');
    } else {
      piece.style.setProperty('--w', (6 + Math.random() * 4) + 'px');
      piece.style.setProperty('--h', (8 + Math.random() * 6) + 'px');
    }

    piece.style.setProperty('--origin-x', originX + 'px');
    piece.style.setProperty('--origin-y', originY + 'px');
    piece.style.setProperty('--dx', dx + 'px');
    piece.style.setProperty('--dy', dy + 'px');
    piece.style.setProperty('--peak', peak + 'px');
    piece.style.setProperty('--rot', rot + 'deg');
    piece.style.setProperty('--dur', duration + 'ms');
    piece.style.setProperty('--delay', delay + 'ms');
    piece.style.background = color;
    piece.style.boxShadow = '0 0 1px rgba(0,0,0,0.3)';
    layer.appendChild(piece);
  }
}

export function burstConfetti(stageEl, totalCount = 120) {
  const layer = document.createElement('div');
  layer.className = 'confetti-layer';
  stageEl.appendChild(layer);
  const w = stageEl.clientWidth;
  const perSide = Math.ceil(totalCount / 2);
  spawnBurst(layer, w * 0.08, 20, 60, perSide);
  spawnBurst(layer, w * 0.92, 20, 120, perSide);
  setTimeout(() => layer.remove(), 3200);
}

export function gridShapeForBatchSize(n) {
  if (n <= 5) return { cols: n, rows: 1 };
  const cols = 5;
  const rows = Math.ceil(n / cols);
  return { cols, rows };
}

export function renderSlotPicker(stageEl, pool, winner) {
  const ROW_HEIGHT = 80;
  const rowHeightPx = ROW_HEIGHT + 'px';
  const stripNames = [];
  const sampleCount = Math.max(30, pool.length);
  for (let i = 0; i < sampleCount; i++) {
    stripNames.push(pool[Math.floor(Math.random() * pool.length)]);
  }
  stripNames.push(winner);

  stageEl.innerHTML = '';
  stageEl.classList.add('slot-stage');
  stageEl.style.setProperty('--slot-row-height', rowHeightPx);

  const band = document.createElement('div');
  band.className = 'slot-band';
  stageEl.appendChild(band);

  const strip = document.createElement('div');
  strip.className = 'slot-strip';
  for (const c of stripNames) {
    const row = document.createElement('div');
    row.className = 'slot-row';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = c.displayName;
    row.appendChild(nameSpan);
    if (c.displaySuffix) {
      const suf = document.createElement('span');
      suf.className = 'suffix';
      suf.textContent = `(${c.displaySuffix})`;
      row.appendChild(suf);
    }
    strip.appendChild(row);
  }
  stageEl.appendChild(strip);

  return new Promise(resolve => {
    requestAnimationFrame(() => {
      const winnerIndex = stripNames.length - 1;
      const stageHeight = stageEl.clientHeight;
      const bandHeight = stageHeight * 0.30;
      const translateY = -(winnerIndex * ROW_HEIGHT) + (bandHeight / 2 - ROW_HEIGHT / 2);
      strip.style.transform = `translateY(${translateY}px)`;
      const winnerRow = strip.children[winnerIndex];
      winnerRow.classList.add('winner');
      const stopTicks = startTickSequence(3800, 35, 240);
      setTimeout(() => {
        stopTicks();
        playWinChime();
      }, 3900);
      setTimeout(resolve, 4100);
    });
  });
}

export function renderFlashGrid(stageEl, pool, winners) {
  const n = winners.length;
  const { cols, rows } = gridShapeForBatchSize(n);
  stageEl.innerHTML = '';
  stageEl.classList.remove('slot-stage');
  const grid = document.createElement('div');
  grid.className = 'tile-grid';
  grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  grid.style.gridTemplateRows = `repeat(${rows}, 1fr)`;

  const tiles = [];
  for (let i = 0; i < n; i++) {
    const tile = document.createElement('div');
    tile.className = 'tile';
    const nm = document.createElement('div');
    nm.className = 'nm';
    const suf = document.createElement('div');
    suf.className = 'suffix';
    tile.appendChild(nm); tile.appendChild(suf);
    grid.appendChild(tile);
    tiles.push({ el: tile, nm, suf });
  }
  stageEl.appendChild(grid);

  const CYCLE_INTERVAL_MS = 60;
  const CYCLE_DURATION_MS = 3000;
  const STAGGER_MS = 100;

  const intervals = [];
  tiles.forEach((t, i) => {
    const iv = setInterval(() => {
      const sample = pool[Math.floor(Math.random() * pool.length)];
      t.nm.textContent = sample.displayName;
      t.suf.textContent = sample.displaySuffix ? `(${sample.displaySuffix})` : '';
    }, CYCLE_INTERVAL_MS);
    intervals.push(iv);
  });

  const stopTicks = startTickSequence(CYCLE_DURATION_MS, 40, 180);

  return new Promise(resolve => {
    tiles.forEach((t, i) => {
      setTimeout(() => {
        clearInterval(intervals[i]);
        const w = winners[i];
        t.nm.textContent = w.displayName;
        t.suf.textContent = w.displaySuffix ? `(${w.displaySuffix})` : '';
        t.el.classList.add('landed');
        playTick(0.7 + i * 0.05);
        if (i === tiles.length - 1) {
          stopTicks();
          playWinChime();
          setTimeout(resolve, 250);
        }
      }, CYCLE_DURATION_MS + i * STAGGER_MS);
    });
  });
}
