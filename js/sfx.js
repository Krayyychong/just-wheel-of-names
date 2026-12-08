let ctx = null;
let enabled = true;

function getCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export function setSfxEnabled(on) { enabled = on; }
export function isSfxEnabled() { return enabled; }

function envelope(gainNode, t0, attack, hold, release, peak = 0.25) {
  const g = gainNode.gain;
  g.cancelScheduledValues(t0);
  g.setValueAtTime(0, t0);
  g.linearRampToValueAtTime(peak, t0 + attack);
  g.linearRampToValueAtTime(peak, t0 + attack + hold);
  g.exponentialRampToValueAtTime(0.0001, t0 + attack + hold + release);
}

export function playTick(pitchMul = 1) {
  if (!enabled) return;
  const ac = getCtx();
  if (!ac) return;
  const t = ac.currentTime;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'square';
  osc.frequency.setValueAtTime(900 * pitchMul, t);
  osc.frequency.exponentialRampToValueAtTime(600 * pitchMul, t + 0.03);
  osc.connect(gain).connect(ac.destination);
  envelope(gain, t, 0.002, 0.005, 0.03, 0.08);
  osc.start(t);
  osc.stop(t + 0.05);
}

export function playWinChime() {
  if (!enabled) return;
  const ac = getCtx();
  if (!ac) return;
  const t = ac.currentTime;
  // Two-note ding (C5 then E5)
  [
    { freq: 523.25, start: 0,     dur: 0.45 },
    { freq: 659.25, start: 0.08,  dur: 0.5 },
    { freq: 783.99, start: 0.16,  dur: 0.55 },
  ].forEach(({ freq, start, dur }) => {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t + start);
    osc.connect(gain).connect(ac.destination);
    envelope(gain, t + start, 0.01, 0.08, dur - 0.09, 0.18);
    osc.start(t + start);
    osc.stop(t + start + dur);
  });
}

function playNoiseBurst(duration = 0.5, peak = 0.25, hp = 300) {
  const ac = getCtx();
  if (!ac) return;
  const t = ac.currentTime;
  const bufferSize = Math.floor(ac.sampleRate * duration);
  const buffer = ac.createBuffer(1, bufferSize, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1);
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = hp;
  const gain = ac.createGain();
  src.connect(filter).connect(gain).connect(ac.destination);
  envelope(gain, t, 0.005, 0.02, duration - 0.025, peak);
  src.start(t);
  src.stop(t + duration);
}

export function playPopper() {
  if (!enabled) return;
  const ac = getCtx();
  if (!ac) return;
  // Short noise burst = "pop"
  playNoiseBurst(0.2, 0.3, 500);
  // Rising sparkle chord
  const t = ac.currentTime;
  [660, 880, 1320].forEach((freq, i) => {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t + i * 0.05);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.5, t + i * 0.05 + 0.4);
    osc.connect(gain).connect(ac.destination);
    envelope(gain, t + i * 0.05, 0.02, 0.1, 0.5, 0.1);
    osc.start(t + i * 0.05);
    osc.stop(t + i * 0.05 + 0.6);
  });
}

export function startTickSequence(totalMs, startIntervalMs = 30, endIntervalMs = 280) {
  if (!enabled) return () => {};
  let cancelled = false;
  const start = performance.now();
  const schedule = () => {
    if (cancelled) return;
    const elapsed = performance.now() - start;
    const progress = Math.min(1, elapsed / totalMs);
    const eased = 1 - Math.pow(1 - progress, 3);
    const interval = startIntervalMs + (endIntervalMs - startIntervalMs) * eased;
    playTick(1 + (1 - progress) * 0.4);
    if (progress < 1) setTimeout(schedule, interval);
  };
  schedule();
  return () => { cancelled = true; };
}
