"use client";
import { cloudStorage } from "@/lib/cloud";

import { useEffect, useState } from "react";
import { HOME_LOCATION_ID, useShopLocations } from "@/lib/shop-locations";

/**
 * Owner Seats page: one card per physical seat. Seats are separate from the barber list
 * ("barbers.shop-chairs", where each record is a barber with its own link), so adding or deleting a
 * seat never touches a barber, a barber link or sales history. A seat only points at a barber by id.
 */
export interface OwnerSeat {
  id: string;
  /** Seat number within its location (Seat 1, Seat 2, …). */
  number: number;
  /** Custom name. Missing = "Seat N". */
  name?: string;
  notes?: string;
  /** Shop this seat belongs to. Missing means the first shop. */
  locationId?: string;
  /** Assigned barber: the id of a record in "barbers.shop-chairs". Missing = no barber assigned. */
  barberId?: string;
  /** True while the owner has marked a customer in this seat. */
  hasCustomer: boolean;
  /** When the current customer was seated. */
  seatedAt?: number;
  createdAt: number;
}

export const OWNER_SEATS_KEY = "barbers.owner-seats";
const EVENT = "barbers-owner-seats";

export function seatLocation(seat: Pick<OwnerSeat, "locationId">) {
  return seat.locationId || HOME_LOCATION_ID;
}

export function seatName(seat: Pick<OwnerSeat, "name" | "number">) {
  return seat.name?.trim() || `Seat ${seat.number}`;
}

export function normalizeSeats(raw: unknown): OwnerSeat[] {
  try {
    const stored = typeof raw === "string" ? JSON.parse(raw) as unknown : raw;
    // Older shops saved only the array. Newer saves also keep which locations were initialized.
    const parsed = stored && typeof stored === "object" && !Array.isArray(stored)
      ? (stored as { seats?: unknown }).seats : stored;
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: OwnerSeat[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const row = item as Partial<OwnerSeat>;
      if (typeof row.id !== "string" || !row.id || seen.has(row.id)) continue;
      seen.add(row.id);
      const seat: OwnerSeat = {
        id: row.id,
        number: typeof row.number === "number" && Number.isFinite(row.number) && row.number > 0 ? Math.floor(row.number) : out.length + 1,
        hasCustomer: row.hasCustomer === true,
        createdAt: typeof row.createdAt === "number" ? row.createdAt : 0,
      };
      if (typeof row.name === "string" && row.name.trim()) seat.name = row.name.trim().slice(0, 40);
      if (typeof row.notes === "string" && row.notes.trim()) seat.notes = row.notes.trim().slice(0, 300);
      if (typeof row.locationId === "string" && row.locationId) seat.locationId = row.locationId;
      if (typeof row.barberId === "string" && row.barberId) seat.barberId = row.barberId;
      if (seat.hasCustomer && typeof row.seatedAt === "number") seat.seatedAt = row.seatedAt;
      out.push(seat);
    }
    return out.sort((a, b) => a.number - b.number);
  } catch {
    return [];
  }
}

function readSeats(): OwnerSeat[] {
  try {
    return normalizeSeats(cloudStorage.getItem(OWNER_SEATS_KEY));
  } catch {
    return [];
  }
}

function readSeededLocations(raw = cloudStorage.getItem(OWNER_SEATS_KEY)): string[] {
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
  const ids = (parsed as { seededLocationIds?: unknown }).seededLocationIds;
  return Array.isArray(ids) ? [...new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0))] : [];
}

function writeSeats(next: OwnerSeat[], mark: string[] = []) {
  let previous: string[] = [];
  try { previous = readSeededLocations(); } catch { /* keep manual editing behavior for unreadable legacy data */ }
  const seededLocationIds = [...new Set([...previous, ...mark])];
  cloudStorage.setItem(OWNER_SEATS_KEY, JSON.stringify(seededLocationIds.length ? { seats: next, seededLocationIds } : next));
  window.dispatchEvent(new Event(EVENT));
}

