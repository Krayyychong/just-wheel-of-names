export function gridShapeForBatchSize(n) {
  if (n <= 5) return { cols: n, rows: 1 };
  const cols = 5;
  const rows = Math.ceil(n / cols);
  return { cols, rows };
}
