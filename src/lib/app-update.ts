/**
 * Deployed-build detection for the "Update Barbers PH" page.
 * Compare the running NEXT_PUBLIC build id with GET /api/version (cheap, uncached, no Firestore).
 * Pure helpers so compare / dismiss / gap rules can be unit tested.
 */

export const DISMISS_KEY = "bp.update.skip";
export const CHECK_INTERVAL_MS = 3 * 60 * 1000;
export const MIN_CHECK_GAP_MS = 10 * 1000;
export const VERSION_PATH = "/api/version";

/** A usable build id, or null when the value is missing, blank, or the local "dev" placeholder. */
export function knownBuildId(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  if (!id || id === "dev") return null;
  return id;
}

/** Build id from a `/api/version` JSON body, or null. */
export function buildIdFromVersionPayload(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const build = (data as { build?: unknown }).build;
  return knownBuildId(typeof build === "string" ? build : null);
}

/**
 * True when the deployed build differs from the running one and Skip has not
 * hidden this deployed build for the rest of the session.
 * Unknown values never prompt.
 */
export function shouldPromptUpdate(running: string | null, deployed: string | null, dismissed: string | null): boolean {
  const current = knownBuildId(running);
  const next = knownBuildId(deployed);
  if (!current || !next) return false;
  if (current === next) return false;
  return dismissed !== next;
}

/** True when enough time has passed since the last check (minimum 10 s gap). */
export function canCheckNow(lastCheckAt: number, now: number, minGapMs = MIN_CHECK_GAP_MS): boolean {
  if (!lastCheckAt) return true;
  return now - lastCheckAt >= minGapMs;
}

export function versionCheckUrl(now: number): string {
  return `${VERSION_PATH}?_v=${now}`;
}

export function readDismissedBuild(storage: { getItem: (k: string) => string | null } | null | undefined): string | null {
  if (!storage) return null;
  try {
    return knownBuildId(storage.getItem(DISMISS_KEY));
  } catch {
    return null;
  }
}

export function writeDismissedBuild(storage: { setItem: (k: string, v: string) => void } | null | undefined, build: string): void {
  const id = knownBuildId(build);
  if (!storage || !id) return;
  try {
    storage.setItem(DISMISS_KEY, id);
  } catch {
    /* storage blocked: the page can still close for this view */
  }
}

/** Ask a waiting service worker to take over, then reload so the new build is on screen. */
export async function applyAppUpdate(): Promise<void> {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
    const waiting = reg?.waiting;
    if (waiting) waiting.postMessage("SKIP_WAITING");
  } catch {
    /* reload anyway */
  }
  window.location.reload();
}
