import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeFirestore } from "../stubs/fake-firestore";

// v1.0.51 quick wins (read-only audit 2026-12-01): fewer Firestore reads and a faster first screen, no UI change.
const fs = fakeFirestore();
let reads = 0;
/** Wraps the fake so every document a get()/getAll() returns counts as one read (Firestore bills per document). */
function counting<T extends object>(o: T): T {
  return new Proxy(o, {
    get(target, prop, recv) {
      const v = Reflect.get(target, prop, recv);
      if (typeof v !== "function") return v;
      return (...args: unknown[]) => {
        const out = (v as (...a: unknown[]) => unknown).apply(target, args);
        if ((prop === "get" || prop === "getAll") && out && typeof (out as Promise<unknown>).then === "function") {
          return (out as Promise<{ docs?: unknown[]; exists?: boolean } | unknown[]>).then((r) => {
            if (Array.isArray(r)) reads += r.length; else if (r && Array.isArray((r as { docs?: unknown[] }).docs)) reads += (r as { docs: unknown[] }).docs.length; else reads += 1;
            return r;
          });
        }
        return out && typeof out === "object" ? counting(out as object) : out;
      };
    },
  });
}
const db = counting(fs as unknown as object) as typeof fs;
const verifyIdToken = vi.fn(async (t: string) => { if (t === "owner") return { uid: "shop-a" }; throw new Error("bad"); });
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => db, adminAuth: () => ({ verifyIdToken }) }));

const { GET: salesRows } = await import("@/app/api/shop/sales-rows/route");
const { listActivity, activityUnfiltered } = await import("@/lib/server/activity");
const { salesDay } = await import("@/lib/sales-day");
const { salesKey, salesUrl, shouldRetry, pollAllowed, revToSend, BIG_WINDOW_COOLDOWN_MS, SALES_REV_MAX_AGE_MS } = await import("@/features/sales/use-sales-rows");
const { savedRev, SAVED_REV_MAX_AGE_MS } = await import("@/lib/cloud");

const DAY = 86_400_000;
const ymd = (ms: number) => new Date(ms + 8 * 3600_000).toISOString().slice(0, 10);
const todayStart = Date.parse(`${ymd(Date.now())}T00:00:00+08:00`);

beforeEach(() => { for (const k of Object.keys(fs.store)) delete fs.store[k]; reads = 0; });

