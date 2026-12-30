/**
 * Duplicate barber names. One barber per person across every branch of a shop: a name typed again
 * (any case, extra spaces) is the same barber, who should be assigned to the branch instead of added twice.
 * Pure helpers (no "use client") so the server save guard and the app share the same rule.
 */

export interface NamedChair {
  id: string;
  label?: unknown;
  barberName?: unknown;
  locationId?: unknown;
  active?: unknown;
}

/** Trims, lowercases and collapses inner spaces: "Welfred  Celestino" and "WELFRED CELESTINO" both become "welfred celestino". */
export function normalizeBarberName(name: string): string {
  return String(name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

const clean = (v: unknown) => (typeof v === "string" ? normalizeBarberName(v) : "");

/** The names a barber answers to: the typed name, plus the seat label when it differs (renamed labels still match). */
export function barberNameKeys(chair: Pick<NamedChair, "label" | "barberName">): string[] {
  const out: string[] = [];
  for (const key of [clean(chair.barberName), clean(chair.label)]) if (key && !out.includes(key)) out.push(key);
  return out;
}

export const chairPlace = (chair: Pick<NamedChair, "locationId">) => (typeof chair.locationId === "string" && chair.locationId ? chair.locationId : "home");

/**
 * The existing barber with this name anywhere in the shop, or null. When the name is already used in
 * `preferLocationId`, that barber is returned first (so the sheet says "already in this branch").
 */
export function findDuplicateBarber<T extends NamedChair>(chairs: readonly T[], name: string, excludeChairId?: string, preferLocationId?: string): T | null {
  const key = normalizeBarberName(name);
  if (!key) return null;
  const matches = chairs.filter((c) => c && typeof c.id === "string" && c.id !== excludeChairId && barberNameKeys(c).includes(key));
  if (!matches.length) return null;
  if (preferLocationId) {
    const here = matches.find((c) => chairPlace(c) === preferLocationId);
    if (here) return here;
  }
  return matches.find((c) => c.active !== false) ?? matches[0]!;
}

function parseList(raw: unknown): NamedChair[] {
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) as unknown : raw;
    return Array.isArray(parsed) ? parsed.filter((c): c is NamedChair => Boolean(c) && typeof c === "object" && typeof (c as NamedChair).id === "string") : [];
  } catch {
    return [];
  }
}

/** How many barber records repeat a name another record already uses (0 = every name is unique). */
export function duplicateNameExcess(chairs: readonly NamedChair[]): number {
  // Union chairs that share any name key, so a label that differs from the name still links the records.
  const parent = chairs.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const owner = new Map<string, number>();
  chairs.forEach((c, i) => {
    for (const key of barberNameKeys(c)) {
      const first = owner.get(key);
      if (first === undefined) owner.set(key, i);
      else parent[find(i)] = find(first);
    }
  });
  const sizes = new Map<number, number>();
  chairs.forEach((_, i) => { const root = find(i); sizes.set(root, (sizes.get(root) ?? 0) + 1); });
  let excess = 0;
  for (const size of sizes.values()) excess += size - 1;
  return excess;
}

export const DUPLICATE_BARBER_MESSAGE = "A barber with this name already exists. Assign them to this branch instead.";

/**
 * Server guard for saving the barbers list. Shops that already have duplicate names (legacy data) can still
 * edit, move or remove barbers; only a save that adds a new duplicate name is refused.
 */
export function addsDuplicateBarberName(prevRaw: unknown, nextRaw: unknown): boolean {
  return duplicateNameExcess(parseList(nextRaw)) > duplicateNameExcess(parseList(prevRaw));
}
