import { claimAdjust } from "@/lib/claim-adjust";
import { adjustDocId, adjustKey, adjustmentApplies, editClaimedDay, withDayDeltas, type ClaimAdjustment } from "@/lib/claim-adjusts";
import "server-only";
import { isOwnerCut } from "@/lib/owner-cut";
import { claimOwnerShare, ownerShareOf, sharePct, visitPct } from "@/lib/income-split";
import type { ChairRequest } from "@/lib/booking-types";
import { loadState, shopRef } from "./shops";
import { cutBarberId, cutBarberName } from "@/lib/cut-count";
import { CLAIM_RULE, claimIndex, isClaimable } from "@/lib/claim-rule";
import { buildRemitSnap, forgetVisit, forgetVisits, mergeRemitSnap, POOL_CHECK_MS, readRemitSnap, remitStamp, touchPoolCheck, writeRemitSnap, type SnapClaim, type SnapVisit } from "./remit-snap";

type Chair = { id: string; label: string; barberId?: string; barberName?: string; locationId?: string; sharePct?: number | null; shareSet?: boolean };
export interface RemitClaim { id: string; barberId: string; barberName: string; locationId: string; amount: number; bookingIds: string[]; from: number; to: number; claimedAt: number; claimedBy: string;
  /** Owner/shop share claimed (amount minus the barber's split; None = all). Older claims lack it and are computed on read. */ ownerShare?: number; sharePct?: number | null;
  /** Adjusted claim (v1.0.34): owner entered the actual amount received. expected = owner share due, difference = received − expected. */ expected?: number; received?: number; adjusted?: boolean; difference?: number;
  /** 2 = lists GCash visits too (v1.0.25). Older claims listed cash only (lib/claim-rule.ts). */ rule?: number;
  /** v1.0.41: amount added per Manila day on top of the records (edited claimed days); received = expected + Σ. */ dayDeltas?: Record<string, number> }
export interface Unclaimed { barberId: string; barberName: string; locationId: string; amount: number; ownerShare: number; count: number; oldest: number }

const HOME = "home";
const keyOf = (r: ChairRequest, chairs: Chair[]) => {
  const bl = r.locationId || HOME;
  return { id: cutBarberId(r, chairs), name: cutBarberName(r, chairs), loc: bl };
};
/** The barber's split % for a barber id at a location (chair id or barber id). */
const pctOf = (chairs: Chair[], id: string, loc: string) => {
  const c = chairs.find((x) => (x.barberId === id || x.id === id) && (x.locationId || HOME) === loc) ?? chairs.find((x) => x.barberId === id || x.id === id);
  return c ? sharePct(c) : null;
};
/** Claimable = done, paid, with a price; cash AND GCash (v1.0.25, lib/claim-rule.ts). */
const isCash = (r: ChairRequest) => isClaimable(r);

// Per-instance cache: Home, Sales and History all ask for the same summary; a claim or edit clears it.
// 15s matches the client's pending-edit hold (use-remit.ts). The snap below is what skips the history scan.
const cache = new Map<string, { at: number; data: Promise<RemitLoaded> }>();
function load(shopId: string) {
  const hit = cache.get(shopId);
  if (hit && Date.now() - hit.at < 15_000) return hit.data;
  const data = loadFast(shopId).then((r) => r.loaded);
  cache.set(shopId, { at: Date.now(), data });
  data.catch(() => cache.delete(shopId));
  return data;
}

const REMIT_FIELDS = ["id", "status", "paid", "payMethod", "price", "barberId", "barberName", "seatLabel", "chairLabel", "locationId", "completedAt", "updatedAt", "createdAt", "splitPct"] as const;

type RemitLoaded = {
  chairs: Chair[];
  claims: RemitClaim[];
  open: ChairRequest[];
  claimed: Set<string>;
  covered: Map<string, string[]>;
  adjusts: ClaimAdjustment[];
  done: ChairRequest[];
};

function asVisit(d: { id: string; data: () => unknown }): ChairRequest {
  const raw = d.data() as ChairRequest;
  return { ...raw, id: raw?.id || d.id };
}

