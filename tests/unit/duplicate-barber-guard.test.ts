import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  data: new Map<string, string>(),
  flushError: null as (Error & { status?: number }) | null,
}));
vi.mock("@/lib/cloud", () => ({
  cloudStorage: {
    getItem: (key: string) => store.data.get(key) ?? null,
    setItem: (key: string, value: string) => { store.data.set(key, value); },
  },
  flushCloudKey: async () => {
    if (store.flushError) throw store.flushError;
  },
}));

import {
  assignBarberToLocation, findDuplicateBarber, normalizeBarberName, saveChair, saveChairAndSync, type ShopChair,
} from "@/lib/shop-chairs";
import { addsDuplicateBarberName, duplicateNameExcess } from "@/lib/barber-name";
import type { OwnerSeat } from "@/lib/owner-seats";

const KEY = "barbers.shop-chairs";
const SEATS = "barbers.owner-seats";
const LOCATIONS = "barbers.shop-locations";
const saved = () => JSON.parse(store.data.get(KEY) ?? "[]") as ShopChair[];
const seats = () => {
  const raw = JSON.parse(store.data.get(SEATS) ?? "[]") as OwnerSeat[] | { seats: OwnerSeat[] };
  return Array.isArray(raw) ? raw : raw.seats;
};
const barber = (id: string, name: string, locationId: string, extra: Partial<ShopChair> = {}): ShopChair => ({
  id, number: 1, label: name, barberId: "b-" + id, barberName: name, locationId, linkToken: ("tok" + id).padEnd(12, "x").slice(0, 12), active: true, ...extra,
});

beforeEach(() => {
  store.data.clear();
  store.flushError = null;
  vi.stubGlobal("window", new EventTarget());
  store.data.set(LOCATIONS, JSON.stringify({ enabled: true, viewId: "southville", branches: [
    { id: "home", name: "Niugan" }, { id: "southville", name: "Southville" }, { id: "bayan", name: "Bayan" },
  ] }));
});

describe("normalizeBarberName & findDuplicateBarber", () => {
  it("ignores case and extra spaces", () => {
    expect(normalizeBarberName("  WELFRED   Celestino ")).toBe("welfred celestino");
    expect(normalizeBarberName("Welfred\tcelestino")).toBe("welfred celestino");
  });

  it("does not merge different spellings", () => {
    expect(normalizeBarberName("Ameil Peteza")).not.toBe(normalizeBarberName("Amiel Peteza"));
  });

  it("finds a barber in another branch by case/space-insensitive name", () => {
    const chairs = [barber("c-1", "WELFRED CELESTINO", "home"), barber("c-2", "Marco", "bayan")];
    expect(findDuplicateBarber(chairs, "welfred  celestino")?.id).toBe("c-1");
    expect(findDuplicateBarber(chairs, "Amiel Peteza")).toBeNull();
    expect(findDuplicateBarber(chairs, "   ")).toBeNull();
  });

  it("falls back to the seat label when it differs from the barber name", () => {
    const chairs = [barber("c-1", "Ronald Flores", "home", { barberName: "Ronnie", label: "Ronald Flores" })];
    expect(findDuplicateBarber(chairs, "ronald flores")?.id).toBe("c-1");
    expect(findDuplicateBarber(chairs, "ronnie")?.id).toBe("c-1");
  });

  it("skips the barber being edited and prefers a match in the target branch", () => {
    const chairs = [barber("c-1", "Angelo gonzalez", "home"), barber("c-2", "Angelo gonzalez", "bayan")];
    expect(findDuplicateBarber(chairs, "Angelo Gonzalez", "c-1")?.id).toBe("c-2");
    expect(findDuplicateBarber(chairs, "Angelo Gonzalez", undefined, "bayan")?.id).toBe("c-2");
  });
});

