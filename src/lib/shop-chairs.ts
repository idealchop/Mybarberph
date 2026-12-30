"use client";
import { rememberLeftLocation } from "@/lib/barber-locations";
import { findDuplicateBarber, normalizeBarberName } from "@/lib/barber-name";
import { moveBarberSeats } from "@/lib/owner-seats";
import { branchName, readLocationStore } from "@/lib/shop-locations";
import { cloudStorage, flushCloudKey } from "@/lib/cloud";

import { useEffect, useState } from "react";
import { HOME_LOCATION_ID, useShopLocations } from "@/lib/shop-locations";

/** A seat the shop created. Times are unix milliseconds. */
export interface ShopChair {
  id: string;
  number: number;
  label: string;
  barberId: string;
  /** Name the shop typed for the barber on this seat. */
  barberName?: string;
  /** Portrait of that barber, stored as a compressed data URL. */
  photoUrl?: string;
  /** Optional contact for alerts (new online bookings). */
  phone?: string;
  email?: string;
  /** false = barber is off (not offered for new walk-ins/bookings). Missing = active. */
  active?: boolean;
  /** Set while someone is in the seat. */
  occupiedAt?: number;
  ticketId?: string;
  /** When the current or last sit started. Kept after the seat is vacant. */
  lastUsedAt?: number;
  /** When the seat last became vacant. */
  vacantAt?: number;
  /** Private code in the link the owner sends this barber. */
  linkToken?: string;
  /**
   * When the owner is next asked "Keep this link active?" (every 6 months). A nudge only:
   * barber links never expire. Confirm moves it 6 months on; ignoring it changes nothing.
   */
  linkReviewAt?: number;
  /** Legacy (monthly expiry, before Oct 2026). Read once as the review date, never written again. */
  linkExpiresAt?: number;
  /** Shop this chair belongs to. Missing means the first shop. */
  locationId?: string;
  /** Places this same link has left. Visits there stay claimable and stay on this link. */
  priorLocationIds?: string[];
  /** Barber's share of sales, 0–100 (missing = 50%). Tips are always 100% the barber's. */
  /** Barber share 0–100; missing = None (no split). */
  sharePct?: number | null;
  /** True when the owner picked the split (tells a chosen 50% from the old default). */
  shareSet?: boolean;
  /** When this barber was added (unix ms). Missing on barbers added before this was recorded. */
  createdAt?: number;
}

export { findDuplicateBarber, normalizeBarberName };

/** Shown when a new barber would repeat an existing barber's name. */
export const DUPLICATE_ADD_MESSAGE = "A barber with this name already exists. Assign them to this branch instead.";

function placeName(locationId: string) {
  try { return branchName(readLocationStore().branches, locationId) || "this shop"; } catch { return "this shop"; }
}

/** How long a newly added barber shows the "New" badge. */
export const NEW_BARBER_MS = 24 * 60 * 60 * 1000;

/** True for a barber added in the last 24 hours. Barbers without a recorded createdAt are never "New". */
export function isNewBarber(chair: Pick<ShopChair, "createdAt">, now = Date.now()): boolean {
  const at = chair.createdAt;
  if (typeof at !== "number" || !Number.isFinite(at) || at <= 0) return false;
  const age = now - at;
  return age >= -5 * 60_000 && age < NEW_BARBER_MS;
}

/** A chair id that doesn't collide when two barbers are added in the same millisecond. */
export function newChairId(existing: readonly Pick<ShopChair, "id">[] = readChairs(), now = Date.now()): string {
  const taken = new Set(existing.map((c) => c.id));
  let id = `c-${now.toString(36)}`;
  for (let n = 2; taken.has(id); n++) id = `c-${now.toString(36)}-${n}`;
  return id;
}

/** Barbers are named on their chair; there is no separate barber list. */
export const shopBarbers: { id: string; name: string }[] = [];

const KEY = "barbers.shop-chairs";
const EVENT = "barbers-chairs";

export function barberName(id: string) {
  return shopBarbers.find((b) => b.id === id)?.name ?? "No barber";
}

/** The name shown for a chair: the one the shop typed, otherwise the saved barber. */
export function chairBarberName(chair: Pick<ShopChair, "barberId" | "barberName">) {
  const typed = chair.barberName?.trim();
  if (typed) return typed;
  return barberName(chair.barberId);
}

/**
 * Chairs the app will keep. Any row with an id stays, including one that has a link but no seat label.
 * The old filter required a label plus a name or barber id. The next owner save wrote only the rows
 * that passed, and the server then deleted `chairLinks` for everyone else, so a link could die
 * without anyone turning that barber off.
 * Occupancy fields are ignored (the booking says who is in service). A legacy `linkExpiresAt`
 * becomes the review date in memory; the next owner save persists that and does not expire the link.
 */
