import { getCaller, json, unauthorized } from "@/lib/server/auth";
import { ensureLiveRev, manilaDayStart, shopRef } from "@/lib/server/shops";
import type { ChairRequest } from "@/lib/booking-types";
import { cappedGet } from "@/lib/server/capped-read";
import { salesDay } from "@/lib/sales-day";

export const dynamic = "force-dynamic";

/** Owner: visits from the last N Manila days (default 28), or one Manila day (?day=), trimmed to what Sales needs. */
export async function GET(req: Request) {
  const me = await getCaller(req);
  if (!me) return unauthorized();
  const sp = new URL(req.url).searchParams;
  // v1.0.51: ?day=YYYY-MM-DD reads just that Manila day (Queue on a past day) instead of every day since.
  const day = salesDay(sp.get("day"));
  const days = day ? 1 : Math.min(3650, Math.max(1, Number(sp.get("days")) || 28));
  const from = day ? day.from : manilaDayStart() - (days - 1) * 86_400_000;
  const end = day ? day.end : null;
  const shop = (await shopRef(me.uid).get()).data() as { queueRev?: number } | undefined;
  const rev = await ensureLiveRev(me.uid, shop?.queueRev);
  const since = Number(new URL(req.url).searchParams.get("rev"));
  const tail = !day && sp.get("tail") === "1" && days > 2;
  // Same generation as the live queue: a quiet Home stops re-reading visits.
  if (rev > 0 && since === rev) return json({ unchanged: true, rev, from, rows: [], truncated: false });
  // A saved window only re-reads the last two Manila days. Older days stay on the phone.
  const readFrom = tail ? manilaDayStart() - 86_400_000 : from;
  const keep = ["id", "ref", "status", "channel", "createdAt", "updatedAt", "startedAt", "completedAt", "price", "paid", "payMethod", "payWhere", "tip", "serviceName", "serviceId", "seatLabel", "chairLabel", "locationId", "barberId", "barberName", "customerLabel", "contact", "rating", "feedback", "feedbackAt", "home", "homeFee", "homeStatus", "scheduledAt", "splitPct"] as const;
  const full = new URL(req.url).searchParams.get("full") === "1";
  const col = shopRef(me.uid).collection("bookings");
  // Scale the cap with the window (v1.0.24): a busy multi-branch shop does 300–700 visits a day, so a flat 12k
  // silently dropped weeks older than ~40 days from the profit grid.
  const cap = Math.min(150_000, Math.max(12_000, days * 1_000));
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
  for (const d of [...doneSnap.docs, ...openSnap.docs]) {
    const b = d.data() as ChairRequest & Record<string, unknown>;
    byId.set(d.id, (full ? b : Object.fromEntries(keep.filter((k) => b[k] !== undefined).map((k) => [k, b[k]]))) as ChairRequest);
  }
  // truncated: the cap was hit (logged as [cap-hit]); the oldest days of the window may undercount. Never silent.
  return json({ from: readFrom, rows: [...byId.values()], truncated: doneSnap.truncated || openSnap.truncated, rev, tail });
}
