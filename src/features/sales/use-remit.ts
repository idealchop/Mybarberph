"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/cloud";
import { useSession } from "@/lib/session";
import { cached, fetchShared, invalidate, setCached, swrReady } from "@/lib/swr";
import { adjustKey, applyAdjustment, type ClaimAdjustment } from "@/lib/claim-adjusts";
import { applyPendingClaim, PENDING_PREFIX, rollbackPendingClaim, type PendingClaim } from "@/lib/remit-optimistic";

/** Every mounted useRemit (Home, Weekly Profit Report, day sheet, barber pages) hears a claim at once (v1.0.30). */
type RemitEvent = { kind: "apply"; p: PendingClaim } | { kind: "rollback"; id: string } | { kind: "reload" } | { kind: "adjust"; a: ClaimAdjustment; undo?: ClaimAdjustment | null } | { kind: "claims"; claims: ClaimRow[] };
const listeners = new Set<(e: RemitEvent) => void>();
const emit = (e: RemitEvent) => { for (const l of [...listeners]) l(e); };
let seq = 0;
export const CLAIM_OFFLINE = "You're offline. Claim when you're back online.";
function subscribeNet(cb: () => void) { window.addEventListener("online", cb); window.addEventListener("offline", cb); return () => { window.removeEventListener("online", cb); window.removeEventListener("offline", cb); }; }
/** True while the phone is offline. */
export function useOffline() { return useSyncExternalStore(subscribeNet, () => navigator.onLine === false, () => false); }

export interface UnclaimedRow { barberId: string; barberName: string; locationId: string; amount: number; ownerShare?: number; count: number; oldest: number }
export interface ClaimRow { id: string; barberId: string; barberName: string; locationId: string; amount: number; count: number; from: number; to: number; claimedAt: number; claimedBy: string; bookingIds?: string[]; /** GCash visits an older cash-only claim covers by day (v1.0.25). */ coveredIds?: string[]; /** Optimistic claim not yet confirmed by the server (v1.0.30). */ pending?: boolean; ownerShare?: number; sharePct?: number | null; /** Adjusted claim (v1.0.34). */ expected?: number; received?: number; adjusted?: boolean; difference?: number; /** v1.0.41: per-day change on top of the records. */ dayDeltas?: Record<string, number> }
export interface Remit { unclaimed: UnclaimedRow[]; total: number; ownerTotal?: number; claims: ClaimRow[]; /** Saved To claim edits (v1.0.40). */ adjusts?: ClaimAdjustment[]; /** Snap cursor. The next open sends it and skips the read when nothing changed. */ stamp?: number; /** Moves when a sale is deleted, so a saved claim total is not reused. */ gen?: number }

/**
 * v1.0.40: To claim edits saved but not yet confirmed by a refetch. Every remit loaded meanwhile gets them
 * re-applied, so a refetch that started before the save can't put the old amount back.
 */
const pendingAdjusts = new Map<string, ClaimAdjustment>();
/** v1.0.41: edited claims (claimed days) not yet confirmed by a refetch, by claim id. */
const pendingClaimEdits = new Map<string, ClaimRow>();
const putClaims = (d: Remit, list: Iterable<ClaimRow>) => {
  const by = new Map([...list].map((c) => [c.id, c]));
  if (!by.size || !d.claims.some((c) => by.has(c.id))) return d;
  // Keep this copy's booking ids (the save answer leaves them out); take the amounts from the edit.
  return { ...d, claims: d.claims.map((c) => { const e = by.get(c.id); return e ? { ...e, bookingIds: c.bookingIds, coveredIds: c.coveredIds, count: c.count } : c; }) };
};
const withPending = (d: Remit, loc: string) => { let out = putClaims(d, pendingClaimEdits.values()); for (const a of pendingAdjusts.values()) out = applyAdjustment(out, a, loc); return out; };