/** Same totals as a full history scan: listed ids plus legacy GCash days, then whatever is still open. */
function settle(done: ChairRequest[], claims: RemitClaim[], chairs: Chair[], adjusts: ClaimAdjustment[]): RemitLoaded {
  const covers = claimIndex(claims, chairs);
  const claimed = new Set(claims.flatMap((c) => c.bookingIds));
  const covered = new Map<string, string[]>();
  for (const r of done) { if (!isCash(r) || claimed.has(r.id)) continue; const c = covers(r); if (c) { claimed.add(r.id); covered.set(c.id, [...(covered.get(c.id) ?? []), r.id]); } }
  const open = done.filter((r) => isCash(r) && !claimed.has(r.id) && !isOwnerCut(r));
  return { chairs, claims, open, claimed, covered, adjusts, done };
}

/** One full read of every finished visit and every claim. Used to build the snap, and when a money action has no usable snap. */
async function loadFresh(shopId: string): Promise<RemitLoaded> {
  const [claimsSnap, doneSnap, state, adjustSnap] = await Promise.all([
    // Every claim (v1.0.24): with a 500 cap, older claims fell off and their visits looked unclaimed again.
    shopRef(shopId).collection("remitClaims").orderBy("claimedAt", "desc").get(),
    // No cap (v1.0.24): an unordered 8,000 cap dropped arbitrary visits from To Claim. This full read runs when the
    // snap is missing or when the owner saves/claims, not on the 30s poll.
    shopRef(shopId).collection("bookings").where("status", "==", "done").select(...REMIT_FIELDS).get(),
    loadState(shopId, ["barbers.shop-chairs"]),
    shopRef(shopId).collection("claimAdjusts").get(),
  ]);
  const adjusts = adjustSnap.docs.map((d) => d.data() as ClaimAdjustment);
  const chairs = JSON.parse(state["barbers.shop-chairs"] || "[]") as Chair[];
  const claims = claimsSnap.docs.map((d) => ({ ...(d.data() as RemitClaim), id: (d.data() as RemitClaim).id || d.id }));
  const done = doneSnap.docs.map(asVisit);
  const settled = settle(done, claims, chairs, adjusts);
  await writeRemitSnap(shopId, buildRemitSnap(done, claims)).catch((e) => console.error("[remit-snap] write failed", (e as Error).message));
  return settled;
}

/** Booking ids in the saved pool whose documents are already gone. A delete does not show up in the updatedAt poll. */
async function missingBookingIds(shopId: string, ids: string[]): Promise<string[]> {
  const col = shopRef(shopId).collection("bookings");
  const missing: string[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const slice = ids.slice(i, i + 100);
    const docs = await col.firestore.getAll(...slice.map((id) => col.doc(id)));
    docs.forEach((d, n) => { if (!d.exists) missing.push(slice[n]!); });
  }
  return missing;
}

type FastLoad = { loaded: RemitLoaded; stale: boolean; scanned: boolean };

