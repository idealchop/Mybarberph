"use client";
/**
 * The shop's live data, loaded from the server (Firestore via /api/shop) and kept in memory.
 * Stores read and write through `cloudStorage`, which has the same shape as localStorage,
 * so screens stay synchronous while every change is saved to the server in the background.
 * Guests have an empty store: nothing is saved until they sign in.
 */
import { useSyncExternalStore } from "react";
import type { ChairRequest } from "@/lib/booking-types";
import { readLocalOwnerFixture } from "@/lib/local-owner-fixture";
import { applyLocalFixtureUser, hydrateSession, idToken, sessionSnapshot, subscribeSession } from "@/lib/session";
import { patchPrefix, setSwrScope } from "@/lib/swr";
import { settleBarberLoad, type BarberLinkFailure } from "@/lib/barber-link-status";
import { createQueue, drainQueue, isNetworkError, type OfflineQueue } from "@/lib/offline-queue";
import { persistDisk, persistHydrated, persistReady } from "@/lib/persist";

export interface CloudShop {
  id: string;
  name: string;
  address: string;
  area: string;
  phone: string;
  location: { lat: number; lng: number; formattedAddress: string } | null;
  photoUrls: string[];
  logoUrl: string | null;
  plan: import("@/lib/plans").PlanId;
  planStatus?: string;
  planRenewsAt?: number | null;
  services: { id: string; name: string; durationMins: number; price: number; kind: string }[];
}

type Mode = { kind: "owner" } | { kind: "barber"; token: string };

interface Snap {
  ready: boolean;
  /** True after the current shop data has been confirmed by the server (or the local fixture). */
  synced?: boolean;
  loading: boolean;
  error: string | null;
  /** Why the last barber-link load failed. Null while opening or while a shop snapshot is on screen. */
  linkFailure: BarberLinkFailure | null;
  /** Token the barber snapshot belongs to. A mismatch with the address bar must not show that snapshot. */
  barberToken: string | null;
  mode: Mode["kind"] | "guest";
  shopId: string | null;
  chairId: string | null;
  shop: CloudShop | null;
  values: Record<string, string>;
  bookings: ChairRequest[];
  /** v1.0.38: visit ids saved on this device and still waiting to reach the server (offline queue, in order). */
  queued: string[];
}

const EMPTY: Snap = { ready: false, loading: false, error: null, linkFailure: null, barberToken: null, mode: "guest", shopId: null, chairId: null, shop: null, values: {}, bookings: [], queued: [] };
let snap: Snap = EMPTY;
let mode: Mode | null = null;
let uid: string | null = null;
let started = false;
let pending = 0;
/** Bumped on every local write; a poll that started before a write is stale and is dropped. */
let writeEpoch = 0;
let pollTimer: number | undefined;
/** Last queue revision the server confirmed. Sent back so an unchanged shop skips the booking read. */
let liveRev = 0;
/** 15s while the queue is moving, 30s after two quiet polls. A visible tab or a change goes back to 15s. */
let pollEvery = 15_000;
const POLL_FAST_MS = 15_000;
const POLL_SLOW_MS = 30_000;
let visWired = false;

/** Next wait. A change, or returning to the tab, polls at 15s. A quiet shop backs off to 30s and no further. */
export function nextPollEvery(current: number, unchanged: boolean) {
  if (!unchanged) return POLL_FAST_MS;
  return Math.min(POLL_SLOW_MS, (current || POLL_FAST_MS) + POLL_FAST_MS);
}
/** Bumped on every load. A response from an older load is dropped, so a late 404 cannot wipe a newer success. */
let loadGen = 0;
const listeners = new Set<() => void>();
/** Events the older stores listen for. */
const EVENTS = ["barbers-chairs", "barbers-bookings", "barbers-locations", "barbers-services", "barbers-profile"];

function set(next: Partial<Snap>) {
  snap = { ...snap, ...next };
  listeners.forEach((l) => l());
  if (typeof window !== "undefined") EVENTS.forEach((e) => window.dispatchEvent(new Event(e)));
}

