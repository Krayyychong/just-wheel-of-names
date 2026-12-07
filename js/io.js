export function serializeState(state) {
  return JSON.stringify(state, null, 2);
}

export function parseImport(text) {
  let parsed;
  try { parsed = JSON.parse(text); }
  catch { return { ok: false, error: 'Invalid JSON file.' }; }
  if (parsed?.version !== 2) {
    return { ok: false, error: `Unsupported version: ${parsed?.version} (expected 2)` };
  }
  const required = ['entries', 'contestants', 'prizes', 'currentPrizeIndex', 'currentBatchIndex'];
  for (const k of required) {
    if (!(k in parsed)) return { ok: false, error: `Missing field: ${k}` };
  }
  return { ok: true, state: parsed };
}

export function downloadStateAsFile(state, filename) {
  const blob = new Blob([serializeState(state)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function pickFile(accept = 'application/json,.json') {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => {
      const file = input.files?.[0];
      resolve(file || null);
    };
    input.click();
  });
}

export function readFileAsText(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => resolve(null);
    reader.readAsText(file);
  });
}

export function readFileAsArrayBuffer(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => resolve(null);
    reader.readAsArrayBuffer(file);
  });
}
