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
    const parsed = typeof raw === "string" ? JSON.parse(raw) as unknown : raw;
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

function writeSeats(next: OwnerSeat[]) {
  cloudStorage.setItem(OWNER_SEATS_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event(EVENT));
}

function newId() {
  return `seat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Adds a seat at one shop, numbered after the highest seat there. Returns the new seat. */
export function addSeat(locationId = HOME_LOCATION_ID): OwnerSeat {
  const cur = readSeats();
  const number = cur.filter((s) => seatLocation(s) === locationId).reduce((max, s) => Math.max(max, s.number), 0) + 1;
  const seat: OwnerSeat = { id: newId(), number, locationId, hasCustomer: false, createdAt: Date.now() };
  writeSeats([...cur, seat]);
  return seat;
}

/** Removes one seat. Barbers are not affected. */
export function deleteSeat(id: string) {
  const cur = readSeats();
  if (!cur.some((s) => s.id === id)) return;
  writeSeats(cur.filter((s) => s.id !== id));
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
  }));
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