export async function api(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (!headers.has("content-type") && init.body && typeof init.body === "string") headers.set("content-type", "application/json");
  if (mode?.kind !== "barber") {
    const t = await idToken();
    if (t) headers.set("authorization", `Bearer ${t}`);
  }
  // Never hang a screen on a stuck request: give up after 15 s (the screen shows its error / retry state).
  const res = await fetch(path, { ...init, headers, cache: "no-store", signal: init.signal ?? AbortSignal.timeout(15_000) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || `Request failed (${res.status})`), { status: res.status, body });
  return body;
}

/**
 * Last good owner snapshot, per uid, on this device (fast launch). Rendered at once on the next open and
 * replaced by the server's copy a moment later. Cleared on sign-out or when another account signs in.
 * v1.0.51: kept in IndexedDB (lib/persist.ts, localStorage fallback) with the queue revision it was loaded at, so a
 * relaunch asks "changed since rev?" instead of re-reading the newest 300 bookings when nothing changed.
 */
const cacheKey = (id: string) => `bp.cloud.${id}`;
type Cached = Pick<Snap, "shopId" | "chairId" | "shop" | "values" | "bookings"> & {
  /** Queue revision this copy was loaded at (v1.0.51). Missing on older copies = re-read once. */
  rev?: number;
  /** When it was saved (ms). */
  savedAt?: number;
};
/** A saved revision is trusted for this long. Older copies re-read once (plan dates and other shop fields refresh). */
export const SAVED_REV_MAX_AGE_MS = 6 * 3600_000;
/** The revision a saved copy may send on relaunch (0 = read in full). */
export function savedRev(c: Pick<Cached, "rev" | "savedAt"> | null | undefined, now = Date.now()): number {
  if (!c || typeof c.rev !== "number" || !(c.rev > 0) || typeof c.savedAt !== "number") return 0;
  return now - c.savedAt >= 0 && now - c.savedAt < SAVED_REV_MAX_AGE_MS ? c.rev : 0;
}
function readCache(id: string): Cached | null {
  try { const raw = persistDisk.getItem(cacheKey(id)); return raw ? (JSON.parse(raw) as Cached) : null; } catch { return null; }
}
function writeCache(id: string, c: Cached) {
  try { persistDisk.setItem(cacheKey(id), JSON.stringify(c)); } catch { /* full or blocked: just no fast launch */ }
}
function dropCaches(keep?: string) {
  try {
    const all: string[] = [];
    for (let i = 0; i < persistDisk.length; i++) { const k = persistDisk.key(i); if (k) all.push(k); }
    for (const k of all) if (k.startsWith("bp.cloud.") && k !== (keep ? cacheKey(keep) : "")) persistDisk.removeItem(k);
  } catch { /* blocked */ }
}

const barberCacheKey = (token: string) => `bp.barber.${token}`;
function readBarberCache(token: string): Cached | null {
  try { const raw = persistDisk.getItem(barberCacheKey(token)); return raw ? (JSON.parse(raw) as Cached) : null; } catch { return null; }
}
function writeBarberCache(token: string, c: Cached) {
  try { persistDisk.setItem(barberCacheKey(token), JSON.stringify(c)); } catch { /* full or blocked */ }
}
/** A confirmed 404 means this token must not open from a saved copy either. */
function clearBarberCache(token: string) {
  try { persistDisk.removeItem(barberCacheKey(token)); } catch { /* blocked */ }
}

/* ---- v1.0.38 offline queue (visit saves only) ---- */
let queue: OfflineQueue<ChairRequest> | null = null;
let draining: Promise<void> | null = null;
let queueTimer: number | undefined;
let queueWired = false;
const browserStore = () => { try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; } };
const queueKey = () => (mode?.kind === "barber" ? `bp.offline.b.${mode.token}` : mode?.kind === "owner" && uid ? `bp.offline.o.${uid}` : null);
function openQueue() {
  const key = queueKey();
  if (!key) { queue = null; return; }
  if (queue?.key !== key) queue = createQueue<ChairRequest>(browserStore(), key);
  wireQueue();
}
function publishQueue() { set({ queued: queue?.ids() ?? [] }); }
const STATUS_RANK: Record<string, number> = { requested: 0, accepted: 1, in_chair: 2, done: 3, declined: 3 };

