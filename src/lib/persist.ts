/**
 * v1.0.51: where the app keeps its saved screens on this device (owner snapshot, barber link snapshot, swr copies).
 * IndexedDB first: no ~5 MB localStorage cap, so a busy shop's saved Profit / Sales / Records copy is not silently
 * dropped. localStorage is the fallback when IndexedDB is missing, blocked or slow to open (private mode, old WebViews).
 *
 * Reads stay synchronous: the IndexedDB copy is loaded once into memory (`persistReady()`, started on import in the
 * browser). Writes update memory at once and IndexedDB in the background. Older copies saved in localStorage are moved
 * into IndexedDB on the first start, then removed from localStorage to free its quota.
 */
export interface Disk { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void; key(i: number): string | null; readonly length: number }

/** Keys this module owns (moved to IndexedDB). Anything else (session hint, offline queue) stays in localStorage. */
export const PERSIST_PREFIXES = ["bp.swr.", "bp.cloud.", "bp.barber."];
const ours = (k: string) => PERSIST_PREFIXES.some((p) => k.startsWith(p));
const DB_NAME = "bp-cache";
const STORE = "kv";
const OPEN_MS = 1500;

type Mode = "pending" | "idb" | "local";
let mode: Mode = "pending";
let ready: Promise<void> | null = null;
let db: IDBDatabase | null = null;
const mirror = new Map<string, string>();

/** Tests only: a fake IndexedDB factory (or null for "no IndexedDB") and a fake localStorage. */
let idbOverride: IDBFactory | null | undefined;
let localOverride: Storage | null | undefined;
export function _setPersistEnv(env: { idb?: IDBFactory | null; local?: Storage | null }) {
  idbOverride = env.idb; localOverride = env.local; mode = "pending"; ready = null; db = null; mirror.clear();
}

function local(): Storage | null {
  if (localOverride !== undefined) return localOverride;
  try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; }
}
function factory(): IDBFactory | null {
  if (idbOverride !== undefined) return idbOverride;
  try { return typeof indexedDB !== "undefined" ? indexedDB : null; } catch { return null; }
}
function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((res, rej) => { const t = setTimeout(() => rej(new Error("timeout")), ms); p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); }); });
}
function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
function done(tx: IDBTransaction): Promise<void> {
  return new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
}
function open(f: IDBFactory): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = f.open(DB_NAME, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error("blocked"));
  });
}

async function hydrate() {
  const f = factory();
  if (!f) { mode = "local"; return; }
  try {
    const d = await within(open(f), OPEN_MS);
    const tx = d.transaction(STORE, "readonly");
    const store = tx.objectStore(STORE);
    const [keys, values] = await within(Promise.all([req(store.getAllKeys()), req(store.getAll())]), 4000);
    keys.forEach((k, i) => { if (typeof k === "string" && typeof values[i] === "string") mirror.set(k, values[i] as string); });
    // Move older localStorage copies across (the IndexedDB copy wins when both exist), then free localStorage.
    const ls = local();
    const legacy: [string, string][] = [];
    if (ls) for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k && ours(k)) { const v = ls.getItem(k); if (v != null) legacy.push([k, v]); } }
    if (legacy.length) {
      const w = d.transaction(STORE, "readwrite");
      for (const [k, v] of legacy) if (!mirror.has(k)) { mirror.set(k, v); w.objectStore(STORE).put(v, k); }
      await done(w);
      for (const [k] of legacy) { try { ls!.removeItem(k); } catch { /* blocked */ } }
    }
    db = d; mode = "idb";
  } catch {
    mirror.clear(); db = null; mode = "local";
  }
}

/** Resolves once saved copies can be read (IndexedDB loaded, or the localStorage fallback chosen). Never rejects. */
export function persistReady(): Promise<void> {
  if (!ready) ready = hydrate().catch(() => { mode = "local"; });
  return ready;
}
export function persistHydrated() { return mode !== "pending"; }
export function persistMode() { return mode; }

function write(k: string, v: string | null) {
  const d = db;
  if (!d) return;
  try {
    const tx = d.transaction(STORE, "readwrite");
    if (v == null) tx.objectStore(STORE).delete(k); else tx.objectStore(STORE).put(v, k);
    // IndexedDB refused (quota, closed): keep it in localStorage instead so the next start still has it.
    done(tx).catch(() => { if (v != null) { try { local()?.setItem(k, v); } catch { /* full */ } } });
  } catch { if (v != null) { try { local()?.setItem(k, v); } catch { /* full */ } } }
}

/** localStorage-shaped access. Owned keys use IndexedDB once loaded; everything else (and the fallback) uses localStorage. */
export const persistDisk: Disk = {
  getItem(k) {
    if (mode === "idb" && ours(k)) { const v = mirror.get(k); if (v !== undefined) return v; }
    try { return local()?.getItem(k) ?? null; } catch { return null; }
  },
  setItem(k, v) {
    if (mode === "idb" && ours(k)) {
      mirror.set(k, v);
      write(k, v);
      try { local()?.removeItem(k); } catch { /* blocked */ }
      return;
    }
    try { local()?.setItem(k, v); } catch { /* full or blocked: memory only */ }
  },
  removeItem(k) {
    if (mirror.delete(k)) write(k, null);
    try { local()?.removeItem(k); } catch { /* blocked */ }
  },
  key(i) { return keys()[i] ?? null; },
  get length() { return keys().length; },
};

/** Owned IndexedDB keys plus localStorage keys. Rebuilt per call (a few dozen keys; callers loop rarely). */
function keys(): string[] {
  const out = new Set<string>(mode === "idb" ? mirror.keys() : []);
  const ls = local();
  try { if (ls) for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k) out.add(k); } } catch { /* blocked */ }
  return [...out];
}

// Start loading as soon as the app code runs, so the first screen can show the saved copy.
if (typeof window !== "undefined") void persistReady();
