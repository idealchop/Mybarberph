import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  data: new Map<string, string>(),
  writes: 0,
}));
vi.mock("@/lib/cloud", () => ({
  cloudStorage: {
    getItem: (key: string) => store.data.get(key) ?? null,
    setItem: (key: string, value: string) => { store.data.set(key, value); store.writes++; },
  },
}));

import {
  addSeat, deleteSeat, editSeat, normalizeSeats, OWNER_SEATS_KEY,
  seedSeatsForLocation, setSeatCustomer,
} from "@/lib/owner-seats";

const barbers = [
  { id: "chair-b", number: 2 },
  { id: "chair-a", number: 1, locationId: "home" },
  { id: "chair-c", number: 1, locationId: "bgc" },
  { id: "chair-d", number: 2, locationId: "bgc" },
];
const saved = () => JSON.parse(store.data.get(OWNER_SEATS_KEY) ?? "null");
const seats = () => normalizeSeats(store.data.get(OWNER_SEATS_KEY) ?? null);

beforeEach(() => {
  store.data.clear();
  store.writes = 0;
  vi.stubGlobal("window", new EventTarget());
});

describe("automatic seats from existing barbers", () => {
  it("creates one available seat per barber on first load and persists it", () => {
    expect(seedSeatsForLocation("home", barbers, true)).toBe(true);
    expect(seats()).toMatchObject([
      { number: 1, locationId: "home", barberId: "chair-a", hasCustomer: false },
      { number: 2, locationId: "home", barberId: "chair-b", hasCustomer: false },
    ]);
    expect(saved().seededLocationIds).toEqual(["home"]);
    expect(store.writes).toBe(1);
  });

  it("waits until seats and barbers have loaded", () => {
    expect(seedSeatsForLocation("home", [], false)).toBe(false);
    expect(seedSeatsForLocation("home", barbers, false)).toBe(false);
    expect(store.writes).toBe(0);
    expect(seedSeatsForLocation("home", barbers, true)).toBe(true);
    expect(seats()).toHaveLength(2);
  });

  it("seeds each location independently", () => {
    seedSeatsForLocation("home", barbers, true);
    const home = seats();
    seedSeatsForLocation("bgc", barbers, true);
    expect(seats().filter((s) => s.locationId === "home")).toEqual(home);
    expect(seats().filter((s) => s.locationId === "bgc")).toMatchObject([
      { number: 1, barberId: "chair-c", hasCustomer: false },
      { number: 2, barberId: "chair-d", hasCustomer: false },
    ]);
    expect(saved().seededLocationIds).toEqual(["home", "bgc"]);
  });

  it("does not duplicate seats on repeated loads or later barber additions", () => {
    seedSeatsForLocation("home", barbers, true);
    const before = store.data.get(OWNER_SEATS_KEY);
    expect(seedSeatsForLocation("home", barbers, true)).toBe(false);
    expect(seedSeatsForLocation("home", [...barbers, { id: "new", number: 3 }], true)).toBe(false);
    expect(store.data.get(OWNER_SEATS_KEY)).toBe(before);
    expect(store.writes).toBe(1);
  });

  it("keeps deleted seats deleted, including when all seats are deleted", async () => {
    seedSeatsForLocation("home", barbers, true);
    const [first, second] = seats();
    deleteSeat(first.id);
    seedSeatsForLocation("home", barbers, true);
    expect(seats().map((s) => s.id)).toEqual([second.id]);

    setSeatCustomer(second.id, true);
    editSeat(second.id, { name: "Window", barberId: "chair-b", notes: "" });
    deleteSeat(second.id);
    const manual = addSeat("bgc");
    deleteSeat(manual.id);

    vi.resetModules();
    const reloaded = await import("@/lib/owner-seats");
    expect(reloaded.seedSeatsForLocation("home", barbers, true)).toBe(false);
    expect(reloaded.seedSeatsForLocation("bgc", barbers, true)).toBe(false);
    expect(seats()).toEqual([]);
    expect(saved().seededLocationIds).toEqual(["home", "bgc"]);
  });

  it("preserves existing legacy seats and initializes that location", () => {
    const legacy = [{ id: "legacy", number: 1, name: "Custom", locationId: "home", hasCustomer: true, createdAt: 1 }];
    store.data.set(OWNER_SEATS_KEY, JSON.stringify(legacy));
    expect(seedSeatsForLocation("home", barbers, true)).toBe(false);
    expect(seats()).toEqual(legacy);
    expect(saved().seededLocationIds).toEqual(["home"]);
    seedSeatsForLocation("bgc", barbers, true);
    expect(seats().filter((s) => s.id === "legacy")).toEqual(legacy);
  });

  it("waits for locations without barbers and does not overwrite unreadable data", () => {
    expect(seedSeatsForLocation("empty", barbers, true)).toBe(false);
    expect(store.writes).toBe(0);
    expect(seedSeatsForLocation("empty", [{ id: "later", number: 1, locationId: "empty" }], true)).toBe(true);

    store.data.set(OWNER_SEATS_KEY, "{broken");
    expect(seedSeatsForLocation("home", barbers, true)).toBe(false);
    expect(store.data.get(OWNER_SEATS_KEY)).toBe("{broken");
  });
});