/**
 * A save this phone has not heard back for yet stays on screen.
 * A poll that still has the haircut in the chair must not restart a timer this phone just finished.
 */
export function preferInflightRows(server: ChairRequest[], local: ChairRequest[], inflightIds: ReadonlySet<string>): ChairRequest[] {
  if (!inflightIds.size) return server;
  const mine = new Map(local.filter((b) => inflightIds.has(b.id)).map((b) => [b.id, b]));
  if (!mine.size) return server;
  const seen = new Set<string>();
  const merged = server.map((b) => {
    seen.add(b.id);
    const held = mine.get(b.id);
    if (!held) return b;
    return (STATUS_RANK[held.status] ?? 0) >= (STATUS_RANK[b.status] ?? 0) ? held : b;
  });
  for (const b of mine.values()) if (!seen.has(b.id)) merged.push(b);
  return merged.sort((a, b) => b.createdAt - a.createdAt);
}

/** Server rows, plus a customer this phone just started or finished that the server has not answered for yet. */
function keepInflight(rows: ChairRequest[]) {
  return preferInflightRows(rows, snap.bookings, new Set(inflight.keys()));
}
function withQueued(rows: ChairRequest[]) {
  const q = queue?.list() ?? [];
  if (!q.length) return rows;
  const mine = new Map(q.map((x) => [x.id, x.row]));
  return [...q.map((x) => x.row).filter((r) => !rows.some((b) => b.id === r.id)), ...rows.map((b) => mine.get(b.id) ?? b)].sort((a, b) => b.createdAt - a.createdAt);
}
const offline = () => typeof navigator !== "undefined" && navigator.onLine === false;
function enqueue(row: ChairRequest) {
  if (!queue) openQueue();
  if (!queue) return;
  queue.put(row);
  publishQueue();
}
/** Sends waiting saves in order (on "online", on focus, and every 20 s). One run at a time. */
export function syncOfflineQueue(): Promise<void> {
  if (!queue || !queue.size() || offline()) return Promise.resolve();
  if (draining) return draining;
  pending++;
  draining = drainQueue(queue, (row) => api(`${base()}/bookings/${encodeURIComponent(row.id)}`, { method: "PUT", body: JSON.stringify({ booking: row }) }), {
    onSent: (row, res) => {
      const saved = (res as { booking?: ChairRequest })?.booking;
      if (saved && !queue?.has(row.id)) set({ bookings: snap.bookings.map((b) => (b.id === row.id ? saved : b)) });
    },
    onRefused: (row, e) => refused(row, e as Error & { status?: number }),
  }).then(() => undefined, () => undefined).finally(() => { draining = null; pending--; writeEpoch++; publishQueue(); });
  publishQueue();
  return draining;
}
function wireQueue() {
  if (queueWired || typeof window === "undefined") return;
  queueWired = true;
  const kick = () => { void syncOfflineQueue(); };
  window.addEventListener("online", kick);
  window.addEventListener("focus", kick);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") kick(); });
  queueTimer = window.setInterval(kick, 20_000);
  void queueTimer;
}

/** Snapshot fields of a saved copy (without its rev/savedAt), with this phone's waiting saves on top. */
function snapOf(c: Cached): Pick<Snap, "shopId" | "chairId" | "shop" | "values" | "bookings"> {
  return { shopId: c.shopId, chairId: c.chairId, shop: c.shop, values: c.values, bookings: withQueued(c.bookings ?? []) };
}

function base() {
  return mode?.kind === "barber" ? `/api/barber/${mode.token}` : "/api/shop";
}

