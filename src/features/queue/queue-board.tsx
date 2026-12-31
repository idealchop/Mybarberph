"use client";
import { LocationSwitcher } from "@/components/shell/location-switcher";
import { AppLoader } from "@/components/common/app-loader";
import { BottomSheet } from "@/components/common/bottom-sheet";
import { Check, Pencil, Plus, UserRound, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cloudSnapshot, saveBookingConfirmed, useCloud } from "@/lib/cloud";
import { PageBack } from "@/components/shell/page-back";
import { HOME_LOCATION_ID, useShopLocations } from "@/lib/shop-locations";
import { chairBarberName, chairLocation, loadChairs, useShopChairs, type ShopChair } from "@/lib/shop-chairs";
import { addSeat, seedSeatsForLocation, seatLocation, seatName, setSeatCustomer, useOwnerSeats, type OwnerSeat } from "@/lib/owner-seats";
import { refCode } from "@/lib/chair-bookings";
import { useShopMenu } from "@/lib/shop-services";
import { seatBarber, seatSaleBooking, seatSaleError, seatSaleMessage } from "@/lib/seat-sale";
import { OnlineBookings } from "@/components/transactions/online-booking-card";
import { EditSeatSheet } from "./edit-seat-sheet";

const timeOf = (ms?: number) => (ms ? new Date(ms).toLocaleTimeString("en-US", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" }) : "");

type Notice = { kind: "ok" | "error"; text: string };

/**
 * Owner Seats: one card per seat at the open shop. Tap a card to start the customer (the seat turns active).
 * Tap Done when the haircut is finished: that records a completed, paid walk-in sale for the barber assigned to
 * the seat and shows a confirmation. A seat with no barber asks who did the cut first. Tapping an active card
 * again does nothing, so a sale is never lost by accident. Pick the barber for each seat, add seats and delete
 * seats in the edit sheet. Saved with the shop (barbers.owner-seats).
 */
export function QueueBoard() {
  const shops = useShopLocations();
  const { seats, ready } = useOwnerSeats();
  const { chairs, ready: chairsReady } = useShopChairs({ all: true });
  const cloud = useCloud();
  const [editingId, setEditingId] = useState<string | null>(null);
  const closeEdit = useCallback(() => setEditingId(null), []);
  // Seats always works on one location. When Home is viewing all locations, use the primary location.
  const scope = shops.scopeId ?? HOME_LOCATION_ID;
  const shown = seats.filter((s) => seatLocation(s) === scope);
  const editing = editingId ? shown.find((s) => s.id === editingId) : undefined;
  const busy = shown.filter((s) => s.hasCustomer).length;
  // This location's haircut (name and price) is the default sale recorded when a seat is finished.
  const { haircut } = useShopMenu(scope);
  const [savingId, setSavingId] = useState<string | null>(null);
  const saving = useRef<string | null>(null);
  const [pickFor, setPickFor] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const seedReady = ready && chairsReady && shops.ready && cloud.ready && cloud.synced === true
    && cloud.mode === "owner" && Boolean(cloud.shopId);
  useEffect(() => {
    if (!seedReady) return;
    try {
      seedSeatsForLocation(scope, loadChairs(), true);
    } catch (e) {
      console.error("Couldn’t create seats for existing barbers.", e);
    }
  }, [seedReady, scope, chairs, cloud.shopId]);

  /** Records the finished haircut as a sale for `barber` (undefined = shop walk-in), then frees the seat. */
  const recordSale = async (seat: OwnerSeat, barber: ShopChair | undefined) => {
    if (saving.current) return;
    saving.current = seat.id;
    setSavingId(seat.id);
    setPickFor(null);
    try {
      const row = seatSaleBooking({
        seat,
        barber,
        shopId: cloudSnapshot().shopId ?? "",
        serviceName: haircut.name,
        price: Math.round((haircut.price ?? 0) * 100),
        ref: refCode(),
      });
      const res = await saveBookingConfirmed(row);
      if (!res.ok) {
        setNotice({ kind: "error", text: seatSaleError(res.message) });
        return;
      }
      setSeatCustomer(seat.id, false);
      setNotice({ kind: "ok", text: seatSaleMessage(row, res.queued) });
    } catch (e) {
      setNotice({ kind: "error", text: seatSaleError(e instanceof Error ? e.message : "") });
    } finally {
      saving.current = null;
      setSavingId(null);
    }
  };

  const onDone = (seat: OwnerSeat) => {
    if (saving.current) return;
    const barber = seatBarber(seat, chairs);
    if (barber) { void recordSale(seat, barber); return; }
    // No barber on this seat: ask who did the cut instead of dropping the sale.
    setPickFor(seat.id);
  };

  if (!ready) return <AppLoader />;

  const picking = pickFor ? shown.find((s) => s.id === pickFor) : undefined;
  const pickChoices = picking ? chairs.filter((c) => chairLocation(c) === seatLocation(picking) && c.active !== false) : [];

  const grid = (list: OwnerSeat[], locationId: string) => (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-5" aria-label="Seats">
      {list.map((seat) => {
        const barber = seatBarber(seat, chairs);
        return <SeatCard key={seat.id} seat={seat} barberName={barber ? chairBarberName(barber) : undefined} photo={barber?.photoUrl} saving={savingId === seat.id} onEdit={() => setEditingId(seat.id)} onDone={() => onDone(seat)} />;
      })}
      <li>
        <button type="button" onClick={() => addSeat(locationId)}
          className={`flex h-full w-full cursor-pointer items-center justify-center gap-3 rounded-[22px] border border-dashed border-[#D4D4D8] bg-white/60 px-4 py-4 text-[14px] font-medium text-[#71717A] transition-colors hover:border-[#A1A1AA] hover:bg-white hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink sm:flex-col ${list.length === 0 ? "min-h-[160px] flex-col sm:min-h-[236px]" : "min-h-[88px] sm:min-h-[236px]"}`}>
          <span className="inline-flex size-10 items-center justify-center rounded-[14px] border border-[#EEEEF1] bg-white shadow-[0_1px_2px_rgba(16,16,24,0.04)]">
            <Plus size={17} strokeWidth={1.6} aria-hidden />
          </span>
          <span>Add seat</span>
        </button>
      </li>
    </ul>
  );

  return (
    <div className="mx-auto w-full max-w-[402px] px-4 pb-8 pt-4 sm:max-w-[640px] lg:max-w-[1040px] lg:px-[30px] lg:pt-6">
      <header className="border-b border-line px-1 pb-4">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 items-center gap-1">
          <PageBack fallback="/home" />
          <div className="min-w-0">
            <h1 className="text-[28px] font-extrabold leading-[1.15] tracking-[-0.03em]">Seats</h1>
            <p className="mt-1 text-[14px] font-medium text-muted">
              {shown.length} {shown.length === 1 ? "seat" : "seats"} · {busy} active
            </p>
          </div>
        </div>
            {shops.enabled && shops.branches.length > 1 ? (
              <div className="flex w-full min-w-0 sm:w-auto">
                <LocationSwitcher prominent className="h-11 w-full sm:w-auto sm:min-w-[220px] sm:max-w-[320px]" value={scope}
                  label={shops.branches.find((b) => b.id === scope)?.name ?? "Main"}
                  onChange={(id) => {
                    if (!shops.branches.some((b) => b.id === id)) return;
                    setEditingId(null);
                    shops.setView(id);
                  }}
                  options={shops.branches.map((b) => ({ id: b.id, name: b.name, sub: b.area || b.address }))} />
              </div>
            ) : null}
        </div>
      </header>

      <div className="mt-5">{grid(shown, scope)}</div>

      <OnlineBookings locationId={scope} />

      {editing ? <EditSeatSheet key={editing.id} seat={editing} seats={shown} barbers={chairs.filter((c) => chairLocation(c) === seatLocation(editing))} onClose={closeEdit} /> : null}

      {picking ? (
        <BottomSheet title="Who did this haircut?" subtitle={seatName(picking) + " has no barber assigned"} onClose={() => setPickFor(null)} solid>
          <div className="flex flex-col gap-2 pb-2 pt-1">
            {pickChoices.map((c) => (
              <button key={c.id} type="button" onClick={() => void recordSale(picking, c)}
                className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-[14px] bg-grey-100 px-3 py-2.5 text-left text-[15px] font-semibold">
                <UserRound size={18} strokeWidth={1.8} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{chairBarberName(c)}</span>
              </button>
            ))}
            <button type="button" onClick={() => void recordSale(picking, undefined)}
              className="flex min-h-12 w-full cursor-pointer items-center justify-center rounded-[14px] border border-line px-3 py-2.5 text-[14px] font-semibold text-ink-2">
              Record as shop walk-in (no barber)
            </button>
          </div>
        </BottomSheet>
      ) : null}

      {notice ? <SeatNotice notice={notice} onClose={() => setNotice(null)} /> : null}
   </div>
  );
}

/** Confirmation (or error) after Done: auto-closes; errors stay longer and can be dismissed. */
function SeatNotice({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    const t = window.setTimeout(() => close.current(), notice.kind === "error" ? 7000 : 3600);
    return () => window.clearTimeout(t);
  }, [notice]);
  const error = notice.kind === "error";
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[86] flex justify-center px-4 pb-[calc(env(safe-area-inset-bottom)+16px)]" role={error ? "alert" : "status"} aria-live={error ? "assertive" : "polite"} data-testid="seat-sale-notice">
      <div className="pointer-events-auto w-full max-w-[420px] overflow-hidden rounded-[22px] bg-ink text-on-ink shadow-card">
        <div className="flex items-center gap-3 px-4 py-3.5">
          <span className={"inline-flex size-10 flex-none items-center justify-center rounded-full text-white " + (error ? "bg-[#dc2626]" : "bg-[#22c55e]")}>
            {error ? <X size={22} strokeWidth={3} /> : <Check size={22} strokeWidth={3} />}
          </span>
          <b className="min-w-0 flex-1 text-[15.5px] leading-snug">{notice.text}</b>
          <button type="button" onClick={onClose} aria-label="Dismiss" className="flex-none text-[13px] font-bold underline decoration-white/40 underline-offset-[3px]">OK</button>
        </div>
        <div className="h-1 bg-white/15"><div className={"toast-progress h-full origin-left " + (error ? "bg-[#dc2626]" : "bg-[#22c55e]")} /></div>
      </div>
    </div>
  );
}

