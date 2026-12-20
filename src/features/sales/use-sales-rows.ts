"use client";
import { useEffect, useState } from "react";
import type { ChairRequest } from "@/lib/chair-bookings";
import { api } from "@/lib/cloud";
import { useSession } from "@/lib/session";
import { cached, cachedAt, fetchShared, invalidate, swrReady } from "@/lib/swr";
import { noteEarliest } from "@/lib/sales-report";
import { mergeSalesChanges, type SalesWindow } from "@/lib/sales-window";

/** Saved rows, the queue revision they were read at, and the updatedAt cursor of that read (v1.0.56). */
export type SalesSnap = { rows: ChairRequest[]; rev: number; cursor?: number };

/** Windows longer than this never retry on their own after a failure: every attempt reads the whole window (v1.0.51). */
export const BIG_WINDOW_DAYS = 10;
/** After a big window fails (e.g. the 15 s timeout), the 30 s poll waits this long before asking again. */
export const BIG_WINDOW_COOLDOWN_MS = 120_000;
/** A saved revision is sent for as long as the copy is kept, so a quiet shop does not re-read old days. */
export const SALES_REV_MAX_AGE_MS = 6 * 3600_000;
/** When a saved window is refreshed, only this many recent Manila days are re-read. Older days stay on the phone. */
export const RECENT_REFRESH_DAYS = 2;

export function manilaStart(now = Date.now()) {
  const ymd = new Date(now + 8 * 3600_000).toISOString().slice(0, 10);
  return Date.parse(`${ymd}T00:00:00+08:00`);
}

/** Revision to send: the saved copy's, whenever it has one. 0 reads the window in full. */
export function revToSend(snap: SalesSnap | undefined, savedAt: number | null, _now = Date.now()) {
  if (!snap || !Array.isArray(snap.rows) || !(snap.rev > 0) || !savedAt) return 0;
  return snap.rev;
}

const rowAt = (r: { completedAt?: number; createdAt?: number }) => r.completedAt || r.createdAt || 0;

/**
 * Keep saved days older than `recentFrom`. Replace that recent slice with `fresh`.
 * Drop saved rows that have fallen outside the original window (`windowFrom`).
 */
export function mergeSalesWindow<T extends { id: string; completedAt?: number; createdAt?: number }>(saved: T[], fresh: T[], recentFrom: number, windowFrom: number): T[] {
  const freshIds = new Set(fresh.map((r) => r.id));
  const kept = saved.filter((r) => {
    if (freshIds.has(r.id)) return false;
    const at = rowAt(r);
    if (at >= recentFrom) return false;
    return at >= windowFrom;
  });
  return [...fresh, ...kept];
}

/** Cache key. A single past day (Queue) has its own key and server window (v1.0.51). */
export function salesKey(days: number, full: boolean, day?: string) {
  return day ? `sales:day:${day}:${full ? 1 : 0}` : `sales:${days}:${full ? 1 : 0}`;
}

/**
 * Saved windows Home may paint from while the 8-day read is in flight (v1.0.57).
 * 2 = Home/Queue before v1.0.56. 3 = Sales "today". Longer windows are other Sales ranges.
 * Reading these copies does not poll them.
 */
export const HOME_SAVED_FALLBACK_DAYS = [8, 2, 3, 10, 28, 40] as const;

/** Last saved rows for one window, or null. Does not fetch. */
export function savedSalesRows(days: number, full = false, day?: string): ChairRequest[] | null {
  const rows = cached<SalesSnap>(salesKey(days, full, day))?.rows;
  return Array.isArray(rows) ? rows : null;
}

/** Best saved copy Home can show before the 8-day window is ready. */
export function savedHomeSalesRows(): ChairRequest[] | null {
  for (const days of HOME_SAVED_FALLBACK_DAYS) {
    const rows = savedSalesRows(days);
    if (rows) return rows;
  }
  return savedSalesRows(28, true) ?? savedSalesRows(3, true);
}

/** Saved Home rows, re-read after IndexedDB copies load. Never starts a sales poll. */
export function useSavedHomeSalesRows() {
  const [rows, setRows] = useState<ChairRequest[] | null>(() => savedHomeSalesRows());
  useEffect(() => {
    let live = true;
    const read = () => { if (live) setRows(savedHomeSalesRows()); };
    read();
    void swrReady().then(read);
    return () => { live = false; };
  }, []);
  return rows;
}
export function salesUrl(days: number, full: boolean, day: string | undefined, rev: number, tail = false, since = 0) {
  const q = new URLSearchParams(day ? { day } : { days: String(days) });
  if (full) q.set("full", "1");
  if (rev > 0) q.set("rev", String(rev));
  // A cursor replaces the two-day tail: the server returns visits changed since that millisecond.
  if (since > 0) q.set("since", String(since));
  else if (tail) q.set("tail", "1");
  return `/api/shop/sales-rows?${q}`;
}
/** Auto-retry after a failed load: only small windows (a big one would re-read thousands of visits each time). */
export function shouldRetry(days: number, tries: number) {
  return days <= BIG_WINDOW_DAYS && tries < 3;
}
/** May the 30 s poll ask now? A big window that just failed waits out the cool-down. */
export function pollAllowed(days: number, lastFailAt: number, now = Date.now()) {
  return days <= BIG_WINDOW_DAYS || !lastFailAt || now - lastFailAt >= BIG_WINDOW_COOLDOWN_MS;
}