async function load(quiet = false) {
  if (!mode) return;
  const gen = ++loadGen;
  const requestedBarber = mode.kind === "barber" ? mode.token : null;
  if (!quiet) set({ loading: true, error: null, linkFailure: null });
  const stillThisLoad = () => gen === loadGen && requestedBarber === (mode?.kind === "barber" ? mode.token : null);
  try {
    const epoch = writeEpoch;
    const d = await api(`${base()}${liveRev > 0 ? `?rev=${liveRev}` : ""}`);
    // A slower response for a link the barber already left, or an older attempt, must not paint over the latest one.
    if (!mode || !stillThisLoad()) return;
    if (d?.unchanged) {
      if (typeof d.rev === "number" && d.rev > 0) liveRev = d.rev;
      const next = nextPollEvery(pollEvery, true);
      if (next !== pollEvery) { pollEvery = next; poll(); }
      if (!quiet) set({ synced: true, loading: false, error: null, linkFailure: null });
      else if (!snap.synced) set({ synced: true });
      return;
    }
    if (typeof d.rev === "number" && d.rev > 0) liveRev = d.rev;
    const next = nextPollEvery(pollEvery, false);
    if (next !== pollEvery) { pollEvery = next; poll(); }
    // Don't clobber unsaved local edits, or anything written while this request was in flight.
    if ((pending > 0 || epoch !== writeEpoch) && quiet) return;
    const data: Cached = { shopId: d.shopId, chairId: d.chairId ?? null, shop: d.shop, values: keepUnsaved(d.values ?? {}), bookings: d.bookings ?? [] };
    set({
      ready: true, synced: true, loading: false, error: null, linkFailure: null, mode: mode.kind,
      barberToken: mode.kind === "barber" ? mode.token : null,
      ...data, bookings: keepInflight(withQueued(data.bookings)),
    });
    const saved: Cached = { ...data, rev: typeof d.rev === "number" && d.rev > 0 ? d.rev : 0, savedAt: Date.now() };
    if (mode.kind === "owner" && uid) writeCache(uid, saved);
    if (mode.kind === "barber") writeBarberCache(mode.token, saved);
  } catch (e) {
    if (!stillThisLoad()) return;
    if (mode?.kind === "barber" && requestedBarber) {
      const decision = settleBarberLoad(e, {
        online: !offline(),
        hasCache: Boolean(readBarberCache(requestedBarber)?.shopId),
        hasShop: Boolean(snap.shopId),
      });
      // The server rejected the token. Drop the saved copy so a turned-off link cannot keep working offline.
      if (decision.action === "revoke") {
        clearBarberCache(requestedBarber);
        set({
          ready: true, loading: false, error: (e as Error).message || "This link was replaced or turned off.",
          linkFailure: "revoked", barberToken: requestedBarber, mode: "barber",
          shopId: null, chairId: null, shop: null, values: {}, bookings: [],
        });
        return;
      }
      // Timeout, offline, or a 5xx: reopen the last good copy. Do not call the link replaced.
      if (decision.action === "cache") {
        const cached = readBarberCache(requestedBarber);
        if (cached?.shopId) {
          set({ ready: true, loading: false, error: null, linkFailure: null, barberToken: requestedBarber, mode: "barber", ...snapOf(cached) });
          return;
        }
      }
      if (decision.action === "keep") {
        set({ ready: true, loading: false, error: null, linkFailure: null });
        return;
      }
      set({ ready: true, loading: false, error: (e as Error).message, linkFailure: decision.failure, barberToken: requestedBarber, mode: "barber" });
      return;
    }
    if (snap.shopId && isNetworkError(e)) set({ ready: true, loading: false, linkFailure: null });
    else set({ ready: true, loading: false, error: (e as Error).message });
  }
}

function watchVisibility() {
  if (visWired || typeof document === "undefined") return;
  visWired = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !mode) return;
    pollEvery = POLL_FAST_MS;
    poll();
    void load(true);
  });
}

function poll() {
  watchVisibility();
  window.clearInterval(pollTimer);
  pollTimer = window.setInterval(() => { if (document.visibilityState === "visible") void load(true); }, pollEvery);
}