async function loadFast(shopId: string): Promise<FastLoad> {
  const stamp = await remitStamp(shopId);
  const stored = await readRemitSnap(shopId);
  if (!stored) return { loaded: await loadFresh(shopId), stale: false, scanned: true };
  const [bookSnap, claimSnap, state, adjustSnap] = await Promise.all([
    shopRef(shopId).collection("bookings").where("updatedAt", ">=", stored.cursor).select(...REMIT_FIELDS).get(),
    shopRef(shopId).collection("remitClaims").where("claimedAt", ">=", stored.claimCursor).get(),
    loadState(shopId, ["barbers.shop-chairs"]),
    shopRef(shopId).collection("claimAdjusts").get(),
  ]);
  const bookings = bookSnap.docs.map(asVisit);
  const changedClaims = claimSnap.docs.map((d) => ({ ...(d.data() as RemitClaim), id: (d.data() as RemitClaim).id || d.id }));
  const merged = mergeRemitSnap(stored, bookings as SnapVisit[], changedClaims as SnapClaim[]);
  let snap = merged.snap;
  let pruned = false;
  const due = !stamp.poolCheckedAt || Date.now() - stamp.poolCheckedAt >= POOL_CHECK_MS;
  if (due && snap.pool.length) {
    const gone = await missingBookingIds(shopId, snap.pool.map((v) => v.id));
    if (gone.length) {
      snap = forgetVisits(snap, gone).snap;
      pruned = true;
    }
  }
  const chairs = JSON.parse(state["barbers.shop-chairs"] || "[]") as Chair[];
  let adjusts = adjustSnap.docs.map((d) => d.data() as ClaimAdjustment);
  if (pruned) {
    const open = openByDay(snap.pool as ChairRequest[], chairs);
    const droppedAdjusts = adjusts.filter((a) => (open.get(adjustKey(a.barberId, a.locationId, a.day)) ?? 0) <= 0);
    if (droppedAdjusts.length) {
      const batch = shopRef(shopId).firestore.batch();
      for (const a of droppedAdjusts) batch.delete(shopRef(shopId).collection("claimAdjusts").doc(adjustDocId(a.barberId, a.locationId, a.day)));
      await batch.commit();
      const drop = new Set(droppedAdjusts.map((a) => adjustKey(a.barberId, a.locationId, a.day)));
      adjusts = adjusts.filter((a) => !drop.has(adjustKey(a.barberId, a.locationId, a.day)));
    }
  }
  let stale = false;
  if (pruned || merged.changed) {
    const wrote = await writeRemitSnap(shopId, snap, { seenGen: stamp.gen, bumpGen: pruned, ...(due ? { poolCheckedAt: Date.now() } : {}) }).catch((e) => {
      console.error("[remit-snap] write failed", (e as Error).message);
      return undefined;
    });
    // A delete landed while this read was in flight. The pool in memory can still name that visit.
    if (wrote === false) stale = true;
  } else if (due) {
    await touchPoolCheck(shopId).catch((e) => console.error("[remit-snap] check failed", (e as Error).message));
  }
  // `done` here is the open pool (listed visits are on the claims). Money edits that need those visits read them by id.
  return { loaded: settle(snap.pool as ChairRequest[], snap.claims as RemitClaim[], chairs, adjusts), stale, scanned: false };
}

/**
 * Claim, Save and edit of a claimed day. Uses the snap plus visits and claims changed since it.
 * A missing snap, or one a delete raced, falls back to the full history read.
 */
async function loadForMoney(shopId: string): Promise<RemitLoaded & { scanned: boolean }> {
  cache.delete(shopId);
  const { loaded, stale, scanned } = await loadFast(shopId);
  if (!stale) return { ...loaded, scanned };
  return { ...(await loadFresh(shopId)), scanned: true };
}

/** Point-reads of known booking ids. Not a scan of finished-visit history. */
async function bookingDocs(shopId: string, ids: string[]): Promise<ChairRequest[]> {
  const col = shopRef(shopId).collection("bookings");
  const out: ChairRequest[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const slice = ids.slice(i, i + 100);
    const docs = await col.firestore.getAll(...slice.map((id) => col.doc(id)));
    docs.forEach((d) => { if (d.exists) out.push(asVisit(d)); });
  }
  return out;
}

/** Full history read. Tests compare this with the snap path. */
export async function readRemitFull(shopId: string): Promise<RemitLoaded> {
  cache.delete(shopId);
  return loadFresh(shopId);
}

/** Snap path used by Claim, Save and a claimed-day edit, including the full-read fallback. */
export async function readRemitFast(shopId: string): Promise<RemitLoaded & { scanned: boolean }> {
  return loadForMoney(shopId);
}

/** A deleted sale leaves the claim snapshot and the claim that listed it, so To claim no longer includes it. */
export async function dropDeletedVisit(shopId: string, visit: ChairRequest) {
  cache.delete(shopId);
  if (!visit.id) return;
  const snap = await readRemitSnap(shopId);
  if (!snap) return;
  const chairs = JSON.parse((await loadState(shopId, ["barbers.shop-chairs"]))["barbers.shop-chairs"] || "[]") as Chair[];
  const k = keyOf(visit, chairs);
  const ownerShare = ownerShareOf(visit.price || 0, visitPct(visit, pctOf(chairs, k.id, k.loc)));
  const next = forgetVisit(snap, visit.id, { price: visit.price || 0, ownerShare });
  if (!next.changed) return;
  const shop = shopRef(shopId);
  for (const c of snap.claims) {
    if (!c.bookingIds?.includes(visit.id)) continue;
    const ref = shop.collection("remitClaims").doc(c.id);
    const now = next.snap.claims.find((x) => x.id === c.id);
    if (!now) await ref.delete();
    else await ref.set(now);
  }
  await writeRemitSnap(shopId, next.snap, { bumpGen: true });
}

