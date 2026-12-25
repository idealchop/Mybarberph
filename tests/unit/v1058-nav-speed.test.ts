import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FEED_REUSE_MS,
  _resetCommunityFeedCache,
  communityFeedFresh,
  rememberCommunityFeed,
} from "@/features/community/feed-cache";
import {
  NAV_PENDING_TIMEOUT_MS,
  _resetNavPending,
  clearNavPending,
  getNavPending,
  isCurrentNavRoute,
  navPendingMatches,
  pendingNavKey,
  startNavPending,
} from "@/lib/nav-pending";
import {
  _resetShopLocationsHydration,
  initialShopLocations,
  markShopLocationsHydrated,
  shopLocationsHydrated,
} from "@/lib/shop-locations";

const post = (id: string) => ({
  id, author: { name: "Shop" }, body: "Hi", images: [] as string[], likes: 0, reposts: 0, replies: [],
});

describe("v1.0.58 nav pending spinner", () => {
  beforeEach(() => { _resetNavPending(); vi.useFakeTimers(); });
  afterEach(() => { _resetNavPending(); vi.useRealTimers(); });

  it("starts on a tap to another route and ignores the current route", () => {
    expect(isCurrentNavRoute("/home", "/home")).toBe(true);
    expect(startNavPending("/home", "/home")).toBe(false);
    expect(getNavPending()).toBeNull();
    expect(startNavPending("/queue", "/home")).toBe(true);
    expect(getNavPending()).toBe("/queue");
    expect(navPendingMatches("/queue", getNavPending())).toBe(true);
    expect(pendingNavKey(getNavPending())).toBe("queue");
  });

  it("clears when the path updates, and after the 6 s fallback", () => {
    startNavPending("/moments", "/home");
    clearNavPending();
    expect(getNavPending()).toBeNull();
    startNavPending("/settings", "/home");
    vi.advanceTimersByTime(NAV_PENDING_TIMEOUT_MS - 1);
    expect(getNavPending()).toBe("/settings");
    vi.advanceTimersByTime(1);
    expect(getNavPending()).toBeNull();
  });

  it("the tab bar, sidebar and Sales pill read the shared pending state", () => {
    const tabs = readFileSync("src/components/shell/shop-tab-bar.tsx", "utf8");
    const shell = readFileSync("src/components/shell/shop-shell.tsx", "utf8");
    const home = readFileSync("src/features/home/home-screen.tsx", "utf8");
    const nav = readFileSync("src/components/shell/client-nav.tsx", "utf8");
    expect(tabs).toContain("useNavPending");
    expect(tabs).toContain("NavSpinner");
    expect(tabs).toContain("bg-grey-100");
    expect(shell).toContain("pendingNavKey");
    expect(shell).toContain("NavSpinner");
    expect(home).toContain("SalesNavLink");
    expect(home).toContain("NavSpinner");
    expect(nav).toContain("startNavPending");
    expect(nav).toContain("onClickCapture");
    expect(nav).toContain("clearNavPending");
    expect(nav).toContain("MAIN_TAB_PATHS");
    expect(nav).toContain("router.prefetch");
  });
});

describe("v1.0.58 useShopLocations ready on remount", () => {
  beforeEach(() => { _resetShopLocationsHydration(); });
  afterEach(() => { _resetShopLocationsHydration(); vi.unstubAllGlobals(); });

  it("stays unread on the first paint, then a remount is ready at once", () => {
    expect(shopLocationsHydrated()).toBe(false);
    expect(initialShopLocations().ready).toBe(false);
    vi.stubGlobal("window", {});
    markShopLocationsHydrated();
    expect(shopLocationsHydrated()).toBe(true);
    const next = initialShopLocations();
    expect(next.ready).toBe(true);
    expect(next.store).toEqual({ enabled: false, viewId: "home", branches: [] });
  });

  it("Home, Queue and Manage Shop still wait on ready, which remounts now skip", () => {
    const home = readFileSync("src/features/home/home-screen.tsx", "utf8");
    const queue = readFileSync("src/features/queue/queue-board.tsx", "utf8");
    const manage = readFileSync("src/features/settings/manage-shop-screen.tsx", "utf8");
    const loc = readFileSync("src/lib/shop-locations.ts", "utf8");
    expect(loc).toContain("let hydrated = false");
    expect(loc).toContain("initialShopLocations");
    expect(home).toContain("if (!ready) return <AppLoader />");
    expect(queue).toContain("if (!ready) return <AppLoader />");
    expect(manage).toContain("if (!shops.ready) return <AppLoader />");
  });
});

