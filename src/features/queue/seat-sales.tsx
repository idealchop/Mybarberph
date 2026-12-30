"use client";
import { useMemo, useState } from "react";
import { UserRound } from "lucide-react";
import { RangeChips } from "@/features/sales/sales-parts";
import { useSalesRows } from "@/features/sales/use-sales-rows";
import { useChairRequests, type ChairRequest } from "@/lib/chair-bookings";
import { cutBarberId, isFinishedCut, mergeLiveRows } from "@/lib/cut-count";
import { sharePct, splitIncome, tipOf, visitPct } from "@/lib/income-split";
import { inRange } from "@/lib/sales-stats";
import { rangeFetchDays, type SalesRange } from "@/lib/sales-report";
import { DAY_RANGES } from "@/lib/sales-report";
import { peso } from "@/lib/format";
import { payMethodLabel } from "@/lib/pay-split";
import { chairBarberName, type ShopChair } from "@/lib/shop-chairs";
import { RiverCustomerBadge } from "@/components/common/river-customer-badge";
import { isRiverSource } from "@/lib/river-status";
import { seatLocation, type OwnerSeat } from "@/lib/owner-seats";

const when = (ms?: number) => (ms ? new Date(ms).toLocaleString("en-US", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");

/**
 * Sales history of the barber assigned to a seat, at the seat's location. Same source and rules as the barber
 * profile and Sales: the server sales window merged with live visits, finished cuts only, split per visit.
 */
export function SeatSales({ seat, barber }: { seat: OwnerSeat; barber?: ShopChair }) {
  const [range, setRange] = useState<SalesRange>("week");
  const deep = useSalesRows(rangeFetchDays(range));
  const live = useChairRequests();
  const rows = useMemo(() => mergeLiveRows(deep, live.rows), [deep, live.rows]);
  const loc = seatLocation(seat);
  const myId = barber ? barber.barberId || barber.id : "";
  const pctNow = sharePct(barber);

  const mine = useMemo(() => {
    if (!barber) return [];
    return inRange(rows, range, loc)
      .filter((r) => isFinishedCut(r) && cutBarberId(r) === myId)
      .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
  }, [rows, range, loc, barber, myId]);

  if (!barber) {
    return (
      <div className="mt-4 rounded-[18px] border border-dashed border-[#E7E5E1] bg-[#FAFAF9] px-5 py-8 text-center">
        <span className="mx-auto inline-flex size-14 items-center justify-center rounded-full bg-white text-[#A8A29E] ring-1 ring-inset ring-[#E7E5E1]"><UserRound size={26} strokeWidth={1.5} aria-hidden /></span>
        <b className="mt-3 block text-[15px]">No barber assigned</b>
        <p className="mt-1 text-[13px] font-medium text-muted">Assign a barber to this seat in Settings to see their sales history here.</p>
      </div>
    );
  }

  const sales = mine.reduce((s, r) => s + (r.price || 0), 0);
  const barberPart = mine.reduce((s, r) => { const v = visitPct(r, pctNow); return s + (v == null ? 0 : splitIncome(r.price || 0, v).barber); }, 0);
  const tips = mine.reduce((s, r) => s + tipOf(r), 0);
  const loading = deep === null && !live.ready;

  return (
    <div className="flex flex-col gap-3 pb-2 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 truncate text-[13.5px] font-semibold">{chairBarberName(barber)}<span className="font-medium text-muted"> · {pctNow == null ? "No split" : `${pctNow}% barber`}</span></p>
        <RangeChips value={range} onChange={setRange} ranges={DAY_RANGES} />
      </div>

      <section aria-label="Sales summary" className="rounded-[18px] bg-ink px-4 py-3.5 text-on-ink">
        <p className="text-[12px] font-semibold text-on-ink-muted">Total sales</p>
        <b className="block text-[26px] leading-tight tracking-[-0.02em] tabular-nums">{loading ? "–" : peso(sales)}</b>
        <p className="mt-1 text-[12.5px] font-semibold text-on-ink-muted">
          {pctNow == null && barberPart === 0 ? "No split is set" : `Barber ${peso(barberPart)} · Shop ${peso(sales - barberPart)}`}
          {tips ? ` · Tips ${peso(tips)} (all barber)` : ""}
        </p>
      </section>

      <div className="grid grid-cols-3 gap-2 [&>*]:min-w-0">
        {[["Haircuts", String(mine.length)], ["Barber share", peso(barberPart)], ["Shop share", peso(sales - barberPart)]].map(([k, v]) => (
          <div key={k} className="rounded-[14px] bg-grey-100 px-3 py-2.5">
            <p className="truncate text-[11.5px] font-semibold text-muted">{k}</p>
            <b className="block truncate text-[15px] tabular-nums">{loading ? "–" : v}</b>
          </div>
        ))}
      </div>

      {loading ? (
        <p className="rounded-[16px] bg-grey-50 px-4 py-6 text-center text-[13px] font-semibold text-muted">Loading sales…</p>
      ) : mine.length === 0 ? (
        <p className="rounded-[16px] bg-grey-50 px-4 py-6 text-center text-[13px] font-semibold text-muted">No finished haircuts in this range.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-[16px] border border-line" aria-label="Sales history">
          {mine.map((r) => <SaleRow key={r.id} row={r} pctNow={pctNow} />)}
        </ul>
      )}
    </div>
  );
}

function SaleRow({ row, pctNow }: { row: ChairRequest; pctNow: number | null }) {
  const who = row.customerLabel?.trim() && row.customerLabel.trim().toLowerCase() !== "walk-in" ? row.customerLabel.trim() : row.contact?.trim() || "Walk-in";
  const pct = visitPct(row, pctNow);
  const part = pct == null ? null : splitIncome(row.price || 0, pct).barber;
  const tip = tipOf(row);
  const paid = row.paid ? `Paid · ${payMethodLabel(row) ?? "Cash"}` : "";
  const river = isRiverSource(row.source);
  return (
    <li data-river-app={river ? "true" : undefined} className={"flex items-center gap-3 px-3.5 py-3 " + (river ? "bg-slate-100" : "")}>
      {river ? <RiverCustomerBadge size="xs" /> : null}
      <span className="min-w-0 flex-1 leading-[1.3]">
        <b className="block truncate text-[14px]">{who}</b>
        <small className="block truncate text-[12px] font-semibold text-muted">{[row.serviceName, when(row.completedAt), paid].filter(Boolean).join(" · ")}</small>
      </span>
      <span className="flex-none text-right leading-tight">
        <b className="block text-[14.5px] tabular-nums">{peso(row.price || 0)}</b>
        <small className="block text-[11.5px] font-semibold text-muted tabular-nums">{[part == null ? "" : `Barber ${peso(part)}`, tip ? `Tip ${peso(tip)}` : ""].filter(Boolean).join(" · ")}</small>
      </span>
    </li>
  );
}