const manilaDay = (ms: number) => new Date(ms + 8 * 3600_000).toISOString().slice(0, 10);
/** Open (unclaimed) owner share per `barber@loc|day`. */
function openByDay(open: ChairRequest[], chairs: Chair[]) {
  const m = new Map<string, number>();
  for (const r of open) {
    const k = keyOf(r, chairs);
    const key = adjustKey(k.id, k.loc, manilaDay(r.completedAt ?? r.updatedAt ?? 0));
    m.set(key, (m.get(key) ?? 0) + ownerShareOf(r.price || 0, visitPct(r, pctOf(chairs, k.id, k.loc))));
  }
  return m;
}

/**
 * v1.0.40: owner saves a barber's day To claim amount (any amount, more or less than the records; never capped).
 * `expected` is the day's open owner share now (from the server's records). received = expected removes the edit.
 */
/** Re-read this barber's open visits for the day (or all of them). A delete has no updatedAt, so the snap can still list it. */
async function confirmDay(shopId: string, open: ChairRequest[], chairs: Chair[], barberId: string, locationId: string, day?: string): Promise<ChairRequest[]> {
  const onDay = (r: ChairRequest) => !day || manilaDay(r.completedAt ?? r.updatedAt ?? 0) === day;
  const mine = open.filter((r) => { const k = keyOf(r, chairs); return k.id === barberId && k.loc === locationId && onDay(r); });
  if (!mine.length) return open;
  const live = await bookingDocs(shopId, mine.map((r) => r.id));
  const kept = live.filter((r) => {
    if (!isCash(r) || isOwnerCut(r) || !onDay(r)) return false;
    const k = keyOf(r, chairs);
    return k.id === barberId && k.loc === locationId;
  });
  const drop = new Set(mine.map((r) => r.id));
  return [...open.filter((r) => !drop.has(r.id)), ...kept];
}

export async function saveClaimAdjust(shopId: string, barberId: string, locationId: string, day: string, received: number): Promise<ClaimAdjustment | { claims: RemitClaim[] } | null> {
  const loaded = await loadForMoney(shopId);
  const open = loaded.scanned ? loaded.open : await confirmDay(shopId, loaded.open, loaded.chairs, barberId, locationId, day);
  const { chairs } = loaded;
  const expected = openByDay(open, chairs).get(adjustKey(barberId, locationId, day)) ?? 0;
  // v1.0.41: a fully claimed day is editable too: the change is kept on its claim.
  if (expected <= 0) return { claims: await editClaimed(shopId, barberId, locationId, day, received) };
  const ref = shopRef(shopId).collection("claimAdjusts").doc(adjustDocId(barberId, locationId, day));
  cache.delete(shopId);
  if (Math.abs(received - expected) < 0.5) { await ref.delete(); return null; }
  const a: ClaimAdjustment = { barberId, locationId, day, expected, received, at: Date.now() };
  await ref.set(a);
  return a;
}

/** Ids of every visit the owner already claimed (locked for barber edits). */
export async function claimedBookingIds(shopId: string): Promise<Set<string>> {
  const { claimed } = await load(shopId);
  return claimed;
}

/** Claimed owner share per claim on one barber's day, and the day an older adjusted claim's difference sits on. */
export function claimedDayShares(done: ChairRequest[], claims: RemitClaim[], covered: Map<string, string[]>, chairs: Chair[], barberId: string, locationId: string, day: string) {
  const owner = new Map<string, string>();
  for (const c of claims) { for (const id of c.bookingIds) owner.set(id, c.id); for (const id of covered.get(c.id) ?? []) owner.set(id, c.id); }
  const shares = new Map<string, number>();
  const firstDay = new Map<string, { at: number; day: string }>();
  for (const r of done) {
    const cid = owner.get(r.id); if (!cid || !isCash(r)) continue;
    const k = keyOf(r, chairs), at = r.completedAt ?? r.updatedAt ?? 0, d = manilaDay(at);
    const f = firstDay.get(cid); if (!f || at < f.at) firstDay.set(cid, { at, day: d });
    if (k.id !== barberId || k.loc !== locationId || d !== day) continue;
    shares.set(cid, (shares.get(cid) ?? 0) + ownerShareOf(r.price || 0, visitPct(r, pctOf(chairs, k.id, k.loc))));
  }
  return { shares, legacyDay: (c: RemitClaim) => firstDay.get(c.id)?.day ?? null };
}

