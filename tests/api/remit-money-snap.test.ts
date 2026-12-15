import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeFirestore } from "../stubs/fake-firestore";

// Claim, Save and edit of a claimed day must match a full finished-visit scan, without doing that scan
// when a snap already exists. In-memory only.
const fs = fakeFirestore();
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => fs, adminAuth: () => ({}) }));
vi.mock("server-only", () => ({}));

const { claimRemit, claimedDayShares, dropDeletedVisit, readRemitFast, readRemitFull, saveClaimAdjust } = await import("@/lib/server/remit");
const { claimIndex, isClaimable } = await import("@/lib/claim-rule");
const { isOwnerCut } = await import("@/lib/owner-cut");
const { ownerShareOf, sharePct, visitPct } = await import("@/lib/income-split");
const { editClaimedDay } = await import("@/lib/claim-adjusts");

const SHOP = "s1";
const july = Date.parse("2026-07-01T02:00:00+08:00");
const dayAt = Date.parse("2026-11-09T10:00:00+08:00");
const today = new Date(dayAt + 8 * 3600_000).toISOString().slice(0, 10);
const chairs = [{ id: "c1", label: "Ray", barberId: "b-ray", barberName: "Ray", locationId: "lakeside", priorLocationIds: ["pacita"], sharePct: 40, shareSet: true }];

const visit = (id: string, at: number, price: number, extra: Record<string, unknown> = {}) => ({
  id, status: "done", paid: true, payMethod: "cash", price, barberId: "b-ray", barberName: "Ray", locationId: "pacita",
  createdAt: at - 60_000, completedAt: at, updatedAt: at, ...extra,
});

function seed() {
  for (const k of Object.keys(fs.store)) delete fs.store[k];
  fs.queries.length = 0;
  fs.store[`shops/${SHOP}`] = { name: "Shop", queueRev: 1 };
  fs.store[`shops/${SHOP}/private/chairs`] = { json: JSON.stringify(chairs) };
  fs.store[`shops/${SHOP}/bookings/old`] = visit("old", july, 10000);
  fs.store[`shops/${SHOP}/bookings/gcash-old`] = visit("gcash-old", july + 1000, 8000, { payMethod: "gcash" });
  fs.store[`shops/${SHOP}/bookings/today`] = visit("today", dayAt, 20000);
  fs.store[`shops/${SHOP}/bookings/new-place`] = visit("new-place", dayAt + 2000, 5000, { locationId: "lakeside" });
  fs.store[`shops/${SHOP}/bookings/owner`] = visit("owner", dayAt, 3000, { barberId: "owner" });
  fs.store[`shops/${SHOP}/remitClaims/leg`] = {
    id: "leg", barberId: "b-ray", barberName: "Ray", locationId: "pacita", amount: 10000, bookingIds: ["old"],
    from: july, to: july, claimedAt: july + 5000, claimedBy: "owner",
  };
  for (let i = 0; i < 40; i++) {
    const at = july - (i + 1) * 86_400_000;
    fs.store[`shops/${SHOP}/bookings/fill-${i}`] = visit(`fill-${i}`, at, 1000 + i);
  }
}

type Row = { id: string; status?: string; paid?: boolean; payMethod?: string; price?: number; barberId?: string; locationId?: string; completedAt?: number; updatedAt?: number; createdAt?: number };
const ymd = (ms: number) => new Date(ms + 8 * 3600_000).toISOString().slice(0, 10);
const rowsOf = (prefix: string) => Object.entries(fs.store)
  .filter(([k]) => k.startsWith(prefix) && !k.slice(prefix.length).includes("/"))
  .map(([k, data]) => ({ ...(data as object), id: (data as { id?: string }).id || k.split("/").pop()! }));

/** What a full history scan would still treat as unclaimed. Independent of the snap. */
function historyOpen(): Row[] {
  const done = rowsOf(`shops/${SHOP}/bookings/`).filter((r) => (r as Row).status === "done") as Row[];
  const claims = rowsOf(`shops/${SHOP}/remitClaims/`) as { id: string; barberId: string; locationId: string; bookingIds?: string[]; from: number; to: number; claimedAt: number; rule?: number }[];
  const covers = claimIndex(claims, chairs);
  const claimed = new Set(claims.flatMap((c) => c.bookingIds ?? []));
  for (const r of done) {
    if (!isClaimable(r) || claimed.has(r.id)) continue;
    if (covers(r)) claimed.add(r.id);
  }
  return done.filter((r) => isClaimable(r) && !claimed.has(r.id) && !isOwnerCut(r));
}

const pct = (id: string, loc: string) => {
  const c = chairs.find((x) => (x.barberId === id || x.id === id) && (x.locationId || "home") === loc) ?? chairs.find((x) => x.barberId === id || x.id === id);
  return c ? sharePct(c) : null;
};
const shareOf = (r: Row) => ownerShareOf(r.price || 0, visitPct(r, pct(r.barberId || "", r.locationId || "home")));
const pack = (rows: Row[]) => rows.map((r) => `${r.id}:${r.price}:${r.locationId}:${r.barberId}`).sort();
const scannedDone = () => fs.queries.some((q) => q.path === `shops/${SHOP}/bookings` && q.filters.some((f) => f.field === "status" && f.value === "done"));

