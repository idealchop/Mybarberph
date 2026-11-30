"use client";
import { useEffect, useState } from "react";
import type { ChairRequest } from "@/lib/chair-bookings";
import { api } from "@/lib/cloud";
import { useSession } from "@/lib/session";
import { cached, cachedAt, fetchShared, invalidate, swrReady } from "@/lib/swr";
import { noteEarliest } from "@/lib/sales-report";

/** Saved rows plus the queue revision they were read at (v1.0.51), so a relaunch can ask "changed since rev?". */
export type SalesSnap = { rows: ChairRequest[]; rev: number };

/** Windows longer than this never retry on their own after a failure: every attempt reads the whole window (v1.0.51). */
export const BIG_WINDOW_DAYS = 10;
/** After a big window fails (e.g. the 15 s timeout), the 30 s poll waits this long before asking again. */
export const BIG_WINDOW_COOLDOWN_MS = 120_000;
/** A saved revision is sent only while the saved copy is younger than this (same rule as the live snapshot). */
export const SALES_REV_MAX_AGE_MS = 6 * 3600_000;

/** Cache key. A single past day (Queue) has its own key and server window (v1.0.51). */
export function salesKey(days: number, full: boolean, day?: string) {
  return day ? `sales:day:${day}:${full ? 1 : 0}` : `sales:${days}:${full ? 1 : 0}`;
}
export function salesUrl(days: number, full: boolean, day: string | undefined, rev: number) {
  const q = new URLSearchParams(day ? { day } : { days: String(days) });
  if (full) q.set("full", "1");
  if (rev > 0) q.set("rev", String(rev));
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
/** Revision to send: the saved copy's, while it is recent; else 0 (read in full). */
export function revToSend(snap: SalesSnap | undefined, savedAt: number | null, now = Date.now()) {
  if (!snap || !Array.isArray(snap.rows) || !(snap.rev > 0) || !savedAt) return 0;
  return now - savedAt >= 0 && now - savedAt < SALES_REV_MAX_AGE_MS ? snap.rev : 0;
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
      const d = (await api(salesUrl(days, full, day, rev))) as { rows?: ChairRequest[]; unchanged?: boolean; rev?: number };
      const nextRev = typeof d.rev === "number" && d.rev > 0 ? d.rev : 0;
      if (d.unchanged && have?.rows) return { rows: have.rows, rev: nextRev || have.rev };
      if (d.unchanged) {
        // Nothing saved to keep (cleared meanwhile): read in full once.
        const f = (await api(salesUrl(days, full, day, 0))) as { rows?: ChairRequest[]; rev?: number };
        return { rows: f.rows ?? [], rev: typeof f.rev === "number" && f.rev > 0 ? f.rev : 0 };
      }
      return { rows: d.rows ?? [], rev: nextRev };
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
  if (!enabled) return null;
  if (state?.key === key) return state.rows;
  // A new key with nothing saved yet keeps the last rows until its own load lands (same as before v1.0.51).
  return cached<SalesSnap>(key)?.rows ?? state?.rows ?? null;
}
