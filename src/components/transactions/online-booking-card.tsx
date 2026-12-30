"use client";
import { Check, CheckCircle2, Clock3, MapPin, Scissors } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/common/button";
import { completeCut } from "@/components/transactions/complete-flow";
import { markInChair, onlineOpenToday, requestLocation, setRequestStatus, useChairRequests, type ChairRequest } from "@/lib/chair-bookings";
import { peso } from "@/lib/format";
import { RIVER_CUSTOMER_CARD_CLASS, RiverCustomerBadge } from "@/components/common/river-customer-badge";
import { isRiverSource } from "@/lib/river-status";

export const ONLINE_BOOKING_GRID = "grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3 lg:gap-4";
const tag = "inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11.5px] font-semibold ring-1 ring-inset";

export function OnlineBookingCard({ row, place }: { row: ChairRequest; place?: string }) {
  const who = row.customerLabel || row.contact || "Customer";
  const [note, setNote] = useState("");
  const requested = row.status === "requested";
  const river = isRiverSource(row.source);
  const paidOnline = Boolean(row.paid && row.payMethod === "online");
  const barber = [row.barberName, row.chairLabel && row.chairLabel !== row.barberName ? row.chairLabel : ""].filter(Boolean).join(" · ");

  return (
    <article
      aria-label={"Booking for " + who}
      data-river-app={river ? "true" : undefined}
      className={"flex h-full min-w-0 flex-col rounded-[18px] border p-4 text-ink " + (river
        ? RIVER_CUSTOMER_CARD_CLASS
        : "border-[#EAE8E4] bg-white shadow-[0_1px_2px_rgba(28,25,23,0.03),0_8px_20px_-14px_rgba(28,25,23,0.18)]")}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {river ? <RiverCustomerBadge size="sm" /> : null}
          <h3 className="min-w-0 break-words text-[16px] font-bold leading-6 tracking-[-0.015em]">{who}</h3>
        </div>
        <b className="flex-none text-[16px] font-bold leading-6 tracking-[-0.015em] tabular-nums">{peso(row.price || 0)}</b>
      </div>

      {paidOnline || row.status === "accepted" || row.status === "in_chair" ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {paidOnline ? (
            <span className={tag + " bg-[#F0FBF5] text-[#047857] ring-[#CDEEDD]"}>
              <CheckCircle2 size={12} strokeWidth={2} aria-hidden />Paid online
            </span>
          ) : null}
          {row.status === "accepted" || row.status === "in_chair" ? (
            <span className={tag + " bg-[#EFF6FF] text-[#1D4ED8] ring-[#DBEAFE]"}>
              <span className="size-1.5 rounded-full bg-current" aria-hidden />
              {row.status === "accepted" ? "Accepted" : "In chair"}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="mb-4 mt-4 flex flex-col gap-2 text-[13px] font-medium text-[#57534E]">
        <p className="flex items-start gap-2 text-[14px] font-semibold leading-5 text-ink"><Scissors size={15} strokeWidth={1.8} className="mt-0.5 flex-none text-[#787570]" aria-hidden /><span className="min-w-0 break-words">{row.serviceName}</span></p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="flex items-center gap-2"><Clock3 size={15} strokeWidth={1.8} className="flex-none text-[#787570]" aria-hidden />{row.slotLabel}</p>
          {place ? <p className="flex min-w-0 items-center gap-1.5"><MapPin size={15} strokeWidth={1.8} className="flex-none text-[#787570]" aria-hidden /><span className="break-words">{place}</span></p> : null}
        </div>
        {!requested && barber ? <p className="pl-[23px] text-[12.5px]">{barber}</p> : null}
      </div>

      <div className="mt-auto border-t border-[#F0EFEC] pt-3">
        <p className="mb-3 flex items-center justify-between gap-2 text-[11.5px] font-medium text-[#787570]">
          <span>Booking ref</span><span className="font-semibold tracking-[0.02em] text-[#57534E]">{row.ref}</span>
        </p>
        {requested ? (
          <div className="grid grid-cols-2 gap-2">
            <Button size="sm" variant="secondary" className="!h-10 w-full !rounded-[11px]" data-auth="action" onClick={() => setRequestStatus(row.id, "declined")}>Decline</Button>
            <Button data-auth="action" size="sm" className="!h-10 w-full !rounded-[11px]" onClick={() => {
              const chair = markInChair(row.id);
              setNote(chair ? "" : "Every barber is busy, or none have been added in Services yet.");
            }}>Accept</Button>
          </div>
        ) : (
          <Button size="sm" fullWidth className="!h-10 w-full !rounded-[11px]" data-auth="action" leadingIcon={<Check size={15} strokeWidth={2.2} aria-hidden />} onClick={() => completeCut(row)}>Done</Button>
        )}
        {note ? <p role="alert" className="mt-2 text-[12.5px] font-semibold text-[#B42318]">{note}</p> : null}
      </div>
    </article>
  );
}

export function OnlineBookings({ locationId }: { locationId: string }) {
  const { rows, ready } = useChairRequests();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  if (!ready) return null;
  const list = onlineOpenToday(rows, now)
    .filter((row) => requestLocation(row) === locationId)
    .sort((a, b) => Number(b.status === "requested") - Number(a.status === "requested"));
  if (list.length === 0) return null;

  return (
    <section aria-labelledby="seats-online-bookings" className="mt-7 border-t border-line pt-5">
      <div className="mb-3 flex items-center justify-between gap-3 px-1">
        <h2 id="seats-online-bookings" className="text-[18px] font-bold tracking-[-0.02em] text-ink">Online bookings</h2>
        <span className="rounded-full bg-white px-2.5 py-1 text-[12px] font-semibold text-[#57534E] ring-1 ring-inset ring-[#ECEBE8]">{list.length} today</span>
      </div>
      <div className={ONLINE_BOOKING_GRID}>
        {list.map((row) => <OnlineBookingCard key={row.id} row={row} />)}
      </div>
    </section>
  );
}