async function editClaimed(shopId: string, barberId: string, locationId: string, day: string, received: number): Promise<RemitClaim[]> {
  const loaded = await loadForMoney(shopId);
  let done = loaded.done;
  // Listed visits are not in the snap pool. Read those ids so the day's share matches a full history scan.
  if (!loaded.scanned) {
    const ids = loaded.claims.filter((c) => c.barberId === barberId && (c.locationId || HOME) === locationId).flatMap((c) => c.bookingIds ?? []);
    const extra = await bookingDocs(shopId, [...new Set(ids)]);
    const byId = new Map(done.map((r) => [r.id, r]));
    for (const r of extra) byId.set(r.id, r);
    done = [...byId.values()];
  }
  const { chairs, claims, covered } = loaded;
  const { shares, legacyDay } = claimedDayShares(done, claims, covered, chairs, barberId, locationId, day);
  const changed = editClaimedDay(claims, shares, day, received, legacyDay);
  if (!changed.length) throw new Error("Nothing to claim for this day.");
  const col = shopRef(shopId).collection("remitClaims");
  for (const c of changed) await col.doc(c.id).set(c);
  cache.delete(shopId);
  // The claim's claimedAt does not change, so the poll query would not see this edit. Write it into the snap.
  const snap = await readRemitSnap(shopId);
  if (snap) {
    const byId = new Map(snap.claims.map((c) => [c.id, c]));
    for (const c of changed) byId.set(c.id, c);
    await writeRemitSnap(shopId, { ...snap, claims: [...byId.values()] });
  }
  return changed;
}

/** Unclaimed remit per barber (all time, up to now) and recent claims. `loc` = location id or "all". */
export async function remitSummary(shopId: string, loc: string) {
  const { chairs, claims, open, covered, adjusts } = await load(shopId);
  const map = new Map<string, Unclaimed>();
  const byDay = openByDay(open, chairs);
  // Saved To claim edits still matching the day's records (v1.0.40).
  // v1.0.41: `expected` is the day's records now, so every view adds exactly received − expected.
  const live = adjusts
    .map((a) => ({ ...a, expected: byDay.get(adjustKey(a.barberId, a.locationId, a.day)) ?? 0 }))
    .filter((a) => (loc === "all" || a.locationId === loc) && adjustmentApplies(a, a.expected));
  for (const r of open) {
    const k = keyOf(r, chairs);
    if (loc !== "all" && k.loc !== loc) continue;
    const id = `${k.id}@${k.loc}`;
    const u = map.get(id) ?? { barberId: k.id, barberName: k.name, locationId: k.loc, amount: 0, ownerShare: 0, count: 0, oldest: Date.now() };
    u.amount += r.price || 0; u.ownerShare += ownerShareOf(r.price || 0, visitPct(r, pctOf(chairs, k.id, k.loc))); u.count += 1; u.oldest = Math.min(u.oldest, r.completedAt ?? r.updatedAt ?? Date.now());
    map.set(id, u);
  }
  for (const a of live) { const u = map.get(`${a.barberId}@${a.locationId}`); if (u) u.ownerShare += a.received - a.expected; }
  const unclaimed = [...map.values()].sort((a, b) => b.ownerShare - a.ownerShare);
  return {
    adjusts: live,
    unclaimed, total: unclaimed.reduce((s, u) => s + u.amount, 0), ownerTotal: unclaimed.reduce((s, u) => s + u.ownerShare, 0),
    // v1.0.24: no 100-claim cap. The client marks claimed visits from this list, so a cap turned old claimed days red again.
    claims: claims.filter((c) => (loc === "all" || c.locationId === loc) && c.claimedAt >= Date.now() - 400 * 86_400_000).map((c) => ({ ...c, coveredIds: covered.get(c.id) ?? [], count: c.bookingIds.length + (covered.get(c.id)?.length ?? 0), ownerShare: claimOwnerShare(c, pctOf(chairs, c.barberId, c.locationId)) })),
  };
}

