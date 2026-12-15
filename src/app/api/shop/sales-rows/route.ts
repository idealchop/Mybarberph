import { getCaller, json, unauthorized } from "@/lib/server/auth";
import { ensureLiveRev, manilaDayStart, SALES_GONE_CAP, shopRef } from "@/lib/server/shops";
import type { ChairRequest } from "@/lib/booking-types";
import { cappedGet } from "@/lib/server/capped-read";
import { salesDay } from "@/lib/sales-day";
import { inSalesWindow, nextSalesCursor, type SalesWindow } from "@/lib/sales-window";

export const dynamic = "force-dynamic";

const keep = ["id", "ref", "status", "channel", "createdAt", "updatedAt", "startedAt", "completedAt", "price", "paid", "payMethod", "payWhere", "tip", "serviceName", "serviceId", "seatLabel", "chairLabel", "locationId", "barberId", "barberName", "customerLabel", "contact", "rating", "feedback", "feedbackAt", "home", "homeFee", "homeStatus", "scheduledAt", "splitPct"] as const;

type Gone = { id: string; at: number };

function goneOf(raw: unknown): Gone[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((g): g is Gone => !!g && typeof g.id === "string" && typeof g.at === "number" && g.at > 0);
}

/** Owner: visits from the last N Manila days (default 28), or one Manila day (?day=), trimmed to what Sales needs. */
export async function GET(req: Request) {
  const me = await getCaller(req);
  if (!me) return unauthorized();
  const started = Date.now();
  const sp = new URL(req.url).searchParams;
  // v1.0.51: ?day=YYYY-MM-DD reads just that Manila day (Queue on a past day) instead of every day since.
  const day = salesDay(sp.get("day"));
  const days = day ? 1 : Math.min(3650, Math.max(1, Number(sp.get("days")) || 28));
  const from = day ? day.from : manilaDayStart() - (days - 1) * 86_400_000;
  const end = day ? day.end : null;
  const createdFrom = day ? from : from - 86_400_000;
  const window: SalesWindow = { from, end, createdFrom };
  const shop = (await shopRef(me.uid).get()).data() as { queueRev?: number; salesGone?: unknown } | undefined;
  const rev = await ensureLiveRev(me.uid, shop?.queueRev);
  const sinceRev = Number(sp.get("rev"));
  const since = Number(sp.get("since"));
  const tail = !day && sp.get("tail") === "1" && days > 2;
  // Same generation as the live queue: a quiet Home stops re-reading visits.
  if (rev > 0 && sinceRev === rev) return json({ unchanged: true, rev, from, rows: [], truncated: false });
  const full = sp.get("full") === "1";
  const col = shopRef(me.uid).collection("bookings");
  // Scale the cap with the window (v1.0.24): a busy multi-branch shop does 300–700 visits a day, so a flat 12k
  // silently dropped weeks older than ~40 days from the profit grid.
  const cap = Math.min(150_000, Math.max(12_000, days * 1_000));
  const project = (d: { id: string; data: () => unknown }) => {
    const b = d.data() as ChairRequest & Record<string, unknown>;
    const row = (full ? b : Object.fromEntries(keep.filter((k) => b[k] !== undefined).map((k) => [k, b[k]]))) as ChairRequest;
    row.id = b.id || d.id;
    return row;
  };
  const gone = goneOf(shop?.salesGone);
  // The capped list may have dropped a same-millisecond delete at the oldest stamp. Read the window once then.
  const floor = gone.length >= SALES_GONE_CAP ? Math.min(...gone.map((g) => g.at)) : 0;
  const deltaOk = since > 0 && !(floor > 0 && since <= floor);
  if (deltaOk) {
    const ordered = col.where("updatedAt", ">=", since).orderBy("updatedAt", "desc");
    const snap = await cappedGet(full ? ordered : ordered.select(...keep), cap, `sales-rows(updatedAt,${days}d)`);
    if (!snap.truncated) {
      const removed: string[] = [];
      const rows: ChairRequest[] = [];
      const seen = new Set<string>();
      for (const d of snap.docs) {
        const row = project(d);
        seen.add(row.id);
        if (inSalesWindow(row, window)) rows.push(row);
        else removed.push(row.id);
      }
      for (const g of gone) {
        if (g.at < since || seen.has(g.id)) continue;
        removed.push(g.id);
      }
      // Cursor stays on the newest visit actually read. A same-millisecond write is included next time (`>=`),
      // and a delete newer than that is still listed until a later visit moves the cursor past it.
      const cursor = nextSalesCursor(since, snap.docs.map((d) => d.data() as ChairRequest));
      return json({ from, createdFrom, end, rows, removed, rev, cursor, changed: true, truncated: false });
    }
  }
  // A saved window only re-reads the last two Manila days when an older client still asks for it.
  const readFrom = tail ? manilaDayStart() - 86_400_000 : from;
  // Finished cuts by completion day, plus anything opened in the window (so a cut booked earlier still counts on the day it finished).
  const read = (field: "completedAt" | "createdAt", start: number) => {
    const ge = col.where(field, ">=", start);
    // Same single-field index as before: a range on one field, ordered by it.
    const q = end != null ? ge.where(field, "<", end) : ge;
    // Newest first: the cap drops the OLDEST rows, never today's (ascending order used to cut off recent cuts).
    const ordered = q.orderBy(field, "desc");
    return cappedGet(full ? ordered : ordered.select(...keep), cap, `sales-rows(${field},${days}d)`);
  };
  // One day: finished that day (Completed) or opened that day (Current), exactly what queue-day.ts counts.
  const [doneSnap, openSnap] = await Promise.all([read("completedAt", readFrom), read("createdAt", day ? readFrom : readFrom - 86_400_000)]);
  const byId = new Map<string, ChairRequest>();
  for (const d of [...doneSnap.docs, ...openSnap.docs]) byId.set(d.id, project(d));
  const rows = [...byId.values()];
  const cursor = rows.length ? nextSalesCursor(0, rows) : started;
  // truncated: the cap was hit (logged as [cap-hit]); the oldest days of the window may undercount. Never silent.
  return json({ from: readFrom, createdFrom: day ? readFrom : readFrom - 86_400_000, end, rows, truncated: doneSnap.truncated || openSnap.truncated, rev, cursor, tail });
}