describe("v1.0.58 Moments 60s cache reuse", () => {
  beforeEach(() => { _resetCommunityFeedCache(); });
  afterEach(() => { _resetCommunityFeedCache(); });

  it("reuses the same shop feed inside 60 s and misses after that or for another shop", () => {
    const now = 1_000_000;
    expect(communityFeedFresh("shop-a", now)).toBe(false);
    rememberCommunityFeed([post("p1")], "shop-a", now);
    expect(communityFeedFresh("shop-a", now + FEED_REUSE_MS - 1)).toBe(true);
    expect(communityFeedFresh("shop-a", now + FEED_REUSE_MS)).toBe(false);
    expect(communityFeedFresh("shop-b", now + 1)).toBe(false);
    expect(FEED_REUSE_MS).toBe(60_000);
  });

  it("mount skips reload while the cache is fresh; mutations still call reload", () => {
    const src = readFileSync("src/features/community/feed.ts", "utf8");
    expect(src).toContain("communityFeedFresh(cloud.shopId)");
    expect(src).toContain("peekCommunityFeed()");
    expect(src).toContain("void reload()");
    expect(src).toMatch(/await reload\(\)/);
    expect(src).toContain('op: "like"');
    expect(src).toContain('op: "reply"');
    expect(src).toContain('op: "post"');
    expect(src).toContain('op: "delete"');
  });
});

describe("v1.0.58 service worker RSC stale-while-revalidate", () => {
  const sw = readFileSync("public/sw.js", "utf8");
  it("cache generation bumped and RSC serves a saved payload first", () => {
    expect(sw).toMatch(/const GEN = "v58"/);
    expect(sw).toContain("rsc(event, req, url)");
    expect(sw).toMatch(/if \(hit\) \{\s*event\.waitUntil\(fetch\(req\)/);
  });

  it("a saved RSC payload answers before a slow network, and the refresh replaces it", async () => {
    const stores = new Map<string, Map<string, Response>>();
    const keyOf = (k: unknown) => (typeof k === "string" ? k : (k as Request).url);
    const caches = {
      open: async (n: string) => { if (!stores.has(n)) stores.set(n, new Map()); const m = stores.get(n)!; return { put: async (k: unknown, r: Response) => void m.set(keyOf(k), r.clone()), match: async (k: unknown) => m.get(keyOf(k))?.clone() }; },
      match: async (k: unknown) => { for (const m of stores.values()) { const r = m.get(keyOf(k)); if (r) return r.clone(); } return undefined; },
      keys: async () => [...stores.keys()], delete: async (n: string) => stores.delete(n),
    };
    const handlers: Record<string, (e: unknown) => void> = {};
    let version = 1, delay = 0;
    const net = async () => { const v = version; await new Promise((r) => setTimeout(r, delay)); return new Response(`rsc v${v}`, { headers: { "content-type": "text/x-component" } }); };
    const self = { location: { href: "https://app.test/sw.js?v=b1", origin: "https://app.test" }, addEventListener: (t: string, h: (e: unknown) => void) => { handlers[t] = h; }, skipWaiting: async () => undefined, clients: { claim: async () => undefined } };
    new Function("self", "caches", "fetch", sw)(self, caches, net);
    const rsc = (url: string) => {
      let p: Promise<Response> | null = null; const bg: Promise<unknown>[] = [];
      const request = new Request(url, { headers: { RSC: "1" } });
      handlers.fetch!({ request, respondWith: (x: Promise<Response>) => { p = x; }, waitUntil: (x: Promise<unknown>) => { bg.push(x); } });
      return { res: p as unknown as Promise<Response>, bg };
    };
    expect(await (await rsc("https://app.test/queue?_rsc=a").res).text()).toBe("rsc v1");
    version = 2; delay = 400;
    const t0 = Date.now();
    const second = rsc("https://app.test/queue?_rsc=b");
    expect(await (await second.res).text()).toBe("rsc v1");
    expect(Date.now() - t0).toBeLessThan(200);
    delay = 0;
    await Promise.all(second.bg);
    expect(await (await rsc("https://app.test/queue?_rsc=c").res).text()).toBe("rsc v2");
  });
});