/** Starts following the signed-in owner. Called by the shop shell. */
export function startCloud() {
  if (started || typeof window === "undefined") return;
  const fixture = readLocalOwnerFixture();
  if (fixture) {
    started = true;
    fixtureMode = true;
    applyLocalFixtureUser(fixture.shopId);
    mode = { kind: "owner" };
    uid = fixture.shopId;
    openQueue();
    const data: Cached = {
      shopId: fixture.shopId,
      chairId: fixture.chairId,
      shop: fixture.shop as CloudShop | null,
      values: fixture.values,
      bookings: (fixture.bookings as ChairRequest[]) ?? [],
    };
    set({ ...EMPTY, ...data, bookings: withQueued(data.bookings), queued: queue?.ids() ?? [], ready: true, synced: true, loading: false, error: null, mode: "owner" });
    return;
  }
  started = true;
  hydrateSession();
  const sync = () => {
    if (mode?.kind === "barber") return;
    const s = sessionSnapshot();
    // Still finishing a Google redirect: stay "not ready" so screens show skeletons, not the guest view.
    if (!s.ready || s.signingIn) return;
    const next = s.user?.uid ?? null;
    if (next === uid && snap.ready) return;
    if (next !== uid) { liveRev = 0; pollEvery = POLL_FAST_MS; dirty.clear(); }
    uid = next;
    setSwrScope(next);
    if (!next) { mode = null; window.clearInterval(pollTimer); dropCaches(); set({ ...EMPTY, ready: true }); return; }
    mode = { kind: "owner" };
    openQueue();
    dropCaches(next);
    const cached = readCache(next);
    if (cached) {
      // Fast launch: show the last saved copy now, refresh from the server in the background.
      // v1.0.51: a recent copy sends its revision, so an unchanged shop answers "unchanged" (1 read, not 300+).
      liveRev = savedRev(cached);
      set({ ...EMPTY, ...snapOf(cached), queued: queue?.ids() ?? [], ready: true, loading: false, mode: "owner" });
      restoreUnsaved();
      wireFlush();
      flushAllDirty();
      void syncOfflineQueue();
      void load(true).then(poll);
      return;
    }
    // New owner (e.g. just signed in): drop the guest snapshot so nothing empty flashes before their data loads.
    set({ ...EMPTY, ready: false, loading: true });
    restoreUnsaved();
    wireFlush();
    void load().then(() => { flushAllDirty(); poll(); });
  };
  // v1.0.51: the saved copy lives in IndexedDB; wait for it to load (a few ms; 1.5 s cap, then localStorage) before the
  // first read, so a relaunch still paints the last screen instead of a loader.
  if (persistHydrated()) { subscribeSession(sync); sync(); return; }
  void persistReady().then(() => { subscribeSession(sync); sync(); });
}

/** Opens the store for a barber's chair link. */
export function startBarberCloud(token: string) {
  // v1.0.51: saved copies load from IndexedDB first. Until then, show "opening" for this token (never another snapshot).
  if (!persistHydrated()) {
    if (!(mode?.kind === "barber" && mode.token === token)) {
      mode = { kind: "barber", token };
      started = true;
      liveRev = 0;
      set({ ...EMPTY, ready: false, loading: true, error: null, linkFailure: null, barberToken: token, mode: "barber" });
    }
    void persistReady().then(() => { if (mode?.kind === "barber" && mode.token === token) startBarberCloud(token); });
    return;
  }
  // Keep showing this token's open snapshot across a re-render. Any other snapshot (owner, or another link)
  // is not this barber: drop it before the screen can treat a missing chair as a turned-off link.
  const keep = mode?.kind === "barber" && mode.token === token && Boolean(snap.shopId);
  if (!keep) { liveRev = 0; pollEvery = POLL_FAST_MS; }
  mode = { kind: "barber", token };
  started = true;
  openQueue();
  if (!keep) {
    const cached = readBarberCache(token);
    if (cached?.shopId) {
      liveRev = savedRev(cached);
      set({ ...EMPTY, ...snapOf(cached), queued: queue?.ids() ?? [], ready: true, loading: true, error: null, linkFailure: null, barberToken: token, mode: "barber" });
    } else {
      set({ ...EMPTY, queued: queue?.ids() ?? [], ready: false, loading: true, error: null, linkFailure: null, barberToken: token, mode: "barber" });
    }
  }
  void syncOfflineQueue();
  void load(keep || Boolean(snap.shopId)).then(poll);
}

/**
 * Ask again for the token already on screen. One attempt at a time.
 * With no shop snapshot, the page shows "Opening your link" until this attempt settles.
 * A saved shop stays on screen while the check runs. A 404 still clears that copy.
 */