/** One seat: tap to start (active). Done records the sale and frees the seat. Edit sits above the tap area. */
function SeatCard({ seat, barberName, photo, saving, onEdit, onDone }: { seat: OwnerSeat; barberName?: string; photo?: string; saving: boolean; onEdit: () => void; onDone: () => void }) {
  const busy = seat.hasCustomer;
  const label = seatName(seat);
  return (
    <li className={`group relative flex min-h-[224px] flex-col items-center justify-center rounded-[22px] border bg-white px-5 pb-6 pt-12 text-center text-ink transition-[border-color,box-shadow,transform] duration-200 ease-out has-[[data-seat-toggle]:active]:scale-[0.985] motion-reduce:transition-none motion-reduce:transform-none sm:min-h-[256px] ${busy
      ? "border-[#059669] shadow-[0_1px_2px_rgba(6,78,59,0.08),0_0_0_4px_rgba(16,185,129,0.10),0_12px_28px_-12px_rgba(5,150,105,0.32),0_28px_48px_-28px_rgba(5,150,105,0.30)] hover:-translate-y-0.5 hover:shadow-[0_1px_2px_rgba(6,78,59,0.08),0_0_0_4px_rgba(16,185,129,0.13),0_18px_36px_-14px_rgba(5,150,105,0.36),0_32px_56px_-28px_rgba(5,150,105,0.32)]"
      : "border-[#E7E5E1] shadow-[0_1px_1px_rgba(28,25,23,0.03),0_2px_4px_-1px_rgba(28,25,23,0.04),0_12px_24px_-12px_rgba(28,25,23,0.12),0_24px_40px_-24px_rgba(28,25,23,0.12)] hover:-translate-y-0.5 hover:border-[#D6D3CD] hover:shadow-[0_1px_1px_rgba(28,25,23,0.03),0_4px_8px_-2px_rgba(28,25,23,0.06),0_18px_32px_-12px_rgba(28,25,23,0.16),0_32px_48px_-24px_rgba(28,25,23,0.14)]"}`}>
      <button type="button" data-seat-toggle aria-pressed={busy}
        aria-label={busy ? `${label}, active. Tap Done to record the sale.` : `${label}, inactive. Tap to start a customer.`}
        onClick={() => { if (!busy) setSeatCustomer(seat.id, true); }}
        className="absolute inset-0 cursor-pointer touch-manipulation rounded-[22px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink" />

      <div className="absolute right-2.5 top-2.5 z-10 flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
        <button type="button" aria-label={`Edit ${label}`} title="Edit seat" aria-haspopup="dialog" onClick={(e) => { e.stopPropagation(); onEdit(); }}
          className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-transparent text-[#787570] transition-[background-color,border-color,color,box-shadow,transform] duration-150 hover:border-[#E7E5E1] hover:bg-[#FAFAF9] hover:text-[#292524] hover:shadow-[0_1px_2px_rgba(28,25,23,0.06)] active:scale-95 focus-visible:outline-2 focus-visible:outline-ink">
          <Pencil size={15} strokeWidth={1.6} aria-hidden />
        </button>
      </div>

      <div className="pointer-events-none relative flex w-full min-w-0 flex-col items-center">
        {photo ? (
          <span className={`relative inline-flex size-[78px] overflow-hidden rounded-full transition-[box-shadow] duration-200 ${busy
            ? "shadow-[0_0_0_2px_#ffffff,0_0_0_4px_#059669,0_0_0_8px_rgba(16,185,129,0.14),0_8px_18px_-8px_rgba(5,150,105,0.5)]"
            : "shadow-[0_0_0_1px_rgba(28,25,23,0.08),0_0_0_5px_rgba(250,250,249,1),0_4px_10px_-8px_rgba(28,25,23,0.25)]"}`} aria-hidden>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo} alt="" draggable={false} className="size-full rounded-full object-cover" />
            <span className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-black/10" />
          </span>
        ) : (
        <span className={`inline-flex size-[78px] items-center justify-center rounded-full bg-gradient-to-b transition-[color,box-shadow] duration-200 ${busy
          ? "from-[#F0FBF5] to-[#D5F2E3] text-[#047857] ring-1 ring-inset ring-[#BFE8D2] shadow-[0_0_0_5px_rgba(236,250,243,1),0_6px_14px_-8px_rgba(5,150,105,0.45),inset_0_1px_0_rgba(255,255,255,0.9)]"
          : "from-[#FAFAF9] to-[#EFEEEB] text-[#787570] ring-1 ring-inset ring-[#E7E5E1] shadow-[0_0_0_5px_rgba(250,250,249,1),0_4px_10px_-8px_rgba(28,25,23,0.25),inset_0_1px_0_rgba(255,255,255,1)]"}`} aria-hidden>
          <UserRound size={38} strokeWidth={1.5} />
        </span>
        )}
        <div className="mt-5 flex w-full min-w-0 items-center justify-center gap-2">
          <b title={label} className="truncate text-[18px] font-semibold leading-6 tracking-[-0.025em]">{label}</b>
          {busy ? (
            <span className="relative inline-flex size-2 flex-none" aria-hidden>
              <span className="absolute inset-0 animate-ping rounded-full bg-[#10B981] opacity-60 motion-reduce:animate-none" />
              <span className="relative inline-flex size-2 rounded-full bg-[#059669]" />
            </span>
          ) : null}
        </div>
        <p className={`mt-1 min-h-[18px] text-[12.5px] font-medium leading-[18px] tabular-nums ${busy ? "text-[#047857]" : "text-[#A1A1AA]"}`}>
          {busy ? (seat.seatedAt ? `Active · ${timeOf(seat.seatedAt)}` : "Active") : null}{barberName ? `${busy ? " · " : ""}${barberName}` : null}
        </p>
      </div>

      {busy ? (
        <div className="relative z-10 mt-3 w-full border-t border-[#E7EFEA] pt-3" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
          <button type="button" aria-label={"Done · free " + label}
            disabled={saving}
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); onDone(); }}
            className="flex h-11 w-full cursor-pointer touch-manipulation items-center justify-center gap-2 rounded-[14px] border border-[#CDEBD9] bg-[#F0FBF5] px-4 text-[14px] font-semibold text-[#047857] shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_2px_rgba(6,78,59,0.05)] transition-colors hover:bg-[#E0F5EA] hover:border-[#A7DDBF] active:bg-[#D5F2E3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#059669]">
            <span className="inline-flex size-5 items-center justify-center rounded-full bg-[#059669] text-white" aria-hidden><Check size={12} strokeWidth={2.6} /></span>
            {saving ? "Recording sale…" : "Done"}
          </button>
        </div>
      ) : null}
    </li>
  );
}
