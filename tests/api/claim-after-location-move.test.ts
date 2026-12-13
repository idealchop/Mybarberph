import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeFirestore } from "../stubs/fake-firestore";

// A barber finishes cash at one place, moves, then finishes cash at the new place.
// Claiming used to miss the first place ("Nothing to claim") once a later save stamped the new location.
const fs = fakeFirestore();
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => fs, adminAuth: () => ({}) }));
vi.mock("server-only", () => ({}));

const { updateBarberSelf, putBooking, barberAccess, linkBarber } = await import("@/lib/server/shops");
const { claimRemit, remitSummary } = await import("@/lib/server/remit");
const { barberPerformance } = await import("@/lib/server/barber-sales");

const NOW = Date.now();
const chairs = [
  { id: "c1", label: "Ray", barberId: "b-ray", barberName: "Ray", locationId: "pacita", sharePct: 40, shareSet: true, active: true },
  { id: "c2", label: "Ray", barberId: "b-ray", barberName: "Ray", locationId: "bayan", sharePct: 40, shareSet: true, active: true },
];
const locations = { enabled: true, branches: [{ id: "home", name: "Main" }, { id: "pacita", name: "Pacita" }, { id: "bayan", name: "Bayan" }, { id: "lakeside", name: "Lakeside" }] };
const visit = (id: string, locationId: string, at: number, price = 10000) => ({
  id, status: "done", paid: true, payMethod: "cash", price, serviceName: "Trim",
  barberId: "b-ray", barberName: "Ray", locationId, channel: "walk-in",
  createdAt: at - 60_000, completedAt: at, updatedAt: at,
});

beforeEach(() => {
  for (const k of Object.keys(fs.store)) delete fs.store[k];
  fs.store["shops/s1"] = { name: "Shop", plan: "pro_499", menu: [{ id: "haircut", name: "Haircut", durationMins: 30, price: 20000, kind: "haircut" }] };
  fs.store["shops/s1/private/chairs"] = { json: JSON.stringify(chairs) };
  fs.store["shops/s1/private/locations"] = { json: JSON.stringify(locations) };
  fs.store["chairLinks/raylink01"] = { shopId: "s1", chairId: "c1" };
  fs.store["shops/s1/bookings/v-old"] = visit("v-old", "pacita", NOW);
  fs.store["shops/s1/bookings/v-bayan"] = visit("v-bayan", "bayan", NOW + 1000, 5000);
});

const storedChairs = () => JSON.parse(fs.store["shops/s1/private/chairs"]!.json as string) as { id: string; locationId?: string; priorLocationIds?: string[] }[];

describe("claim after a barber changes location", () => {
  it("keeps cash from before the move at the old place, and cash from after the move at the new place", async () => {
    await updateBarberSelf("s1", "c1", { locationId: "lakeside" });
    expect(storedChairs().find((c) => c.id === "c1")).toMatchObject({ locationId: "lakeside", priorLocationIds: ["pacita"] });
    expect(storedChairs().find((c) => c.id === "c2")?.locationId).toBe("bayan");
    expect(storedChairs().find((c) => c.id === "c2")?.priorLocationIds).toBeUndefined();

    const me = await linkBarber("s1", "c1");
    const old = fs.store["shops/s1/bookings/v-old"] as never;
    const bayan = fs.store["shops/s1/bookings/v-bayan"] as never;
    expect(barberAccess(old, me!)).toBe("own");
    expect(barberAccess(bayan, me!)).toBeNull();

    // The failure path: a later save of the finished visit must not move it onto the new location.
    const resaved = await putBooking("s1", { ...old, price: 99999, locationId: "lakeside" }, { barberId: "b-ray", barberName: "Ray", locationId: "lakeside" });
    expect(resaved.locationId).toBe("pacita");
    expect(fs.store["shops/s1/bookings/v-old"]?.locationId).toBe("pacita");

    const created = await putBooking("s1", { ...visit("v-new", "pacita", NOW - 1000, 1), serviceName: "Haircut" }, { barberId: "b-ray", barberName: "Ray", locationId: "lakeside" });
    expect(created).toMatchObject({ locationId: "lakeside", price: 20000 });

    const from = new Date(NOW - 3 * 86_400_000 + 8 * 3600_000).toISOString().slice(0, 10);
    const to = new Date(NOW + 8 * 3600_000).toISOString().slice(0, 10);
    const moved = await barberPerformance("s1", { range: "custom", from, to, barberId: "b-ray", chairId: "c1", locationId: "lakeside" });
    expect(moved.sales).toBe(30000);
    expect(moved.cuts).toBe(2);
    const other = await barberPerformance("s1", { range: "custom", from, to, barberId: "b-ray", chairId: "c2", locationId: "bayan" });
    expect(other).toMatchObject({ sales: 5000, cuts: 1 });

    await expect(claimRemit("s1", "b-ray", "lakeside", "owner", "1999-01-01")).rejects.toThrow(/Nothing to claim/);
    const atOld = await claimRemit("s1", "b-ray", "pacita", "owner");
    expect(atOld.bookingIds).toEqual(["v-old"]);
    expect(atOld.locationId).toBe("pacita");
    expect(atOld.amount).toBe(10000);

    const atNew = await claimRemit("s1", "b-ray", "lakeside", "owner");
    expect(atNew.bookingIds).toEqual(["v-new"]);
    expect(atNew.locationId).toBe("lakeside");
    expect(atNew.amount).toBe(20000);

    const atBayan = await claimRemit("s1", "b-ray", "bayan", "owner");
    expect(atBayan.bookingIds).toEqual(["v-bayan"]);

    const left = await remitSummary("s1", "all");
    expect(left.unclaimed).toEqual([]);
    expect(left.ownerTotal).toBe(0);
  });
});