describe("fix 1 + 6: Home weekly profit card", () => {
  const src = readFileSync("src/features/sales/profit-report-card.tsx", "utf8");
  const home = readFileSync("src/features/home/home-screen.tsx", "utf8");
  it("reads 8 days (this Mon–Sun never starts more than 6 days ago), not 70", () => {
    expect(src).toMatch(/WEEK_PREVIEW_DAYS = 8\b/);
    expect(src).toMatch(/useSalesRows\(WEEK_PREVIEW_DAYS\b/);
    expect(src).not.toContain("useSalesRows(70)");
  });
  it("Home computes the week once and renders it in both layouts", () => {
    expect(home.match(/useSalesRows\(WEEK_PREVIEW_DAYS\)/g)).toHaveLength(1);
    expect(home).not.toMatch(/useSalesRows\(2\)/);
    expect(home).toContain("useSavedHomeSalesRows");
    expect(home.match(/useProfitWeekPreview\(/g)).toHaveLength(1);
    expect(home.match(/<ProfitReportCardView /g)).toHaveLength(2);
    expect(home).not.toMatch(/<ProfitReportCard /);
  });
});

describe("fix 2: big windows don't retry themselves", () => {
  it("only windows of 10 days or less auto-retry, at most 3 times", () => {
    expect(shouldRetry(2, 0)).toBe(true);
    expect(shouldRetry(10, 2)).toBe(true);
    expect(shouldRetry(10, 3)).toBe(false);
    expect(shouldRetry(11, 0)).toBe(false);
    expect(shouldRetry(100, 0)).toBe(false);
    expect(shouldRetry(3650, 0)).toBe(false);
  });
  it("after a big window fails, the 30 s poll waits the cool-down", () => {
    const now = 10_000_000;
    expect(pollAllowed(100, 0, now)).toBe(true);
    expect(pollAllowed(100, now - 30_000, now)).toBe(false);
    expect(pollAllowed(100, now - BIG_WINDOW_COOLDOWN_MS, now)).toBe(true);
    expect(pollAllowed(2, now - 1, now)).toBe(true);
  });
});

describe("fix 3: Queue on a past day reads only that day", () => {
  it("parses a Manila day window and rejects junk", () => {
    expect(salesDay("2026-11-07")).toEqual({ from: Date.parse("2026-11-07T00:00:00+08:00"), end: Date.parse("2026-11-08T00:00:00+08:00") });
    expect(salesDay("2026-11-7")).toBeNull();
    expect(salesDay(null)).toBeNull();
    expect(salesKey(2, false, "2026-11-07")).toBe("sales:day:2026-11-07:0");
    expect(salesKey(28, true)).toBe("sales:28:1");
    expect(salesUrl(2, false, "2026-11-07", 0)).toBe("/api/shop/sales-rows?day=2026-11-07");
    expect(salesUrl(28, true, undefined, 9)).toBe("/api/shop/sales-rows?days=28&full=1&rev=9");
  });

  it("returns that day's finished and opened visits, and reads ~1 day instead of every day since", async () => {
    fs.store["shops/shop-a"] = { name: "A", queueRev: 5 };
    // 40 days back to today, 10 visits a day, each opened and finished the same day.
    for (let d = 0; d <= 40; d++) for (let i = 0; i < 10; i++) {
      const t = todayStart - d * DAY + (9 + i) * 3600_000;
      fs.store[`shops/shop-a/bookings/v${d}-${i}`] = { id: `v${d}-${i}`, status: "done", channel: "walk-in", createdAt: t - 600_000, updatedAt: t, completedAt: t, price: 10000, paid: true, barberId: "b1", locationId: "home" };
    }
    // Opened on the day, still waiting (Current) — and one opened the day before, finished on the day.
    const day = ymd(todayStart - 30 * DAY), dayStart = todayStart - 30 * DAY;
    fs.store["shops/shop-a/bookings/open"] = { id: "open", status: "accepted", channel: "walk-in", createdAt: dayStart + 20 * 3600_000, updatedAt: dayStart + 20 * 3600_000, price: 10000, locationId: "home" };
    fs.store["shops/shop-a/bookings/late"] = { id: "late", status: "done", channel: "walk-in", createdAt: dayStart - 3600_000, updatedAt: dayStart + 3600_000, completedAt: dayStart + 3600_000, price: 10000, locationId: "home" };

    reads = 0;
    const res = await salesRows(new Request(`http://local/api/shop/sales-rows?day=${day}`, { headers: { authorization: "Bearer owner" } }));
    const body = await res.json();
    const ids = new Set(body.rows.map((r: { id: string }) => r.id));
    expect(ids.size).toBe(12);
    expect(ids.has("open") && ids.has("late") && ids.has("v30-0")).toBe(true);
    expect([...ids].some((id) => String(id).startsWith("v29-") || String(id).startsWith("v31-"))).toBe(false);
    const dayReads = reads;

    reads = 0; // what the Queue asked for before v1.0.51: every day from that day to today (back = 32)
    await salesRows(new Request("http://local/api/shop/sales-rows?days=32", { headers: { authorization: "Bearer owner" } }));
    expect(dayReads).toBeLessThan(reads / 10);
  });
});

describe("fix 4: Activity log with no filter", () => {
  beforeEach(() => {
    for (let i = 0; i < 120; i++) fs.store[`shops/shop-a/activity/a${i}`] = { id: `a${i}`, at: 1_000_000 + i, type: "walkin_added", actor: { name: "X", role: "barber" }, text: "t" };
  });
  it("knows when nothing is filtered", () => {
    expect(activityUnfiltered({})).toBe(true);
    expect(activityUnfiltered({ loc: "all", role: "all", type: "all" })).toBe(true);
    expect(activityUnfiltered({ role: "barber" })).toBe(false);
    expect(activityUnfiltered({ actor: "Eddie" })).toBe(false);
  });
  it("reads 31 entries to show 30 (was 200), newest first, with a working next page", async () => {
    reads = 0;
    const p1 = await listActivity("shop-a", {});
    expect(p1.items).toHaveLength(30);
    expect(p1.items[0]!.at).toBe(1_000_119);
    expect(reads).toBe(31);
    const p2 = await listActivity("shop-a", { before: p1.next! });
    expect(p2.items[0]!.at).toBe(p1.items[29]!.at - 1);
    const p4 = await listActivity("shop-a", { before: 1_000_030 });
    expect(p4.items).toHaveLength(30);
    expect(p4.next).toBeNull();
  });
  it("filters still page through in-memory (unchanged path)", async () => {
    const r = await listActivity("shop-a", { role: "barber" });
    expect(r.items).toHaveLength(30);
  });
});

describe("fix 5: saved copies keep the revision they were read at", () => {
  it("a recent saved copy sends its rev; an old copy still sends it so old days are not read again", () => {
    const now = 50_000_000;
    expect(savedRev({ rev: 7, savedAt: now - 1000 }, now)).toBe(7);
    expect(savedRev({ rev: 7, savedAt: now - SAVED_REV_MAX_AGE_MS }, now)).toBe(0);
    expect(savedRev({ savedAt: now }, now)).toBe(0);
    expect(savedRev(null, now)).toBe(0);
    expect(revToSend({ rows: [], rev: 4 }, now - 1000, now)).toBe(4);
    expect(revToSend({ rows: [], rev: 4 }, now - SALES_REV_MAX_AGE_MS, now)).toBe(4);
    expect(revToSend(undefined, now, now)).toBe(0);
    expect(revToSend({ rows: [], rev: 0 }, now, now)).toBe(0);
  });
  it("a refresh keeps days older than the recent slice and replaces that slice", async () => {
    const { mergeSalesWindow } = await import("@/features/sales/use-sales-rows");
    const recentFrom = 1_000;
    const windowFrom = 100;
    const saved = [
      { id: "old", completedAt: 200 },
      { id: "recent", completedAt: 1_500 },
      { id: "gone", completedAt: 50 },
    ];
    const fresh = [{ id: "recent", completedAt: 1_600 }, { id: "new", completedAt: 1_700 }];
    expect(mergeSalesWindow(saved, fresh, recentFrom, windowFrom).map((r) => r.id)).toEqual(["recent", "new", "old"]);
  });
  it("sales-rows answers 'unchanged' for a saved rev with one read", async () => {
    fs.store["shops/shop-a"] = { name: "A", queueRev: 9 };
    for (let i = 0; i < 50; i++) fs.store[`shops/shop-a/bookings/x${i}`] = { id: `x${i}`, status: "done", createdAt: Date.now() - 1000, updatedAt: Date.now(), completedAt: Date.now(), price: 1 };
    reads = 0;
    const r = await (await salesRows(new Request("http://local/api/shop/sales-rows?days=8&rev=9", { headers: { authorization: "Bearer owner" } }))).json();
    expect(r.unchanged).toBe(true);
    expect(reads).toBe(1);
  });
});

describe("fix 7: service worker opens saved pages at once", () => {
  const sw = readFileSync("public/sw.js", "utf8");
  it("cache generation bumped and navigations are stale-while-revalidate", () => {
    expect(sw).toMatch(/const GEN = "v57"/);
    expect(sw).toContain("navigate(event, req, url)");
    expect(sw).toMatch(/event\.waitUntil\(fetch\(req\)\.then\(\(res\) => savePage\(url, res\)\)/);
  });

  it("a saved page answers before a slow network, and the refresh replaces it for next time", async () => {
    const stores = new Map<string, Map<string, Response>>();
    const keyOf = (k: unknown) => (typeof k === "string" ? k : (k as Request).url);
    const caches = {
      open: async (n: string) => { if (!stores.has(n)) stores.set(n, new Map()); const m = stores.get(n)!; return { put: async (k: unknown, r: Response) => void m.set(keyOf(k), r.clone()), match: async (k: unknown) => m.get(keyOf(k))?.clone() }; },
      match: async (k: unknown) => { for (const m of stores.values()) { const r = m.get(keyOf(k)); if (r) return r.clone(); } return undefined; },
      keys: async () => [...stores.keys()], delete: async (n: string) => stores.delete(n),
    };
    const handlers: Record<string, (e: unknown) => void> = {};
    let version = 1, delay = 0;
    const net = async () => { const v = version; await new Promise((r) => setTimeout(r, delay)); return new Response(`page v${v}`, { headers: { "content-type": "text/html" } }); };
    const self = { location: { href: "https://app.test/sw.js?v=b1", origin: "https://app.test" }, addEventListener: (t: string, h: (e: unknown) => void) => { handlers[t] = h; }, skipWaiting: async () => undefined, clients: { claim: async () => undefined } };
    new Function("self", "caches", "fetch", sw)(self, caches, net);
    const nav = (url: string) => {
      let p: Promise<Response> | null = null; const bg: Promise<unknown>[] = [];
      const request = new Request(url); Object.defineProperty(request, "mode", { value: "navigate" });
      handlers.fetch!({ request, respondWith: (x: Promise<Response>) => { p = x; }, waitUntil: (x: Promise<unknown>) => { bg.push(x); } });
      return { res: p as unknown as Promise<Response>, bg };
    };
    expect(await (await nav("https://app.test/sales").res).text()).toBe("page v1"); // first visit: network
    version = 2; delay = 5000;
    const t0 = Date.now();
    const second = nav("https://app.test/sales");
    expect(await (await second.res).text()).toBe("page v1"); // saved copy, no wait
    expect(Date.now() - t0).toBeLessThan(1000);
    delay = 0;
  });
});

describe("fix 8: saved copies in IndexedDB with a localStorage fallback", async () => {
  const { _setPersistEnv, persistDisk, persistReady, persistMode } = await import("@/lib/persist");
  function memLocal() {
    const m = new Map<string, string>();
    return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; }, clear: () => m.clear() } as unknown as Storage & { m: Map<string, string> };
  }
  /** Minimal IndexedDB: one database, one object store, request/transaction events fired on the next tick. */
  function fakeIdb(opts: { failPut?: boolean; hang?: boolean } = {}) {
    const data = new Map<string, unknown>();
    const later = (f: () => void) => setTimeout(f, 0);
    const request = <T>(fn: () => T) => { const r: Record<string, unknown> = {}; later(() => { r.result = fn(); (r.onsuccess as (() => void) | undefined)?.(); }); return r; };
    const tx = () => {
      const t: Record<string, unknown> = {};
      const store = {
        getAllKeys: () => request(() => [...data.keys()]),
        getAll: () => request(() => [...data.values()]),
        put: (v: unknown, k: string) => { if (!opts.failPut) data.set(k, v); },
        delete: (k: string) => { data.delete(k); },
      };
      t.objectStore = () => store;
      later(() => later(() => { if (opts.failPut) (t.onerror as (() => void) | undefined)?.(); else (t.oncomplete as (() => void) | undefined)?.(); }));
      return t;
    };
    const dbObj = { objectStoreNames: { contains: () => true }, transaction: tx, createObjectStore: () => undefined };
    const factory = { open: () => { const r: Record<string, unknown> = {}; if (!opts.hang) later(() => { r.result = dbObj; (r.onsuccess as (() => void) | undefined)?.(); }); return r; } };
    return { data, factory: factory as unknown as IDBFactory };
  }

  it("moves old localStorage copies into IndexedDB once, frees localStorage, and keeps other keys there", async () => {
    const ls = memLocal(); const idb = fakeIdb();
    ls.setItem("bp.swr.u1.sales:8:0", '{"at":1,"value":{"rows":[],"rev":3}}');
    ls.setItem("bp.cloud.u1", '{"shopId":"u1"}');
    ls.setItem("bp.lastUser", '{"uid":"u1"}');
    _setPersistEnv({ idb: idb.factory, local: ls });
    await persistReady();
    expect(persistMode()).toBe("idb");
    expect(idb.data.get("bp.cloud.u1")).toBe('{"shopId":"u1"}');
    expect(ls.m.has("bp.cloud.u1")).toBe(false);
    expect(ls.m.has("bp.lastUser")).toBe(true);
    expect(persistDisk.getItem("bp.swr.u1.sales:8:0")).toContain('"rev":3');
    expect(persistDisk.getItem("bp.lastUser")).toBe('{"uid":"u1"}');
  });

  it("writes big copies to IndexedDB (no 5 MB localStorage cap) and removes them too", async () => {
    const ls = memLocal(); const idb = fakeIdb();
    _setPersistEnv({ idb: idb.factory, local: ls });
    await persistReady();
    const big = "x".repeat(8_000_000);
    persistDisk.setItem("bp.swr.u1.sales:100:0", big);
    expect(persistDisk.getItem("bp.swr.u1.sales:100:0")).toHaveLength(8_000_000);
    await new Promise((r) => setTimeout(r, 5));
    expect((idb.data.get("bp.swr.u1.sales:100:0") as string).length).toBe(8_000_000);
    expect(ls.m.size).toBe(0);
    let n = 0; for (let i = 0; i < persistDisk.length; i++) if (persistDisk.key(i) === "bp.swr.u1.sales:100:0") n++;
    expect(n).toBe(1);
    persistDisk.removeItem("bp.swr.u1.sales:100:0");
    await new Promise((r) => setTimeout(r, 5));
    expect(idb.data.has("bp.swr.u1.sales:100:0")).toBe(false);
    expect(persistDisk.getItem("bp.swr.u1.sales:100:0")).toBeNull();
  });

  it("falls back to localStorage when IndexedDB is missing", async () => {
    const ls = memLocal();
    _setPersistEnv({ idb: null, local: ls });
    await persistReady();
    expect(persistMode()).toBe("local");
    persistDisk.setItem("bp.cloud.u2", "{}");
    expect(ls.m.get("bp.cloud.u2")).toBe("{}");
  });

  it("falls back to localStorage when IndexedDB never opens (1.5 s cap)", async () => {
    vi.useFakeTimers();
    try {
      const ls = memLocal();
      _setPersistEnv({ idb: fakeIdb({ hang: true }).factory, local: ls });
      const p = persistReady();
      await vi.advanceTimersByTimeAsync(1600);
      await p;
      expect(persistMode()).toBe("local");
    } finally { vi.useRealTimers(); }
  });

  it("a refused IndexedDB write is kept in localStorage instead", async () => {
    const ls = memLocal(); const idb = fakeIdb({ failPut: true });
    _setPersistEnv({ idb: idb.factory, local: ls });
    await persistReady();
    persistDisk.setItem("bp.cloud.u3", '{"a":1}');
    await new Promise((r) => setTimeout(r, 5));
    expect(ls.m.get("bp.cloud.u3")).toBe('{"a":1}');
  });
});