export function normalizeChairList(raw: unknown): ShopChair[] {
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) as unknown : raw;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((c): c is ShopChair => {
        if (!c || typeof c !== "object") return false;
        const row = c as ShopChair;
        return typeof row.id === "string" && row.id.length > 0;
      })
      .map(({ occupiedAt: _o, ticketId: _t, ...c }) => c as ShopChair)
      .map(({ linkExpiresAt, ...c }) => (c.linkToken && !c.linkReviewAt && linkExpiresAt ? { ...c, linkReviewAt: linkExpiresAt } : c) as ShopChair)
      .sort((a, b) => a.number - b.number);
  } catch {
    return [];
  }
}

function readChairs(): ShopChair[] {
  try {
    const raw = cloudStorage.getItem(KEY);
    if (!raw) return [];
    return normalizeChairList(raw);
  } catch {
    return [];
  }
}

function writeChairs(next: ShopChair[]) {
  cloudStorage.setItem(KEY, JSON.stringify(next));
  window.dispatchEvent(new Event(EVENT));
}

export function loadChairs() {
  return readChairs();
}

export function seatTime(ms?: number) {
  if (!ms) return "";
  return new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" });
}

export function chairLocation(chair: Pick<ShopChair, "locationId">) {
  return chair.locationId || HOME_LOCATION_ID;
}

export function nextChairNumber(locationId = HOME_LOCATION_ID) {
  const list = readChairs().filter((c) => chairLocation(c) === locationId);
  return list.reduce((max, c) => Math.max(max, c.number), 0) + 1;
}

function newLinkToken() {
  const alphabet = "23456789abcdefghjkmnpqrstuvwxyz";
  let token = "";
  for (let i = 0; i < 12; i++) token += alphabet[Math.floor(Math.random() * alphabet.length)];
  return token;
}

export function chairLinkPath(token: string) {
  return `/b/${token}`;
}

/** How often the owner is asked to confirm each barber link. */
export const LINK_REVIEW_MONTHS = 6;

/** The next review date, LINK_REVIEW_MONTHS after `at`. */
export function reviewFrom(at: number) {
  const next = new Date(at);
  next.setMonth(next.getMonth() + LINK_REVIEW_MONTHS);
  return next.getTime();
}

/** True when the owner should be asked "Keep this link active?". The link works either way. */
export function linkReviewDue(chair: Pick<ShopChair, "linkToken" | "linkReviewAt" | "active">, now = Date.now()) {
  return Boolean(chair.linkToken && chair.active !== false && chair.linkReviewAt && chair.linkReviewAt <= now);
}

/** Returns this chair’s barber link. The token never expires; a new one is made only when this barber has none yet. */
export function ensureChairLink(id: string): string {
  const cur = readChairs();
  const chair = cur.find((c) => c.id === id);
  if (!chair) return "";
  if (chair.linkToken) {
    if (!chair.linkReviewAt) writeChairs(cur.map((c) => c.id === id ? { ...c, linkReviewAt: reviewFrom(Date.now()) } : c));
    return chairLinkPath(chair.linkToken);
  }
  const linkToken = newLinkToken();
  writeChairs(cur.map((c) => c.id === id ? { ...c, linkToken, linkReviewAt: reviewFrom(Date.now()) } : c));
  return chairLinkPath(linkToken);
}

/** Owner confirms the link should stay active: next review in 6 months. Nothing else changes. */
export function confirmChairLink(id: string) {
  const cur = readChairs();
  if (!cur.some((c) => c.id === id)) return;
  writeChairs(cur.map((c) => c.id === id ? { ...c, linkReviewAt: reviewFrom(Date.now()) } : c));
}