let legacyDropped = false;

/**
 * Visits for Sales, Home and Queue (shared across screens, refreshes every 30s while visible).
 * `days`: last N Manila days. `day` (YYYY-MM-DD): just that Manila day (Queue on a past day).
 */
export function useSalesRows(days = 28, full = false, enabled = true, day?: string) {
  const { user } = useSession();
  const key = salesKey(days, full, day);
  const span = day ? 1 : days;
  const [state, setState] = useState<{ key: string; rows: ChairRequest[] } | null>(() => {
    const c = cached<SalesSnap>(key);
    if (c?.rows) { noteEarliest(c.rows); return { key, rows: c.rows }; }
    return null;
  });
  useEffect(() => {
    if (!user || !enabled) return;
    let live = true, tries = 0, failedAt = 0;
    const show = (rows: ChairRequest[]) => { noteEarliest(rows); if (live) setState({ key, rows }); };
    const get = (maxAge = 0) => fetchShared<SalesSnap>(key, async () => {
      const have = cached<SalesSnap>(key);
      const rev = revToSend(have, cachedAt(key));
      // Only a cursor this app saved is trusted. An older copy (no cursor) reads its window once, then follows changes.
      const since = have?.cursor && have.cursor > 0 ? have.cursor : 0;
      const tail = !since && Boolean(have?.rows?.length) && !day && days > RECENT_REFRESH_DAYS;
      const d = (await api(salesUrl(days, full, day, rev, tail, since))) as {
        rows?: ChairRequest[]; unchanged?: boolean; rev?: number; tail?: boolean; from?: number;
        createdFrom?: number; end?: number | null; removed?: string[]; cursor?: number; changed?: boolean;
      };
      const nextRev = typeof d.rev === "number" && d.rev > 0 ? d.rev : 0;
      const nextCursor = typeof d.cursor === "number" && d.cursor > 0 ? d.cursor : have?.cursor || 0;
      if (d.unchanged && have?.rows) return { rows: have.rows, rev: nextRev || have.rev, cursor: have.cursor || 0 };
      if (d.unchanged) {
        const f = (await api(salesUrl(days, full, day, 0))) as { rows?: ChairRequest[]; rev?: number; cursor?: number };
        return { rows: f.rows ?? [], rev: typeof f.rev === "number" && f.rev > 0 ? f.rev : 0, cursor: typeof f.cursor === "number" ? f.cursor : 0 };
      }
      if (d.changed && have?.rows) {
        const w: SalesWindow = {
          from: typeof d.from === "number" ? d.from : manilaStart() - (days - 1) * 86_400_000,
          end: typeof d.end === "number" ? d.end : null,
          createdFrom: typeof d.createdFrom === "number" ? d.createdFrom : (day ? (typeof d.from === "number" ? d.from : manilaStart()) : manilaStart() - days * 86_400_000),
        };
        return { rows: mergeSalesChanges(have.rows, d.rows ?? [], d.removed ?? [], w), rev: nextRev || have.rev, cursor: nextCursor || have.cursor || 0 };
      }
      if (d.tail && have?.rows) {
        const recentFrom = typeof d.from === "number" ? d.from : manilaStart() - (RECENT_REFRESH_DAYS - 1) * 86_400_000;
        const windowFrom = manilaStart() - (days - 1) * 86_400_000;
        return { rows: mergeSalesWindow(have.rows, d.rows ?? [], recentFrom, windowFrom), rev: nextRev || have.rev, cursor: nextCursor };
      }
      return { rows: d.rows ?? [], rev: nextRev, cursor: nextCursor };
    }, maxAge)
      .then((s) => { failedAt = 0; show(s.rows); })
      .catch(() => {
        failedAt = Date.now();
        // v1.0.51: big windows don't retry by themselves (a timed-out read is still paid for on the server).
        if (live && shouldRetry(span, tries++)) window.setTimeout(() => get(), 1200);
      });
    let t = 0;
    void swrReady().then(() => {
      if (!live) return;
      if (!legacyDropped) { legacyDropped = true; invalidate("sales-rows:"); } // pre-v1.0.51 copies (rows without rev)
      const c = cached<SalesSnap>(key);
      if (c?.rows) show(c.rows);
      void get(10_000);
      t = window.setInterval(() => { if (document.visibilityState === "visible" && pollAllowed(span, failedAt)) void get(); }, 30_000);
    });
    return () => { live = false; window.clearInterval(t); };
  }, [user, key, days, full, enabled, day, span]);
  useEffect(() => {
    const onDrop = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (!id) return;
      setState((s) => (s && s.key === key ? { key, rows: s.rows.filter((r) => r.id !== id) } : s));
    };
    window.addEventListener("barbers-drop-sale", onDrop);
    return () => window.removeEventListener("barbers-drop-sale", onDrop);
  }, [key]);
  if (!enabled) return null;
  if (state?.key === key) return state.rows;
  // A new key with nothing saved yet keeps the last rows until its own load lands (same as before v1.0.51).
  return cached<SalesSnap>(key)?.rows ?? state?.rows ?? null;
}
