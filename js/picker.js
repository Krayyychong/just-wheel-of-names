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
