import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeFirestore } from "../stubs/fake-firestore";
import { mergeSalesChanges, nextSalesCursor, salesWindow } from "@/lib/sales-window";

const fs = fakeFirestore();
const verifyIdToken = vi.fn(async (t: string) => { if (t === "owner") return { uid: "shop-a" }; throw new Error("bad"); });
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => fs, adminAuth: () => ({ verifyIdToken }) }));
vi.mock("server-only", () => ({}));

const { GET: salesRows } = await import("@/app/api/shop/sales-rows/route");
const { deleteBooking } = await import("@/lib/server/shops");

const DAY = 86_400_000;
const ymd = (ms: number) => new Date(ms + 8 * 3600_000).toISOString().slice(0, 10);
const todayStart = Date.parse(`${ymd(Date.now())}T00:00:00+08:00`);
const auth = { headers: { authorization: "Bearer owner" } };

function row(id: string, at: number, extra: Record<string, unknown> = {}) {
  return { id, status: "done", channel: "walk-in", createdAt: at - 600_000, updatedAt: at, completedAt: at, price: 10000, paid: true, barberId: "b1", locationId: "home", ...extra };
}

beforeEach(() => { for (const k of Object.keys(fs.store)) delete fs.store[k]; fs.queries.length = 0; });

describe("sales refresh cursor", () => {
  it("merges changes by id, drops deletes, and does not skip a same-millisecond visit", () => {
    const w = salesWindow(8, null, todayStart + 12 * 3600_000);
    const saved = [
      { id: "keep", completedAt: todayStart - 5 * DAY, createdAt: todayStart - 5 * DAY, updatedAt: todayStart - 5 * DAY },
      { id: "edit", completedAt: todayStart + 3600_000, createdAt: todayStart, updatedAt: 100 },
      { id: "gone", completedAt: todayStart + 7200_000, createdAt: todayStart, updatedAt: 100 },
      { id: "old", completedAt: todayStart - 30 * DAY, createdAt: todayStart - 30 * DAY, updatedAt: 1 },
    ];
    const changed = [
      { id: "edit", completedAt: todayStart + 3600_000, createdAt: todayStart, updatedAt: 100, price: 5 },
      { id: "tie", completedAt: todayStart + 1800_000, createdAt: todayStart, updatedAt: 100 },
      { id: "left", completedAt: todayStart - 40 * DAY, createdAt: todayStart - 40 * DAY, updatedAt: 100 },
    ];
    const merged = mergeSalesChanges(saved, changed, ["gone"], w);
    const ids = merged.map((r) => r.id).sort();
    expect(ids).toEqual(["edit", "keep", "tie"]);
    expect(merged.find((r) => r.id === "edit")).toMatchObject({ price: 5 });
    expect(nextSalesCursor(100, changed)).toBe(100);
    expect(nextSalesCursor(100, [{ updatedAt: 140 }, { updatedAt: 100 }], [130])).toBe(140);
  });

  it("reads only visits changed since the cursor, and a delete leaves the saved rows", async () => {
    fs.store["shops/shop-a"] = { name: "A", queueRev: 4 };
    const recent = Date.now() - 60_000;
    for (let d = 0; d < 20; d++) fs.store[`shops/shop-a/bookings/v${d}`] = row(`v${d}`, recent - d * DAY);
    const first = await (await salesRows(new Request("http://local/api/shop/sales-rows?days=8", auth))).json();
    expect(first.rows.length).toBeGreaterThan(5);
    const cursor = first.cursor as number;
    expect(cursor).toBe(recent);

    fs.store["shops/shop-a/bookings/v0"] = row("v0", recent, { price: 222, updatedAt: cursor });
    fs.store["shops/shop-a/bookings/tie"] = row("tie", recent, { updatedAt: cursor });
    fs.queries.length = 0;
    await deleteBooking("shop-a", "v1");
    expect(fs.store["shops/shop-a"]!.queueRev).not.toBe(4);
    fs.queries.length = 0;
    // The phone still holds the revision from its last read. The shop's revision moved, so this poll reads the cursor.
    const second = await (await salesRows(new Request(`http://local/api/shop/sales-rows?days=8&rev=4&since=${cursor}`, auth))).json();
    expect(second.changed).toBe(true);
    expect(second.unchanged).toBeUndefined();
    const ids = (second.rows as { id: string; price?: number }[]).map((r) => r.id).sort();
    expect(ids).toContain("tie");
    expect(ids).toContain("v0");
    expect(second.rows.find((r: { id: string }) => r.id === "v0").price).toBe(222);
    expect(ids).not.toContain("v1");
    expect(second.removed).toContain("v1");
    expect(ids.some((id) => id === "v10")).toBe(false);
    expect(fs.queries.some((q) => q.path === "shops/shop-a/bookings" && q.filters.some((f) => f.field === "status"))).toBe(false);
    expect(fs.queries.some((q) => q.filters.some((f) => f.field === "updatedAt" && f.op === ">=" && f.value === cursor))).toBe(true);

    const w = { from: second.from as number, end: null, createdFrom: second.createdFrom as number };
    const saved = first.rows as { id: string; completedAt?: number; createdAt?: number; price?: number }[];
    const merged = mergeSalesChanges(saved, second.rows, second.removed, w);
    expect(merged.some((r) => r.id === "v1")).toBe(false);
    expect(merged.find((r) => r.id === "tie")).toBeTruthy();
    expect(merged.find((r) => r.id === "v0")!.price).toBe(222);
    expect(merged.find((r) => r.id === "v6")).toBeTruthy();
  });
});