export function retryBarberCloud(): Promise<void> {
  if (mode?.kind !== "barber") return Promise.resolve();
  if (snap.loading) return Promise.resolve();
  const quiet = Boolean(snap.shopId);
  if (!quiet) set({ ready: false, loading: true, error: null, linkFailure: null, barberToken: mode.token, mode: "barber" });
  return load(quiet).then(() => undefined);
}

export function refreshCloud() { return load(true); }

async function track<T>(p: Promise<T>) {
  pending++;
  writeEpoch++;
  try { return await p; } catch (e) { set({ error: (e as Error).message }); throw e; } finally { pending--; }
}


/* ---- Reliable state saves (barber add / share link) ----
 * Every local state write is "dirty" until the server confirms it. While dirty, a poll or reload
 * keeps this phone's copy of that key (so a new barber or a new link token is never wiped by an
 * older server copy), the value is kept on this device so a closed tab can resend it, and a failed
 * save is retried. `flushCloudKey` lets a screen wait for the server before saying "Saved". */
const dirty = new Set<string>();
const sending = new Map<string, Promise<void>>();
let fixtureMode = false;
let retryTimer: number | undefined;
let flushWired = false;
const unsavedKey = () => (uid && mode?.kind === "owner" ? `bp.unsaved.${uid}` : null);

function rememberUnsaved() {
  const k = unsavedKey();
  if (!k) return;
  try {
    const out: Record<string, string> = {};
    for (const key of dirty) if (typeof snap.values[key] === "string") out[key] = snap.values[key] as string;
    if (Object.keys(out).length) window.localStorage.setItem(k, JSON.stringify(out));
    else window.localStorage.removeItem(k);
  } catch { /* blocked storage: the in-memory copy still protects this session */ }
}

/** Puts back state this device wrote but never got confirmed (tab closed or offline before the save landed). */
function restoreUnsaved() {
  const k = unsavedKey();
  if (!k) return;
  try {
    const raw = window.localStorage.getItem(k);
    if (!raw) return;
    const saved = JSON.parse(raw) as Record<string, unknown>;
    const values = { ...snap.values };
    let any = false;
    for (const [key, value] of Object.entries(saved)) {
      if (typeof value !== "string") continue;
      values[key] = value;
      dirty.add(key);
      any = true;
    }
    if (any) { writeEpoch++; set({ values }); }
  } catch { /* ignore a broken copy */ }
}

/** Server values, with this phone's not-yet-confirmed keys kept on top. */
function keepUnsaved(values: Record<string, string>) {
  if (!dirty.size) return values;
  const out = { ...values };
  for (const key of dirty) if (typeof snap.values[key] === "string") out[key] = snap.values[key] as string;
  return out;
}

function scheduleRetry() {
  if (retryTimer !== undefined || typeof window === "undefined") return;
  retryTimer = window.setTimeout(() => {
    retryTimer = undefined;
    if (offline()) { scheduleRetry(); return; }
    for (const key of dirty) if (!timers.has(key)) void sendState(key).catch(() => undefined);
  }, 5_000);
}

/** Sends the latest value of one key. One request per key at a time; a newer value is sent right after. */
function sendState(key: string): Promise<void> {
  if (fixtureMode || !mode) return Promise.resolve();
  const running = sending.get(key);
  if (running) return running.then(() => (dirty.has(key) && !timers.has(key) ? sendState(key) : undefined));
  if (!dirty.has(key)) return Promise.resolve();
  const value = snap.values[key];
  if (typeof value !== "string") { dirty.delete(key); rememberUnsaved(); return Promise.resolve(); }
  const run = track(api(`${base()}/state/${encodeURIComponent(key)}`, { method: "PUT", body: JSON.stringify({ value }) }))
    .then(() => {
      if (snap.values[key] === value && !timers.has(key)) { dirty.delete(key); rememberUnsaved(); }
    }, (e: unknown) => {
      scheduleRetry();
      throw e;
    })
    .finally(() => { sending.delete(key); });
  sending.set(key, run);
  return run.then(() => (dirty.has(key) && !timers.has(key) && !sending.has(key) ? sendState(key) : undefined));
}

