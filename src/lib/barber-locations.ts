/** Where a barber link counts work. The current place, plus places this same link has left. */

const HOME = "home";

export const placeId = (locationId?: string | null) => locationId || HOME;

/** Current location first, then places this link left, without duplicates. */
export function linkLocationIds(chair: { locationId?: string | null; priorLocationIds?: unknown } | null | undefined, fallback?: string): string[] {
  const cur = placeId(chair?.locationId ?? fallback);
  const prior = Array.isArray(chair?.priorLocationIds) ? chair.priorLocationIds : [];
  const out: string[] = [];
  for (const id of [cur, ...prior]) {
    if (typeof id !== "string" || !id || out.includes(id)) continue;
    out.push(id);
  }
  return out.length ? out : [cur];
}

/** A visit counts on this link when it was worked at the link's current place or a place this link left. */
export function visitOnLink(locationId: string | undefined, chair: { locationId?: string | null; priorLocationIds?: unknown } | null | undefined, fallback?: string) {
  return linkLocationIds(chair, fallback).includes(placeId(locationId));
}

/**
 * Remember the place a link just left. The place they moved to is not a prior.
 * Capped so the chair record stays small.
 */
export function rememberLeftLocation(prior: unknown, from: string, to: string): string[] {
  const next = placeId(to);
  const list = Array.isArray(prior) ? prior : [];
  const out: string[] = [];
  for (const id of [placeId(from), ...list]) {
    if (typeof id !== "string" || !id || id === next || out.includes(id)) continue;
    out.push(id);
    if (out.length >= 12) break;
  }
  return out;
}
