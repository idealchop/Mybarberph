/**
 * "Added <name>." travels from Edit shop (where a barber is added) back to Manage locations,
 * so the owner sees the confirmation next to the new barber's "New" badge.
 */
const KEY = "bp.barberAdded";

export function rememberAddedBarber(name: string) {
  try { sessionStorage.setItem(KEY, name); } catch { /* blocked */ }
}

/** Reads and clears the pending "Added <name>." note. */
export function takeAddedBarber(): string {
  try {
    const name = sessionStorage.getItem(KEY) ?? "";
    if (name) sessionStorage.removeItem(KEY);
    return name;
  } catch {
    return "";
  }
}