/**
 * Saves one state key to the server now and resolves only when the server has confirmed it.
 * Rejects when the save fails (offline, refused), so the screen can say so and let the owner retry.
 */
export async function flushCloudKey(key: string): Promise<void> {
  if (fixtureMode || !mode) return;
  const t = timers.get(key);
  if (t !== undefined) { window.clearTimeout(t); timers.delete(key); pending--; }
  if (!dirty.has(key) && !sending.has(key)) return;
  await sendState(key);
  if (dirty.has(key)) await sendState(key);
  if (dirty.has(key)) throw new Error("Not saved yet");
}

function flushAllDirty() {
  for (const key of [...dirty]) {
    const t = timers.get(key);
    if (t !== undefined) { window.clearTimeout(t); timers.delete(key); pending--; }
    void sendState(key).catch(() => undefined);
  }
}

function wireFlush() {
  if (flushWired || typeof window === "undefined") return;
  flushWired = true;
  // Leaving or hiding the page: send waiting saves now instead of losing them inside the 400 ms debounce.
  window.addEventListener("pagehide", flushAllDirty);
  window.addEventListener("online", flushAllDirty);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushAllDirty(); });
}

const timers = new Map<string, number>();

/** localStorage-shaped access to the shop's saved state. */
export const cloudStorage = {
  getItem(key: string): string | null {
    return snap.values[key] ?? null;
  },
  setItem(key: string, value: string) {
    if (!mode) return;
    writeEpoch++;
    set({ values: { ...snap.values, [key]: value } });
    if (!fixtureMode) { dirty.add(key); rememberUnsaved(); }
    // One pending count per key: a re-edit inside the debounce window must not leak a count,
    // or polling stops forever and new online bookings never show up until a reload.
    const prev = timers.get(key);
    if (prev !== undefined) window.clearTimeout(prev);
    else pending++;
    timers.set(key, window.setTimeout(() => {
      timers.delete(key);
      pending--;
      void sendState(key).then(() => {
        if (key === "barbers.shop-profile" || key === "barbers.shop-menu") void load(true);
      }).catch(() => undefined);
    }, 400));
  },
  removeItem(key: string) { this.setItem(key, "null"); },
};

export function cloudBookings(): ChairRequest[] { return snap.bookings; }

/** One save in flight per booking; edits made meanwhile are coalesced and sent after it, in order. */
const inflight = new Map<string, { next: ChairRequest | null }>();

function sendBooking(row: ChairRequest) {
  const slot = { next: null as ChairRequest | null };
  inflight.set(row.id, slot);
  void track(api(`${base()}/bookings/${encodeURIComponent(row.id)}`, { method: "PUT", body: JSON.stringify({ booking: row }) }))
    .then((res: { booking?: ChairRequest }) => {
      // The server's copy wins (price filled in, out-of-order write refused, barber stamped).
      if (!slot.next && res?.booking) {
        const saved = res.booking;
        const local = snap.bookings.find((b) => b.id === saved.id);
        // A late answer for "in the chair" must not undo a finish this phone already saved.
        const next = local && (STATUS_RANK[local.status] ?? 0) > (STATUS_RANK[saved.status] ?? 0) ? local : saved;
        const has = snap.bookings.some((b) => b.id === next.id);
        set({ bookings: has ? snap.bookings.map((b) => (b.id === next.id ? next : b)) : [next, ...snap.bookings].sort((a, b) => b.createdAt - a.createdAt) });
      }
    })
    .catch((e: Error & { status?: number }) => {
      // v1.0.38: no network: keep it on this phone (latest copy) and send it later, in order.
      if (isNetworkError(e)) { enqueue(slot.next ?? row); slot.next = null; set({ error: null }); return; }
      refused(row, e);
      if (e.status === 402 || e.status === 404) slot.next = null;
    })
    .finally(() => {
      inflight.delete(row.id);
      if (slot.next) { if (queue?.has(row.id) || offline()) { enqueue(slot.next); void syncOfflineQueue(); } else sendBooking(slot.next); }
    });
}

