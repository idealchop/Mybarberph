import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  data: new Map<string, string>(),
  failFlush: false,
  flushes: 0,
}));
vi.mock("@/lib/cloud", () => ({
  cloudStorage: {
    getItem: (key: string) => store.data.get(key) ?? null,
    setItem: (key: string, value: string) => { store.data.set(key, value); },
  },
  flushCloudKey: async () => {
    store.flushes++;
    if (store.failFlush) throw new Error("offline");
  },
}));

import {
  ensureChairLinkSaved, isNewBarber, newChairId, saveChair, saveChairAndSync, NEW_BARBER_MS, type ShopChair,
} from "@/lib/shop-chairs";
import {
  barberLinkUrl, barberShareData, cleanBarberToken, isCleanBarberUrl, writeBarberLinkUrl,
} from "@/lib/barber-link-copy";

const KEY = "barbers.shop-chairs";
const saved = () => JSON.parse(store.data.get(KEY) ?? "[]") as ShopChair[];
const draft = (id: string, name: string, locationId = "home"): ShopChair => ({ id, number: 1, label: name, barberId: "", barberName: name, locationId });

beforeEach(() => {
  store.data.clear();
  store.failFlush = false;
  store.flushes = 0;
  vi.stubGlobal("window", new EventTarget());
});

describe("adding a barber", () => {
  it("saves the barber with createdAt and a link token, and waits for the server", async () => {
    const before = Date.now();
    expect(await saveChairAndSync(draft("c-1", "Marco"))).toBe("");
    const [marco] = saved();
    expect(marco?.barberName).toBe("Marco");
    expect(marco?.createdAt).toBeGreaterThanOrEqual(before);
    expect(marco?.linkToken).toMatch(/^[a-z0-9]{12}$/);
    expect(store.flushes).toBe(1);
  });

  it("reports a server failure instead of saying saved, and keeps the barber for retry", async () => {
    store.failFlush = true;
    expect(await saveChairAndSync(draft("c-1", "Marco"))).toMatch(/server/i);
    expect(saved().map((c) => c.barberName)).toEqual(["Marco"]);
    store.failFlush = false;
    expect(await saveChairAndSync(draft("c-1", "Marco"))).toBe("");
    expect(saved()).toHaveLength(1);
  });

  it("keeps createdAt and the link token when the barber is edited", async () => {
    saveChair(draft("c-1", "Marco"));
    const first = saved()[0]!;
    saveChair({ ...first, barberName: "Marco S.", createdAt: undefined, linkToken: undefined });
    const edited = saved()[0]!;
    expect(edited.createdAt).toBe(first.createdAt);
    expect(edited.linkToken).toBe(first.linkToken);
  });

  it("does not reuse an id that already exists", () => {
    const now = Date.now();
    const id = newChairId([], now);
    expect(newChairId([{ id }], now)).not.toBe(id);
  });

  it("returns the validation error without saving", async () => {
    expect(await saveChairAndSync(draft("c-1", "  "))).toBe("Enter the barber’s name.");
    expect(saved()).toHaveLength(0);
  });
});

describe("New badge", () => {
  const now = Date.now();
  it("shows for a barber added in the last 24 hours", () => {
    expect(isNewBarber({ createdAt: now - 60_000 }, now)).toBe(true);
    expect(isNewBarber({ createdAt: now - NEW_BARBER_MS + 1000 }, now)).toBe(true);
  });
  it("hides after 24 hours and for older barbers without createdAt", () => {
    expect(isNewBarber({ createdAt: now - NEW_BARBER_MS }, now)).toBe(false);
    expect(isNewBarber({}, now)).toBe(false);
  });
});

describe("barber share link", () => {
  it("builds one clean absolute URL", () => {
    expect(barberLinkUrl("https://barbersph.web.app/", "/b/abc123xyz456")).toBe("https://barbersph.web.app/b/abc123xyz456");
    expect(isCleanBarberUrl("https://barbersph.web.app/b/abc123xyz456")).toBe(true);
  });

  it("drops extra text or punctuation glued to the token", () => {
    expect(cleanBarberToken("abc123xyz456.")).toBe("abc123xyz456");
    expect(cleanBarberToken("abc123xyz456 Thanks")).toBe("abc123xyz456");
    expect(cleanBarberToken(" abc123xyz456) ")).toBe("abc123xyz456");
    expect(barberLinkUrl("https://barbersph.web.app", "/b/abc123xyz456.")).toBe("https://barbersph.web.app/b/abc123xyz456");
  });

  it("share data carries the URL only", () => {
    expect(barberShareData("https://barbersph.web.app/b/abc123xyz456")).toEqual({ url: "https://barbersph.web.app/b/abc123xyz456" });
    expect(barberShareData("Your barber link https://barbersph.web.app/b/abc123xyz456")).toBeNull();
  });

  it("copies only the clean URL", async () => {
    const writes: string[] = [];
    vi.stubGlobal("navigator", { clipboard: { writeText: (t: string) => { writes.push(t); return Promise.resolve(); } } });
    expect(await writeBarberLinkUrl("https://barbersph.web.app/b/abc123xyz456")).toBe(true);
    expect(await writeBarberLinkUrl("Marco, here is your link: https://barbersph.web.app/b/abc123xyz456")).toBe(false);
    expect(writes).toEqual(["https://barbersph.web.app/b/abc123xyz456"]);
  });

  it("flushes the link to the server before it is shared", async () => {
    saveChair(draft("c-1", "Marco"));
    const link = await ensureChairLinkSaved("c-1");
    expect(link.path).toMatch(/^\/b\/[a-z0-9]{12}$/);
    expect(link.saved).toBe(true);
    expect(store.flushes).toBe(1);
    store.failFlush = true;
    expect((await ensureChairLinkSaved("c-1")).saved).toBe(false);
  });
});
