const DAY = 86_400_000;

/** Start of today in Manila (UTC+8, no DST). Same instant as the sales-rows window. */
export function manilaDayStartMs(now = Date.now()) {
  const ymd = new Date(now + 8 * 3600_000).toISOString().slice(0, 10);
  return Date.parse(`${ymd}T00:00:00+08:00`);
}

export type SalesWindow = { from: number; end: number | null; createdFrom: number };

/** The visits a sales window keeps: finished on/after `from` (before `end`), or opened on/after `createdFrom`. */
export function salesWindow(days: number, day?: { from: number; end: number } | null, now = Date.now()): SalesWindow {
  if (day) return { from: day.from, end: day.end, createdFrom: day.from };
  const from = manilaDayStartMs(now) - (Math.max(1, days) - 1) * DAY;
  return { from, end: null, createdFrom: from - DAY };
}

export function inSalesWindow(r: { completedAt?: number; createdAt?: number }, w: SalesWindow) {
  const inside = (t: number | undefined, start: number) => typeof t === "number" && t >= start && (w.end == null || t < w.end);
  return inside(r.completedAt, w.from) || inside(r.createdAt, w.createdFrom);
}

const stamp = (r: { updatedAt?: number; completedAt?: number; createdAt?: number }) => r.updatedAt || r.completedAt || r.createdAt || 0;

/**
 * Fold visits changed since the last read into the saved window.
 * `removed` drops deletes. A changed visit that has left the window is dropped too.
 * Same-millisecond rows are replaced by id, never skipped.
 */
export function mergeSalesChanges<T extends { id: string; completedAt?: number; createdAt?: number }>(
  saved: T[],
  changed: T[],
  removed: string[],
  w: SalesWindow,
): T[] {
  const gone = new Set(removed);
  const byId = new Map<string, T>();
  for (const r of saved) {
    if (!r?.id || gone.has(r.id) || !inSalesWindow(r, w)) continue;
    byId.set(r.id, r);
  }
  for (const r of changed) {
    if (!r?.id || gone.has(r.id)) continue;
    if (inSalesWindow(r, w)) byId.set(r.id, r);
    else byId.delete(r.id);
  }
  return [...byId.values()];
}

/** Inclusive cursor: the next read asks for updatedAt >= this, so a tie on this millisecond is read again. */
export function nextSalesCursor(since: number, rows: { updatedAt?: number; completedAt?: number; createdAt?: number }[], goneAt: number[] = [], now = Date.now()) {
  const top = Math.max(since || 0, ...rows.map(stamp), ...goneAt, 0);
  return top > 0 ? top : now;
}