/** Saves a created chair. A barber can sit on one chair. */
export function saveChair(chair: ShopChair): string {
  const name = chair.barberName?.trim() ?? "";
  if (!name) return "Enter the barber’s name.";
  const cur = readChairs();
  const prev = cur.find((c) => c.id === chair.id);
  const locationId = chair.locationId || prev?.locationId || HOME_LOCATION_ID;
  const moving = Boolean(prev && chairLocation(prev) !== locationId);
  const priorLocationIds = moving
    ? rememberLeftLocation(prev?.priorLocationIds, chairLocation(prev!), locationId)
    : (prev?.priorLocationIds ?? chair.priorLocationIds);
  // One barber per name across every branch. A new barber with an existing name is refused (assign that barber
  // instead); renaming an existing barber onto another barber's name is refused too. A legacy barber that already
  // shares its name keeps it, so old duplicates can still be edited, moved or turned off.
  const duplicate = findDuplicateBarber(cur, name, chair.id, locationId);
  if (duplicate) {
    if (!prev) return DUPLICATE_ADD_MESSAGE;
    const before = [prev.barberName, prev.label].map((v) => normalizeBarberName(v ?? ""));
    if (!before.includes(normalizeBarberName(name))) return `${name} already exists at ${placeName(chairLocation(duplicate))}.`;
  }
  // A barber who already has a link keeps it. A new barber gets one now, so their share link exists on the server
  // as soon as the barber is saved (sharing right after adding never hands out a link the server doesn't know).
  const linkToken = prev ? (prev.linkToken || chair.linkToken || newLinkToken()) : (chair.linkToken || newLinkToken());
  const linkReviewAt = linkToken === prev?.linkToken && prev?.linkReviewAt ? prev.linkReviewAt : reviewFrom(Date.now());
  const createdAt = prev ? (prev.createdAt ?? chair.createdAt) : (chair.createdAt ?? Date.now());
  const saved: ShopChair = {
    ...chair,
    barberName: name,
    // Barbers are the unit now: the seat label follows the barber's name (id + link token unchanged).
    label: name,
    barberId: chair.barberId || prev?.barberId || `b-${chair.id}`,
    photoUrl: chair.photoUrl || undefined,
    phone: chair.phone?.trim() || undefined,
    email: chair.email?.trim() || undefined,
    linkToken,
    linkReviewAt,
    locationId,
    priorLocationIds,
    ...(typeof createdAt === "number" && Number.isFinite(createdAt) ? { createdAt } : {}),
  };
  const exists = Boolean(prev);
  const next = exists
    ? cur.map((c) => c.id === chair.id
      ? { ...c, ...(saved.createdAt ? { createdAt: saved.createdAt } : {}), label: saved.label, barberId: saved.barberId, barberName: saved.barberName, photoUrl: saved.photoUrl, phone: saved.phone, email: saved.email, active: saved.active, linkToken: saved.linkToken, linkReviewAt: saved.linkReviewAt, locationId: saved.locationId, priorLocationIds: saved.priorLocationIds, sharePct: saved.sharePct, shareSet: saved.shareSet, number: saved.locationId !== c.locationId && saved.locationId ? nextChairNumber(saved.locationId) : saved.number }
      : c)
    : [...cur, saved];
  try {
    writeChairs(next.sort((a, b) => a.number - b.number));
  } catch {
    return "That photo is too large. Try a smaller one.";
  }
  if (moving && prev) {
    try { moveBarberSeats(prev.id, chairLocation(prev), locationId); } catch { /* seats are cosmetic; the barber move is saved */ }
  }
  return "";
}

/**
 * "Assign instead": moves an existing barber to another branch instead of adding a duplicate.
 * Keeps the same id, barberId, link, photo, contact and split; the old branch goes into priorLocationIds,
 * and their seat follows them (see moveBarberSeats). An inactive barber is turned back on.
 */
export async function assignBarberToLocation(chairId: string, locationId: string): Promise<string> {
  const existing = readChairs().find((c) => c.id === chairId);
  if (!existing) return "This barber is no longer available.";
  return saveChairAndSync({ ...existing, locationId: locationId || HOME_LOCATION_ID, active: true });
}

/** Turns a barber back on (used by "Reactivate barber" when the duplicate is already in this branch). */
export async function reactivateBarber(chairId: string): Promise<string> {
  const existing = readChairs().find((c) => c.id === chairId);
  if (!existing) return "This barber is no longer available.";
  return saveChairAndSync({ ...existing, active: true });
}

export function removeChair(id: string): string {
  const cur = readChairs();
  const chair = cur.find((c) => c.id === id);
  if (!chair) return "";
  if (chair.occupiedAt) return `${chair.label} is in use. Finish that haircut before removing it.`;
  writeChairs(cur.filter((c) => c.id !== id));
  return "";
}

/*
 * Who is in a chair comes from the bookings (status "in_chair" + chairLabel), never from the chairs list.
 * The chairs list is one shared document: writing occupancy into it from several phones (owner and each
 * chair link) raced and left chairs stuck "in use" or wiped another barber's seat and link.
 */

