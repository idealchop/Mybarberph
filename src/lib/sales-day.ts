/** v1.0.51: a valid YYYY-MM-DD as its Manila day window [from, end) in ms, else null (sales-rows ?day=). */
export function salesDay(raw: string | null): { from: number; end: number } | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const from = Date.parse(`${raw}T00:00:00+08:00`);
  return Number.isFinite(from) ? { from, end: from + 86_400_000 } : null;
}
