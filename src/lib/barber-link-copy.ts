/**
 * The text placed on the clipboard for a barber link: the absolute URL and nothing else.
 * Call `writeBarberLinkUrl` from the tap handler itself, before any await, so iOS still
 * treats it as a user gesture. The promise may settle later; the call must not.
 */
export function barberLinkUrl(origin: string, path: string): string {
  const base = origin.trim().replace(/\/+$/, "");
  const token = cleanBarberToken(path.trim().replace(/^\/?b\//, "").split(/[?#]/)[0] ?? "");
  return `${base}/b/${token}`;
}

/** True when the clipboard string is a single absolute URL with no extra characters. */
export function isUrlOnly(value: string): boolean {
  return /^https?:\/\/\S+$/.test(value);
}

export function writeBarberLinkUrl(url: string): Promise<boolean> {
  if (!isUrlOnly(url) || !isCleanBarberUrl(url)) return Promise.resolve(false);
  const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
  const write = clipboard?.writeText;
  if (!write) return Promise.resolve(false);
  try {
    return Promise.resolve(write.call(clipboard, url)).then(() => true, () => false);
  } catch {
    return Promise.resolve(false);
  }
}

/**
 * A barber link token as the server stores it. Messaging apps and copy/paste sometimes glue
 * punctuation, spaces or words onto the end of a link ("…/b/abc123xyz456." or "…/b/abc123xyz456 Thanks").
 * Keep the leading token and drop whatever follows a character a token can't contain.
 */
export function cleanBarberToken(raw: string): string {
  let t = String(raw ?? "");
  try { t = decodeURIComponent(t); } catch { /* keep as is */ }
  t = t.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  const m = /^([A-Za-z0-9_-]{8,40})(?=$|[^A-Za-z0-9_-])/.exec(t);
  return m ? (m[1] as string).toLowerCase() : t;
}

/** True for one absolute barber link: scheme, host, /b/<token>, nothing else. */
export function isCleanBarberUrl(value: string): boolean {
  return /^https?:\/\/[^\s/?#]+\/b\/[a-z0-9_-]{8,40}$/.test(value);
}

/**
 * What the phone share sheet gets: the URL alone in `url`, never repeated in `text` or `title`,
 * so no app can paste "name + link" or the link twice.
 */
export function barberShareData(url: string): { url: string } | null {
  return isCleanBarberUrl(url) ? { url } : null;
}