/** Unclaimed barber cash + claims for a scope; claim() marks a barber's remit received. */
export function useRemit(loc: string) {
  const { user } = useSession();
  // Data is tagged with its location so a switch never shows the previous location's figures.
  const [state, setState] = useState<{ loc: string; d: Remit } | null>(() => { const c = cached<Remit>(`remit:${loc}`); return c ? { loc, d: c } : null; });
  const data: Remit | null = state?.loc === loc ? state.d : cached<Remit>(`remit:${loc}`) ?? null;
  const setData = useCallback((d: Remit) => setState({ loc, d }), [loc]);
  const epoch = useRef(0);
  const [busy, setBusy] = useState<string>("");
  const [error, setError] = useState("");
  const clearError = useCallback(() => setError(""), []);
  const load = useCallback((maxAge = 0) => {
    const mine = epoch.current;
    return fetchShared(`remit:${loc}`, async () => {
    const have = cached<Remit>(`remit:${loc}`);
    const stamp = have?.stamp && have.stamp > 0 ? `&stamp=${have.stamp}` : "";
    const gen = stamp && typeof have?.gen === "number" ? `&gen=${have.gen}` : "";
    const d = (await api(`/api/shop/remit-claims?loc=${encodeURIComponent(loc)}${stamp}${gen}`)) as Remit & { unchanged?: boolean };
    if (d.unchanged && have) return withPending({ ...have, stamp: d.stamp ?? have.stamp, gen: d.gen ?? have.gen }, loc);
    return withPending(d, loc);
  }, maxAge).then((d) => { if (mine === epoch.current) setData(withPending(d, loc)); return d; });
  }, [loc, setData]);
  useEffect(() => {
    const snaps = new Map<string, Remit | null>();
    const on = (e: RemitEvent) => {
      if (e.kind === "reload") { void load().catch(() => undefined); return; }
      setState((s) => {
        const cur = s?.loc === loc ? s.d : cached<Remit>(`remit:${loc}`) ?? null;
        if (!cur) return s;
        if (e.kind === "claims") { const next = putClaims(cur, e.claims); setCached(`remit:${loc}`, next); return { loc, d: next }; }
        if (e.kind === "adjust") {
          // Optimistic To claim edit; `undo` puts the previous one back (or removes it) when the save failed.
          const next = e.undo === undefined ? applyAdjustment(cur, e.a, loc)
            : applyAdjustment(cur, e.undo ?? { ...e.a, received: e.a.expected }, loc);
          setCached(`remit:${loc}`, next);
          return { loc, d: next };
        }
        if (e.kind === "apply") { snaps.set(e.p.id, cur); return { loc, d: applyPendingClaim(cur, e.p, loc) }; }
        const d = rollbackPendingClaim(cur, snaps.get(e.id) ?? null, e.id); snaps.delete(e.id);
        return { loc, d };
      });
    };
    listeners.add(on);
    return () => { listeners.delete(on); };
  }, [loc, load]);
  useEffect(() => {
    if (!user) return;
    let tries = 0, live = true;
    const get = () => load(10_000).catch(() => { if (tries++ < 2) window.setTimeout(get, 1200); });
    // v1.0.51: saved copies load from IndexedDB first, so the saved To Claim shows before the network answers.
    void swrReady().then(() => {
      if (!live) return;
      const c = cached<Remit>(`remit:${loc}`);
      if (c) setState((s) => (s?.loc === loc ? s : { loc, d: withPending(c, loc) }));
      void get();
    });
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void load().catch(() => undefined); }, 30_000);
    const onDrop = () => { epoch.current += 1; invalidate(`remit:${loc}`); setState(null); void load().catch(() => undefined); };
    window.addEventListener("barbers-drop-sale", onDrop);
    return () => { live = false; window.clearInterval(t); window.removeEventListener("barbers-drop-sale", onDrop); };
  }, [user, load, loc]);
  /** Claim: optimistic (green at once in every view), rolled back to red on failure, then every view refetches. */
  const claim = async (barberId: string, locationId: string, day?: string, bookingIds: string[] = [], adjust?: { expected: number; received: number }) => {
    const key = `${barberId}@${locationId}`;
    if (busy) return;
    // v1.0.39: claims need the server (they lock the barber's cash); never queued offline.
    if (typeof navigator !== "undefined" && navigator.onLine === false) { setError(CLAIM_OFFLINE); return; }
    setBusy(key); setError("");
    const id = `${PENDING_PREFIX}${Date.now()}-${++seq}`;
    emit({ kind: "apply", p: { id, barberId, locationId, bookingIds, day, at: Date.now(), ...(adjust ?? {}) } });
    try {
      await api("/api/shop/remit-claims", { method: "POST", body: JSON.stringify({ barberId, locationId, ...(day ? { day } : {}), ...(adjust && adjust.received !== adjust.expected ? { received: adjust.received } : {}) }) });
      invalidate("remit:"); invalidate("barber");
      emit({ kind: "reload" });
      await load().catch(() => undefined);
    } catch (e) {
      emit({ kind: "rollback", id });
      setError((e as Error).message || "Claim failed. Try again.");
    } finally { setBusy(""); }
  };
  /**
   * v1.0.40: save a barber's day To claim amount (centavos, any amount). Shows at once in every view; reverts if
   * the save fails. The saved copies on this phone (offline data) are replaced, and every view refetches after.
   */
  const saveAdjust = async (barberId: string, locationId: string, day: string, expected: number, received: number) => {
    const a: ClaimAdjustment = { barberId, locationId, day, expected, received, at: Date.now() };
    const k = adjustKey(barberId, locationId, day);
    const prev = (data?.adjusts ?? []).find((x) => adjustKey(x.barberId, x.locationId, x.day) === k) ?? null;
    setError("");
    pendingAdjusts.set(k, a);
    emit({ kind: "adjust", a });
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error(CLAIM_OFFLINE);
      await api("/api/shop/claim-adjusts", { method: "PUT", body: JSON.stringify({ barberId, locationId, day, received }) });
      invalidate("remit:");
      emit({ kind: "reload" });
      await load().catch(() => undefined);
      // Kept 20 s more: another server instance may still answer from its 15 s cache with the old amount.
      window.setTimeout(() => { if (pendingAdjusts.get(k) === a) pendingAdjusts.delete(k); }, 20_000);
      return true;
    } catch (e) {
      if (pendingAdjusts.get(k) === a) pendingAdjusts.delete(k);
      emit({ kind: "adjust", a, undo: prev });
      setError((e as Error).message || "Couldn't save the amount. Try again.");
      return false;
    }
  };
  /**
   * v1.0.41: edit a claimed day (any amount). `edited` = the covering claims with their new amounts
   * (editClaimedDay). Shows at once everywhere; reverts if the save fails.
   */
  const saveClaimedDay = async (barberId: string, locationId: string, day: string, received: number, edited: ClaimRow[], before: ClaimRow[]) => {
    setError("");
    for (const c of edited) pendingClaimEdits.set(c.id, c);
    emit({ kind: "claims", claims: edited });
    const drop = () => { for (const c of edited) if (pendingClaimEdits.get(c.id) === c) pendingClaimEdits.delete(c.id); };
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error(CLAIM_OFFLINE);
      await api("/api/shop/claim-adjusts", { method: "PUT", body: JSON.stringify({ barberId, locationId, day, received }) });
      invalidate("remit:"); invalidate("barber");
      emit({ kind: "reload" });
      await load().catch(() => undefined);
      window.setTimeout(drop, 20_000);
      return true;
    } catch (e) {
      drop();
      emit({ kind: "claims", claims: before });
      setError((e as Error).message || "Couldn't save the amount. Try again.");
      return false;
    }
  };
  /** bookingId → the claim that covered it (claimed cash stays in every total; only the outstanding figure drops). */
  const claimOf = useMemo(() => {
    const m = new Map<string, ClaimRow>();
    for (const c of data?.claims ?? []) for (const id of [...(c.bookingIds ?? []), ...(c.coveredIds ?? [])]) m.set(id, c);
    return (bookingId: string) => m.get(bookingId);
  }, [data]);
  const offline = useOffline();
  return { data, loading: Boolean(user) && !data && !offline, unavailable: !data && offline, claim, saveAdjust, saveClaimedDay, busy, error, clearError, claimOf };
}