/** The server refused a save (not a network problem): undo it here and tell the screen. */
function refused(row: ChairRequest, e: Error & { status?: number }) {
      // Over the Partner walk-in limit: take the optimistic row back out and tell the screen.
      if (e.status === 402) {
        set({ bookings: snap.bookings.filter((b) => b.id !== row.id) });
        if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("barbers-walkin-limit", { detail: e.message }));
      }
      // Barber link: the server only lets a barber work their own visits. If another barber took this one first,
      // drop it here and let the screen say so; the next poll shows the server's view.
      if (e.status === 404 && mode?.kind === "barber" && !row.id.startsWith("wk-")) {
        set({ bookings: snap.bookings.filter((b) => b.id !== row.id) });
        if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("barbers-booking-gone", { detail: "Another barber already has this customer." }));
      }
}

export function saveBooking(row: ChairRequest) {
  if (!mode) return;
  const rest = snap.bookings.filter((b) => b.id !== row.id);
  writeEpoch++;
  set({ bookings: [row, ...rest].sort((a, b) => b.createdAt - a.createdAt) });
  const busy = inflight.get(row.id);
  if (busy) { busy.next = row; return; }
  // v1.0.38: offline, or older saves still waiting: queue it behind them so the server gets them in order.
  if (!queue) openQueue();
  if (offline() || (queue?.size() ?? 0) > 0) { enqueue(row); void syncOfflineQueue(); return; }
  sendBooking(row);
}

export type BookingSaveResult = { ok: true; queued: boolean } | { ok: false; message: string };

/**
 * Saves a visit like saveBooking, and waits for the server's answer so the screen can confirm it or say why it
 * failed (e.g. the Partner walk-in limit). Offline, or while older saves are still waiting, the save is queued on
 * this phone and reported as saved (queued: true).
 */
export async function saveBookingConfirmed(row: ChairRequest): Promise<BookingSaveResult> {
  if (!mode) return { ok: false, message: "You're not signed in." };
  const waiting = offline() || (queue?.size() ?? 0) > 0 || Boolean(inflight.get(row.id));
  saveBooking(row);
  if (waiting) return { ok: true, queued: true };
  try {
    await api(`${base()}/bookings/${encodeURIComponent(row.id)}`, { method: "PUT", body: JSON.stringify({ booking: row }) });
    return { ok: true, queued: false };
  } catch (e) {
    const err = e as Error & { status?: number };
    // saveBooking's own send already queued it on this phone.
    if (isNetworkError(err)) return { ok: true, queued: true };
    refused(row, err);
    if (err.status !== 402) set({ bookings: snap.bookings.filter((b) => b.id !== row.id) });
    return { ok: false, message: err.message || "The server refused the save." };
  }
}

/** Barber link: the barber sets their own name. */
export async function saveBarberName(name: string) {
  if (mode?.kind !== "barber") return;
  await track(api(`${base()}/name`, { method: "PUT", body: JSON.stringify({ name }) }));
  await load(true);
}

/** Barber link (v1.0.27): the barber saves their own name, photo, mobile and email. */
export async function saveBarberSelf(patch: { barberName?: string; photoUrl?: string; phone?: string; email?: string; locationId?: string }) {
  if (mode?.kind !== "barber") return;
  await track(api(`${base()}/profile`, { method: "PATCH", body: JSON.stringify(patch) }));
  await load(true);
}

export function removeBooking(id: string) {
  if (!mode) return;
  set({ bookings: snap.bookings.filter((b) => b.id !== id) });
  patchPrefix("sales:", (v) => {
    const s = v as { rows?: { id: string }[] };
    if (!s?.rows) return v;
    return { ...s, rows: s.rows.filter((r) => r.id !== id) };
  });
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("barbers-drop-sale", { detail: id }));
  if (mode.kind === "owner") void track(api(`/api/shop/bookings/${encodeURIComponent(id)}`, { method: "DELETE" })).catch(() => undefined);
}

function subscribe(cb: () => void) { listeners.add(cb); return () => listeners.delete(cb); }

export function useCloud() {
  return useSyncExternalStore(subscribe, () => snap, () => EMPTY);
}

export function cloudSnapshot() { return snap; }