/** Owner marks a barber's takings as received: every unclaimed paid visit (cash and GCash) for that barber at that location, up to now (or on one Manila `day`). A lock doc serialises claims so a double tap can't claim twice. */
export async function claimRemit(shopId: string, barberId: string, locationId: string, claimedBy: string, day?: string, received?: number): Promise<RemitClaim> {
  const shop = shopRef(shopId);
  const lock = shop.collection("private").doc("remitLock");
  return shop.firestore.runTransaction(async (tx) => {
    await tx.get(lock);
    const loaded = await loadForMoney(shopId);
    const { chairs, adjusts } = loaded;
    // `day` (YYYY-MM-DD, Manila) limits the claim to that day's cuts (Weekly Profit Report); otherwise everything up to now.
    const onDay = (r: ChairRequest) => !day || new Date((r.completedAt ?? r.updatedAt ?? 0) + 8 * 3600_000).toISOString().slice(0, 10) === day;
    const open = loaded.scanned ? loaded.open : await confirmDay(shopId, loaded.open, chairs, barberId, locationId, day);
    const mine = open.filter((r) => { const k = keyOf(r, chairs); return k.id === barberId && k.loc === locationId && onDay(r); });
    if (!mine.length) throw new Error("Nothing to claim for this barber.");
    const ref = shop.collection("remitClaims").doc();
    const times = mine.map((r) => r.completedAt ?? r.updatedAt ?? Date.now());
    const claim: RemitClaim = {
      id: ref.id, barberId, barberName: keyOf(mine[0]!, chairs).name, locationId,
      amount: mine.reduce((s, r) => s + (r.price || 0), 0), bookingIds: mine.map((r) => r.id),
      ownerShare: mine.reduce((s, r) => s + ownerShareOf(r.price || 0, visitPct(r, pctOf(chairs, barberId, locationId))), 0), sharePct: pctOf(chairs, barberId, locationId),
      from: Math.min(...times), to: Math.max(...times), claimedAt: Date.now(), claimedBy, rule: CLAIM_RULE,
    };
    // v1.0.40: a day claim without an amount uses the saved To claim edit (when it still matches the records).
    const saved = day ? adjusts.find((a) => a.barberId === barberId && a.locationId === locationId && a.day === day) : undefined;
    if (saved && received === undefined && adjustmentApplies(saved, claim.ownerShare ?? 0)) received = saved.received;
    if (saved) tx.delete(shop.collection("claimAdjusts").doc(adjustDocId(barberId, locationId, day!)));
    if (typeof received === "number") {
      const a = claimAdjust(claim.ownerShare ?? claim.amount, received);
      if (a.adjusted) Object.assign(claim, a, day ? { dayDeltas: { [day]: a.difference } } : {});
    }
    // v1.0.41: a claim covering several days (Claim all) keeps each covered day's saved To claim edit as that day's change.
    if (!day && received === undefined) {
      const deltas: Record<string, number> = {};
      for (const a of adjusts) {
        if (a.barberId !== barberId || a.locationId !== locationId) continue;
        const share = mine.filter((r) => manilaDay(r.completedAt ?? r.updatedAt ?? 0) === a.day).reduce((s, r) => s + ownerShareOf(r.price || 0, visitPct(r, pctOf(chairs, barberId, locationId))), 0);
        if (share <= 0) continue;
        if (Math.round(a.received - share)) deltas[a.day] = a.received - share;
        tx.delete(shop.collection("claimAdjusts").doc(adjustDocId(barberId, locationId, a.day)));
      }
      if (Object.keys(deltas).length) Object.assign(claim, withDayDeltas({ ...claim, expected: claim.ownerShare }, deltas));
    }
    tx.set(ref, claim);
    tx.set(lock, { at: claim.claimedAt, last: ref.id });
    cache.delete(shopId);
    return claim;
  });
}