/** Initialize one location once, only after both saved seats and barbers have loaded. */
export function seedSeatsForLocation(
  locationId: string,
  barbers: readonly { id: string; number: number; locationId?: string }[],
  loaded: boolean,
): boolean {
  if (!loaded || !locationId) return false;
  const raw = cloudStorage.getItem(OWNER_SEATS_KEY);
  let seeded: string[];
  try {
    seeded = readSeededLocations(raw);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      const valid = parsed === null || Array.isArray(parsed)
        || (typeof parsed === "object" && parsed !== null && Array.isArray((parsed as { seats?: unknown }).seats));
      if (!valid) return false;
    }
  } catch {
    return false;
  }
  if (seeded.includes(locationId)) return false;
  const cur = normalizeSeats(raw);
  if (cur.some((s) => seatLocation(s) === locationId)) {
    // Preserve a location the owner already set up before automatic seeding existed.
    writeSeats(cur, [locationId]);
    return false;
  }
  const seen = new Set<string>();
  const local = [...barbers].sort((a, b) => a.number - b.number).filter((b) => {
    if (!b.id || (b.locationId || HOME_LOCATION_ID) !== locationId || seen.has(b.id)) return false;
    seen.add(b.id);
    return true;
  });
  // A location without barbers can still initialize when its first barber is added later.
  if (local.length === 0) return false;
  const now = Date.now();
  const ids = new Set(cur.map((s) => s.id));
  const created: OwnerSeat[] = local.map((b, i) => {
    const stable = "seat-seed-" + encodeURIComponent(locationId) + "-" + encodeURIComponent(b.id);
    return {
      id: ids.has(stable) ? newId() : stable,
      number: i + 1,
      locationId,
      barberId: b.id,
      hasCustomer: false,
      createdAt: now,
    };
  });
  writeSeats([...cur, ...created], [locationId]);
  return true;
}