/** Sit someone in a chosen seat. Returns false when that seat doesn't exist at this shop. */
export function occupyChair(label: string, _ticketId: string, _at = Date.now(), locationId = HOME_LOCATION_ID): boolean {
  return readChairs().some((c) => c.label === label && chairLocation(c) === locationId);
}

/** The first free seat. Returns the chair label, or null when every created seat is taken. */
export function occupyNextChair(_ticketId: string, taken: Set<string>, _at = Date.now(), locationId = HOME_LOCATION_ID): string | null {
  return readChairs().find((c) => chairLocation(c) === locationId && c.active !== false && !taken.has(c.label))?.label ?? null;
}

/** Kept for callers; the seat frees itself when its booking is done. */
export function vacateChair(_label: string, _at = Date.now(), _locationId = HOME_LOCATION_ID) {}

/** The chair (and so the barber) for a seat label at a shop. */
export function chairByLabel(label: string | undefined, locationId = HOME_LOCATION_ID) {
  return label ? readChairs().find((c) => c.label === label && chairLocation(c) === locationId) : undefined;
}

/** Drops every free chair at one shop. Occupied chairs are left in place. */
export function removeChairsAt(locationId: string) {
  writeChairs(readChairs().filter((c) => chairLocation(c) !== locationId || c.occupiedAt));
}

export function useShopChairs(options?: { all?: boolean; locationId?: string }) {
  const loc = useShopLocations();
  const [chairs, setChairs] = useState<ShopChair[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const pull = () => setChairs(readChairs());
    pull();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial sync from the shared client store; later updates arrive via the subscribed events
    setReady(true);
    window.addEventListener(EVENT, pull);
    window.addEventListener("storage", pull);
    return () => {
      window.removeEventListener(EVENT, pull);
      window.removeEventListener("storage", pull);
    };
  }, []);
  const locationId = options?.locationId ?? loc.scopeId ?? undefined;
  const filtered = options?.all || locationId == null
    ? chairs
    : chairs.filter((c) => chairLocation(c) === locationId);
  const settled = options?.all ? ready : ready && loc.ready;
  return { chairs: settled ? filtered : [], ready: settled };
}

/** Updates only a barber's income split, shared with the barber editor and sales. */
export function setBarberShare(id: string, pct: number | null): string {
  if (pct !== null && (!Number.isInteger(pct) || pct < 0 || pct > 100)) return "Set the barber’s share from 0 to 100%, or pick None.";
  const cur = readChairs();
  if (!cur.some((c) => c.id === id)) return "This barber is no longer available.";
  try {
    writeChairs(cur.map((c) => c.id === id ? { ...c, sharePct: pct, shareSet: pct !== null } : c));
    return "";
  } catch {
    return "Couldn’t save the commission. Try again.";
  }
}

/** Updates only a barber's photo (compressed data URL, or "" to remove it), shared with the barber editor. */
export function setBarberPhoto(id: string, photoUrl: string): string {
  if (photoUrl && (!/^data:image\/(jpeg|png|webp);base64,/.test(photoUrl) || photoUrl.length > 400_000)) return "Use a JPG, PNG or WebP photo under 300 KB.";
  const cur = readChairs();
  if (!cur.some((c) => c.id === id)) return "This barber is no longer available.";
  try {
    writeChairs(cur.map((c) => c.id === id ? { ...c, photoUrl: photoUrl || undefined } : c));
    return "";
  } catch {
    return "Couldn’t save the photo. Try a smaller one.";
  }
}

/**
 * Saves a barber and waits until the server has it. Returns "" when saved, otherwise the message to show.
 * On a server failure the barber stays on this phone (kept and retried), and saving again updates the same barber.
 */
export async function saveChairAndSync(chair: ShopChair): Promise<string> {
  const before = readChairs();
  const error = saveChair(chair);
  if (error) return error;
  try {
    await flushCloudKey(KEY);
    return "";
  } catch (e) {
    const refused = e as Error & { status?: number };
    if (refused?.status === 409) {
      // Another device added this name first: undo the local copy so it isn't retried forever.
      try { writeChairs(before); } catch { /* ignore */ }
      return refused.message || DUPLICATE_ADD_MESSAGE;
    }
    return "Couldn’t save to the server. Check your connection and tap Save again.";
  }
}

/** Makes sure this barber has a link and that the server has it. Returns the link path, or "" when it couldn't be saved. */
export async function ensureChairLinkSaved(id: string): Promise<{ path: string; saved: boolean }> {
  const path = ensureChairLink(id);
  if (!path) return { path: "", saved: false };
  try {
    await flushCloudKey(KEY);
    return { path, saved: true };
  } catch {
    return { path, saved: false };
  }
}
