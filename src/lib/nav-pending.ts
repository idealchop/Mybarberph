/** Shared client navigation pending state (v1.0.58). Cleared when the path changes or after 6 s. */

export const NAV_PENDING_TIMEOUT_MS = 6000;

export const MAIN_TAB_PATHS = ["/home", "/queue", "/moments", "/settings"] as const;

let pending: string | null = null;
let timeoutId: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

/** Path + query, no hash. */
export function navTarget(href: string): string {
  try {
    const u = href.startsWith("http://") || href.startsWith("https://")
      ? new URL(href)
      : new URL(href, "http://local.invalid");
    return `${u.pathname}${u.search}`;
  } catch {
    return href.split("#")[0] || href;
  }
}

export function navPathname(href: string): string {
  return navTarget(href).split("?")[0] || "/";
}

/** Same path counts as the current route, including query-only changes on that page. */
export function isCurrentNavRoute(href: string, current: string): boolean {
  return navPathname(href) === navPathname(current);
}

export function startNavPending(href: string, current: string): boolean {
  if (!href || isCurrentNavRoute(href, current)) return false;
  pending = navPathname(href);
  if (timeoutId) clearTimeout(timeoutId);
  timeoutId = setTimeout(() => {
    pending = null;
    timeoutId = undefined;
    emit();
  }, NAV_PENDING_TIMEOUT_MS);
  emit();
  return true;
}

export function clearNavPending() {
  if (pending === null && timeoutId === undefined) return;
  pending = null;
  if (timeoutId) {
    clearTimeout(timeoutId);
    timeoutId = undefined;
  }
  emit();
}

export function getNavPending() {
  return pending;
}

export function subscribeNavPending(cb: () => void) {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

export function navPendingMatches(href: string | undefined, pendingPath: string | null) {
  if (!href || !pendingPath) return false;
  const path = navPathname(href);
  if (path === pendingPath) return true;
  if (path !== "/" && pendingPath.startsWith(`${path}/`)) return true;
  if (pendingPath !== "/" && path.startsWith(`${pendingPath}/`)) return true;
  return false;
}

export function pendingNavKey(pendingPath: string | null): string | undefined {
  if (!pendingPath) return undefined;
  if (pendingPath === "/home" || pendingPath === "/") return "home";
  if (pendingPath === "/queue" || pendingPath.startsWith("/queue/")) return "queue";
  if (pendingPath === "/moments" || pendingPath.startsWith("/moments/")) return "moments";
  return undefined;
}

export function _resetNavPending() {
  pending = null;
  if (timeoutId) {
    clearTimeout(timeoutId);
    timeoutId = undefined;
  }
}