function newId() {
  return `seat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Adds a seat at one shop, numbered after the highest seat there. Returns the new seat. */
export function addSeat(locationId = HOME_LOCATION_ID): OwnerSeat {
  const cur = readSeats();
  const number = cur.filter((s) => seatLocation(s) === locationId).reduce((max, s) => Math.max(max, s.number), 0) + 1;
  const seat: OwnerSeat = { id: newId(), number, locationId, hasCustomer: false, createdAt: Date.now() };
  writeSeats([...cur, seat], [locationId]);
  return seat;
}

/** Removes one seat. Barbers are not affected. */
export function deleteSeat(id: string) {
  const cur = readSeats();
  const seat = cur.find((s) => s.id === id);
  if (!seat) return;
  writeSeats(cur.filter((s) => s.id !== id), [seatLocation(seat)]);
}

/** Marks a customer in the seat, or clears it. */
export function setSeatCustomer(id: string, hasCustomer: boolean, at = Date.now()) {
  const cur = readSeats();
  if (!cur.some((s) => s.id === id)) return;
  writeSeats(cur.map((s) => {
    if (s.id !== id) return s;
    const next: OwnerSeat = { ...s, hasCustomer };
    if (hasCustomer) next.seatedAt = at; else delete next.seatedAt;
    return next;
  }));
}

export interface SeatEdit {
  name: string;
  barberId: string;
  notes: string;
  /** Only set when the owner changed the active switch in the sheet. */
  hasCustomer?: boolean;
}

/** Saves the Edit Seat sheet. A barber sits on one seat: any other seat holding them is cleared. */
export function editSeat(id: string, edit: SeatEdit) {
  const cur = readSeats();
  if (!cur.some((s) => s.id === id)) return;
  writeSeats(cur.map((s) => {
    const next = { ...s };
    if (s.id === id) {
      const name = edit.name.trim().slice(0, 40);
      const notes = edit.notes.trim().slice(0, 300);
      if (name && name !== `Seat ${s.number}`) next.name = name; else delete next.name;
      if (notes) next.notes = notes; else delete next.notes;
      if (edit.barberId) next.barberId = edit.barberId; else delete next.barberId;
      if (edit.hasCustomer !== undefined && edit.hasCustomer !== s.hasCustomer) {
        next.hasCustomer = edit.hasCustomer;
        if (edit.hasCustomer) next.seatedAt = Date.now(); else delete next.seatedAt;
      }
    } else if (edit.barberId && s.barberId === edit.barberId) {
      delete next.barberId;
    }
    return next;
  }), [seatLocation(cur.find((s) => s.id === id) ?? { locationId: HOME_LOCATION_ID })]);
}

/**
 * A barber moved from one branch to another (moved in Edit barber, or "Assign instead" on a duplicate name).
 * Old branch: their seat there is cleaned up so it isn't left assigned to a barber who no longer works there.
 * An empty auto-created seat for that barber is removed; any other seat just loses the assignment (a seat with a
 * customer keeps the customer). New branch: when that branch's seats were already set up (auto-seeded or added by
 * the owner), the barber gets a seat there: an empty unassigned seat if there is one, otherwise a new seat.
 * A branch that hasn't been set up yet is left alone; its first open seeds one seat per barber.
 */
export function moveBarberSeats(chairId: string, fromLocationId: string, toLocationId: string) {
  if (!chairId || fromLocationId === toLocationId) return;
  const raw = cloudStorage.getItem(OWNER_SEATS_KEY);
  if (!raw) return;
  let seeded: string[] = [];
  try { seeded = readSeededLocations(raw); } catch { return; }
  const cur = normalizeSeats(raw);
  if (!cur.length && !seeded.length) return;
  let changed = false;
  const next: OwnerSeat[] = [];
  for (const seat of cur) {
    if (seat.barberId === chairId && seatLocation(seat) === fromLocationId) {
      changed = true;
      const seededForBarber = seat.id.startsWith("seat-seed-" + encodeURIComponent(fromLocationId) + "-");
      if (!seat.hasCustomer && seededForBarber) continue;
      const kept = { ...seat };
      delete kept.barberId;
      next.push(kept);
      continue;
    }
    next.push(seat);
  }
  const targetSetUp = seeded.includes(toLocationId) || next.some((s) => seatLocation(s) === toLocationId);
  if (targetSetUp && !next.some((s) => s.barberId === chairId && seatLocation(s) === toLocationId)) {
    const free = next.find((s) => seatLocation(s) === toLocationId && !s.barberId && !s.hasCustomer);
    if (free) {
      next[next.indexOf(free)] = { ...free, barberId: chairId };
    } else {
      const number = next.filter((s) => seatLocation(s) === toLocationId).reduce((max, s) => Math.max(max, s.number), 0) + 1;
      next.push({ id: newId(), number, locationId: toLocationId, barberId: chairId, hasCustomer: false, createdAt: Date.now() });
    }
    changed = true;
  }
  if (changed) writeSeats(next.sort((a, b) => a.number - b.number));
}

export function useOwnerSeats() {
  const loc = useShopLocations();
  const [seats, setSeats] = useState<OwnerSeat[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const pull = () => setSeats(readSeats());
    pull();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial sync from the shared client store; later updates arrive via the subscribed events
    setReady(true);
    window.addEventListener(EVENT, pull);
    // cloud.ts re-dispatches "barbers-chairs" whenever fresh server data arrives (polls), so seats follow other devices.
    window.addEventListener("barbers-chairs", pull);
    window.addEventListener("storage", pull);
    return () => {
      window.removeEventListener(EVENT, pull);
      window.removeEventListener("barbers-chairs", pull);
      window.removeEventListener("storage", pull);
    };
  }, []);
  return { seats, ready: ready && loc.ready };
}
