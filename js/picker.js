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
  stageEl.className = 'slot-stage';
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
      setTimeout(resolve, 4100);
    });
  });
}

export function renderFlashGrid(stageEl, pool, winners) {
  const n = winners.length;
  const { cols, rows } = gridShapeForBatchSize(n);
  stageEl.innerHTML = '';
  stageEl.className = '';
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

  return new Promise(resolve => {
    tiles.forEach((t, i) => {
      setTimeout(() => {
        clearInterval(intervals[i]);
        const w = winners[i];
        t.nm.textContent = w.displayName;
        t.suf.textContent = w.displaySuffix ? `(${w.displaySuffix})` : '';
        t.el.classList.add('landed');
        if (i === tiles.length - 1) {
          setTimeout(resolve, 200);
        }
      }, CYCLE_DURATION_MS + i * STAGGER_MS);
    });
  });
}