describe("blocking a duplicate add and assigning instead", () => {
  it("refuses to add a new barber whose name already exists in another branch", async () => {
    store.data.set(KEY, JSON.stringify([barber("c-1", "Welfred celestino", "home")]));
    const error = await saveChairAndSync({ id: "c-new", number: 1, label: "Barber 1", barberId: "", barberName: "WELFRED  CELESTINO", locationId: "southville" });
    expect(error).toMatch(/already exists/i);
    expect(saved()).toHaveLength(1);
  });

  it("assigns the existing barber to the new branch, keeping id, barberId, link, photo, contact and split", async () => {
    const original = barber("c-1", "Welfred celestino", "home", { photoUrl: "data:image/png;base64,AAAA", phone: "0917", email: "w@example.com", sharePct: 60, shareSet: true, active: false });
    store.data.set(KEY, JSON.stringify([original, barber("c-2", "Marco", "southville")]));
    expect(await assignBarberToLocation("c-1", "southville")).toBe("");
    const moved = saved().find((c) => c.id === "c-1")!;
    expect(saved()).toHaveLength(2);
    expect(moved.locationId).toBe("southville");
    expect(moved.barberId).toBe(original.barberId);
    expect(moved.linkToken).toBe(original.linkToken);
    expect(moved.photoUrl).toBe(original.photoUrl);
    expect(moved.phone).toBe("0917");
    expect(moved.email).toBe("w@example.com");
    expect(moved.sharePct).toBe(60);
    expect(moved.active).toBe(true);
    expect(moved.priorLocationIds).toEqual(["home"]);
  });

  it("moves the barber's seat: removes the stale auto seat in the old branch and seats them in the new branch", async () => {
    store.data.set(KEY, JSON.stringify([barber("c-1", "Ronald flores", "home"), barber("c-2", "Marco", "southville")]));
    store.data.set(SEATS, JSON.stringify({
      seats: [
        { id: "seat-seed-home-c-1", number: 1, locationId: "home", barberId: "c-1", hasCustomer: false, createdAt: 1 },
        { id: "seat-seed-southville-c-2", number: 1, locationId: "southville", barberId: "c-2", hasCustomer: false, createdAt: 1 },
      ],
      seededLocationIds: ["home", "southville"],
    }));
    expect(await assignBarberToLocation("c-1", "southville")).toBe("");
    const list = seats();
    expect(list.some((s) => s.locationId === "home" && s.barberId === "c-1")).toBe(false);
    expect(list.some((s) => s.id === "seat-seed-home-c-1")).toBe(false);
    expect(list.filter((s) => s.locationId === "southville" && s.barberId === "c-1")).toHaveLength(1);
    expect(list.find((s) => s.id === "seat-seed-southville-c-2")?.barberId).toBe("c-2");
  });

  it("keeps an owner-made seat and a seat with a customer in the old branch, only clearing the barber", async () => {
    store.data.set(KEY, JSON.stringify([barber("c-1", "Lary bangsoy", "home")]));
    store.data.set(SEATS, JSON.stringify({
      seats: [
        { id: "seat-custom", number: 1, locationId: "home", name: "Window", barberId: "c-1", hasCustomer: false, createdAt: 1 },
        { id: "seat-seed-bayan-x", number: 1, locationId: "bayan", barberId: "x", hasCustomer: false, createdAt: 1 },
      ],
      seededLocationIds: ["home", "bayan"],
    }));
    expect(saveChair({ ...saved()[0]!, locationId: "bayan" })).toBe("");
    const custom = seats().find((s) => s.id === "seat-custom")!;
    expect(custom.name).toBe("Window");
    expect(custom.barberId).toBeUndefined();
  });

  it("blocks renaming an existing barber onto another barber's name, naming the branch", () => {
    store.data.set(KEY, JSON.stringify([barber("c-1", "Jojo caasi", "bayan"), barber("c-2", "Marco", "southville")]));
    expect(saveChair({ ...saved()[1]!, barberName: "JOJO  caasi" })).toBe("JOJO  caasi already exists at Bayan.");
    expect(saved().find((c) => c.id === "c-2")?.barberName).toBe("Marco");
  });

  it("lets a legacy barber that already shares a name be edited or moved", () => {
    store.data.set(KEY, JSON.stringify([barber("c-1", "Welfred celestino", "home"), barber("c-2", "WELFRED CELESTINO", "bayan")]));
    expect(saveChair({ ...saved()[1]!, phone: "0918" })).toBe("");
    expect(saveChair({ ...saved()[1]!, locationId: "southville" })).toBe("");
    expect(saved().find((c) => c.id === "c-2")?.phone).toBe("0918");
  });

  it("undoes the local copy when the server refuses a duplicate (409)", async () => {
    store.data.set(KEY, JSON.stringify([barber("c-1", "Marco", "home")]));
    store.flushError = Object.assign(new Error("A barber with this name already exists. Assign them to this branch instead."), { status: 409 });
    const error = await saveChairAndSync({ id: "c-new", number: 2, label: "Barber 2", barberId: "", barberName: "Pedro", locationId: "home" });
    expect(error).toMatch(/already exists/);
    expect(saved().map((c) => c.id)).toEqual(["c-1"]);
  });
});

describe("server-side duplicate guard", () => {
  const legacy = [barber("c-1", "Welfred celestino", "home"), barber("c-2", "WELFRED  CELESTINO", "bayan"), barber("c-3", "Marco", "home")];

  it("counts repeated names", () => {
    expect(duplicateNameExcess(legacy)).toBe(1);
    expect(duplicateNameExcess([barber("a", "A", "home")])).toBe(0);
  });

  it("rejects adding a new duplicate barber", () => {
    const next = [...legacy, barber("c-4", "marco", "southville")];
    expect(addsDuplicateBarberName(JSON.stringify(legacy), next)).toBe(true);
    expect(addsDuplicateBarberName(undefined, [barber("a", "Jojo", "home"), barber("b", "jojo ", "bayan")])).toBe(true);
  });

  it("allows edits, moves and removals on a legacy shop that already has duplicates", () => {
    const edited = legacy.map((c) => (c.id === "c-2" ? { ...c, phone: "0917", locationId: "southville" } : c));
    expect(addsDuplicateBarberName(JSON.stringify(legacy), edited)).toBe(false);
    expect(addsDuplicateBarberName(JSON.stringify(legacy), legacy.filter((c) => c.id !== "c-2"))).toBe(false);
    expect(addsDuplicateBarberName(JSON.stringify(legacy), [...legacy, barber("c-9", "Pedro", "home")])).toBe(false);
  });

  it("rejects renaming a barber onto another barber's name", () => {
    const renamed = legacy.map((c) => (c.id === "c-3" ? { ...c, barberName: "Welfred Celestino", label: "Welfred Celestino" } : c));
    expect(addsDuplicateBarberName(JSON.stringify(legacy), renamed)).toBe(true);
  });
});