beforeEach(seed);

describe("money actions use the snap and match a full history scan", () => {
  it("matches after a price edit, a same-millisecond visit, a moved barber and a delete", async () => {
    const built = await readRemitFull(SHOP);
    expect(built.chairs[0]).toMatchObject({ locationId: "lakeside", priorLocationIds: ["pacita"] });
    const cursor = fs.store[`shops/${SHOP}/private/remitSnap`]!.cursor as number;
    fs.store[`shops/${SHOP}/bookings/today`] = visit("today", dayAt, 25000, { updatedAt: cursor });
    fs.store[`shops/${SHOP}/bookings/tie`] = visit("tie", dayAt + 1500, 7000, { updatedAt: cursor });
    delete fs.store[`shops/${SHOP}/bookings/fill-0`];
    await dropDeletedVisit(SHOP, visit("fill-0", july - 86_400_000, 1000));
    // A delete that never reached the snap. Claim and Save must still leave it out.
    delete fs.store[`shops/${SHOP}/bookings/fill-1`];

    fs.queries.length = 0;
    const fast = await readRemitFast(SHOP);
    expect(fast.scanned).toBe(false);
    expect(scannedDone()).toBe(false);
    // A snap with no pool check yet compares the pool to the bookings that still exist, so fill-1 drops here.
    expect(pack(fast.open)).toEqual(pack(historyOpen()));
    expect([...fast.claimed].sort()).toEqual(expect.arrayContaining(["old", "gcash-old"]));
    expect(fast.open.some((r) => r.id === "gcash-old" || r.id === "old" || r.id === "owner" || r.id === "fill-1")).toBe(false);
    expect(fast.open.find((r) => r.id === "today")!.price).toBe(25000);

    // Pool check just ran. A later delete is not a new scan; Claim and Save re-read the visits they use.
    delete fs.store[`shops/${SHOP}/bookings/tie`];
    fs.queries.length = 0;
    const saved = await saveClaimAdjust(SHOP, "b-ray", "pacita", today, 1234567);
    expect(scannedDone()).toBe(false);
    const dayRows = historyOpen().filter((r) => (r.locationId || "home") === "pacita" && r.barberId === "b-ray" && ymd(r.completedAt ?? r.updatedAt ?? 0) === today);
    const expected = dayRows.reduce((s, r) => s + shareOf(r), 0);
    expect(saved).toMatchObject({ expected, received: 1234567 });

    fs.queries.length = 0;
    const claim = await claimRemit(SHOP, "b-ray", "pacita", "owner", today);
    expect(scannedDone()).toBe(false);
    expect(claim.bookingIds.slice().sort()).toEqual(dayRows.map((r) => r.id).sort());
    expect(claim.locationId).toBe("pacita");
    expect(claim.amount).toBe(dayRows.reduce((s, r) => s + (r.price || 0), 0));
    expect(claim.ownerShare).toBe(expected);
    expect(claim.bookingIds).not.toContain("new-place");
    expect(claim.bookingIds).not.toContain("fill-1");
    await expect(claimRemit(SHOP, "b-ray", "pacita", "owner", today)).rejects.toThrow(/Nothing to claim/);

    fs.queries.length = 0;
    const atNew = await claimRemit(SHOP, "b-ray", "lakeside", "owner");
    expect(scannedDone()).toBe(false);
    expect(atNew.bookingIds).toEqual(["new-place"]);
    expect(atNew.amount).toBe(5000);

    const full = await readRemitFull(SHOP);
    fs.queries.length = 0;
    const edited = await saveClaimAdjust(SHOP, "b-ray", "pacita", today, 424242);
    expect(scannedDone()).toBe(false);
    const { shares, legacyDay } = claimedDayShares(full.done, full.claims, full.covered, full.chairs, "b-ray", "pacita", today);
    const want = editClaimedDay(full.claims, shares, today, 424242, legacyDay);
    expect(Array.isArray(edited) ? null : (edited as { claims: { id: string; dayDeltas?: Record<string, number>; received?: number }[] }).claims.map((c) => ({ id: c.id, dayDeltas: c.dayDeltas, received: c.received }))).toEqual(
      want.map((c) => ({ id: c.id, dayDeltas: c.dayDeltas, received: c.received })),
    );
  });

  it("falls back to the full read when there is no snap, and still matches", async () => {
    delete fs.store[`shops/${SHOP}/private/remitSnap`];
    const fast = await readRemitFast(SHOP);
    expect(fast.scanned).toBe(true);
    const full = await readRemitFull(SHOP);
    expect(pack(fast.open)).toEqual(pack(full.open));
    expect([...fast.claimed].sort()).toEqual([...full.claimed].sort());
  });
});
