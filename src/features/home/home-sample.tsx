"use client";

import { Sk } from "@/components/common/skeleton";
import { Button } from "@/components/common/button";
import { HomeShortcuts } from "@/features/home/home-screen";
import { ProfitReportCardView, SalesChartCard } from "@/features/sales";
import { peso } from "@/lib/format";
import { weekBounds } from "@/lib/profit-report";
import { useGreeting } from "@/lib/shop-profile";
import { cutsLabel } from "@/lib/total-labels";
import { CoinIcon } from "@river-apps/icons";
import { SectionHeader, StatCard } from "@river-apps/ui";
import { Plus, ScanLine } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

/** Local picture of a busy owner home. Open /home/preview while developing. Not a shop. */
const SHOP = "Blurry Hair Studio";
const TODAY_CENTAVOS = 864_000;
const CUTS = 32;
const CUSTOMERS = 32;
const ONLINE = 6;
const TO_CLAIM = 1_428_000;
/** Owner share per day, Monday → Sunday, pesos. Today is the last cell. */
const DAY_PESOS = [4200, 5100, 3800, 6400, 8900, 11200, 8640];

const HOURS: { label: string; orders: number; sales: number }[] = [
  { label: "9 AM", orders: 2, sales: 360 },
  { label: "10 AM", orders: 4, sales: 820 },
  { label: "11 AM", orders: 5, sales: 1100 },
  { label: "12 PM", orders: 3, sales: 640 },
  { label: "1 PM", orders: 4, sales: 900 },
  { label: "2 PM", orders: 6, sales: 1480 },
  { label: "3 PM", orders: 5, sales: 1320 },
  { label: "4 PM", orders: 2, sales: 540 },
  { label: "5 PM", orders: 1, sales: 180 },
];

const BOOKINGS = [
  { who: "Marco Reyes", line: "Haircut · 2:30 PM · San Antonio", meta: "BK-1842 · ₱180" },
  { who: "Ana Cruz", line: "Haircut + beard · 3:00 PM · San Antonio", meta: "BK-1843 · ₱250" },
  { who: "Luis Santos", line: "Kids cut · 3:15 PM · San Antonio", meta: "BK-1844 · ₱150" },
  { who: "Paolo Diaz", line: "Haircut · 4:00 PM · San Antonio", meta: "BK-1846 · ₱180" },
];

export function HomeSample() {
  const greeting = useGreeting();
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setLoaded(true), 1400);
    return () => window.clearTimeout(t);
  }, []);
  const weekly = useMemo(() => sampleWeek(), []);

  return (
    <div className="mx-auto w-full max-w-[402px] pb-4">
      <h1 className="sr-only">Home</h1>
      <header className="px-4 pt-1">
        <div className="flex h-16 items-center justify-between gap-2">
          <div className="flex min-h-11 min-w-0 items-center gap-2 py-1 pl-1 pr-1.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons3d/barbers/128/home.webp" alt="" width={36} height={36} className="size-9 rounded-[11px] bg-grey-50 object-contain p-0.5" />
            <span className="flex min-w-0 flex-col leading-[1.2]">
              <span className="max-w-[170px] truncate text-[14px] font-extrabold tracking-[-0.01em]">{SHOP}</span>
              <span className="max-w-[170px] truncate text-[11.5px] font-semibold text-muted">San Antonio · sample</span>
            </span>
          </div>
          <Link href="/sales" aria-label="Sales" className="inline-flex min-h-11 flex-none items-center gap-1.5 rounded-full border border-line py-1 pl-1 pr-3">
            <CoinIcon size={26} />
            <span className="text-[13px] font-bold leading-none text-ink">Sales</span>
          </Link>
        </div>
      </header>

      <section className="relative isolate mx-4 mt-3 flex items-center overflow-hidden rounded-banner bg-ink px-4 text-on-ink" style={{ height: 150 }}>
        <div className="relative z-10 min-w-0 flex-1">
          <p className="truncate text-[12px] leading-4">
            <span className="font-medium text-on-ink-muted">{greeting}, </span>
            <span className="font-semibold text-on-ink/90">{SHOP}</span>
          </p>
          <h2 className="mt-1 text-[18px] font-extrabold leading-[1.15] tracking-[-0.025em]">
            {loaded ? `Today: ${peso(TODAY_CENTAVOS)}` : <span className="inline-block h-6 w-40 animate-pulse rounded-md bg-white/25" role="status" aria-label="Loading today's sales" />}
          </h2>
          <p className="mt-0.5 text-[12.5px] font-medium text-on-ink-muted">{loaded ? cutsLabel(CUTS) : "\u00a0"}</p>
          <div className="mt-2.5 flex flex-nowrap items-center gap-1.5">
            <Button href="/queue/new?me=1" variant="white" size="sm" className="relative h-8 gap-1 rounded-pill px-2.5 text-[12px]" leadingIcon={<Plus size={14} strokeWidth={2} />}>Walk-in</Button>
            <Button href="/scan" variant="ghost-inverse" size="sm" aria-label="Scan QR" className="relative !size-8 !min-w-0 !rounded-[10px] !p-0"><ScanLine size={16} strokeWidth={1.9} aria-hidden /></Button>
          </div>
        </div>
        <div aria-hidden className="pointer-events-none relative z-0 -mr-2 w-[116px] flex-none">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/barber-hero.webp" alt="" width={116} height={111} className="h-auto w-[116px]" />
        </div>
      </section>

      <div className="mx-4 mt-3 grid grid-cols-3 gap-3">
        <StatCard className="min-w-0 overflow-hidden px-3 pb-3" label="Customers" value={loaded ? String(CUSTOMERS) : <Sk className="mt-1 h-7 w-10" />} />
        <StatCard className="min-w-0 overflow-hidden px-3 pb-3" label="Online" value={String(ONLINE)} />
        <StatCard className="min-w-0 overflow-hidden px-3 pb-3" label="To Claim" value={loaded ? peso(TO_CLAIM) : <Sk className="mt-1 h-7 w-20" />} />
      </div>

      {loaded ? <ProfitReportCardView className="mx-4 mt-3" preview={weekly} /> : (
        <div className="mx-4 mt-3 rounded-card bg-surface px-4 pb-3.5 pt-4 shadow-card" role="status" aria-label="Loading amounts">
          <Sk className="h-3 w-28" />
          <Sk className="mt-3 h-8 w-36" />
          <div className="mt-4 grid grid-cols-7 gap-1">{Array.from({ length: 7 }, (_, i) => <Sk key={i} className="h-[58px]" />)}</div>
          <p className="mt-3 text-[12.5px] font-semibold text-muted">Loading amounts…</p>
        </div>
      )}

      <HomeShortcuts className="mx-4 mt-3" />
      {loaded ? (
        <SalesChartCard
          className="mx-4 mt-3"
          kind="hour"
          sales={TODAY_CENTAVOS}
          series={HOURS.map((h) => ({ label: h.label, orders: h.orders, salesCentavos: h.sales * 100, detail: "" }))}
        />
      ) : (
        <div className="mx-4 mt-3 rounded-card bg-surface px-4 py-4 shadow-card">
          <Sk className="h-4 w-32" />
          <Sk className="mt-3 h-[132px]" />
        </div>
      )}

      <SectionHeader className="px-5 pb-1 pt-4" title="Bookings to accept" aside={loaded ? "9 new" : ""} />
      <div className="mx-4 flex flex-col gap-3">
        {loaded ? BOOKINGS.map((b) => (
          <article key={b.who} className="min-w-0 rounded-card bg-surface px-3.5 pb-3.5 pt-3 shadow-card">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <b className="block truncate text-[15.5px]">{b.who}</b>
                <p className="mt-0.5 truncate text-[13px] font-medium text-muted">{b.line}</p>
              </div>
              <span className="inline-flex h-[22px] items-center rounded-pill bg-ink px-2 text-[11.5px] font-bold text-on-ink">New</span>
            </div>
            <p className="mt-2 text-[13px] font-semibold text-muted">{b.meta}</p>
            <div className="mt-3 flex gap-2">
              <Button size="sm" variant="secondary" className="flex-1">Decline</Button>
              <Button size="sm" className="flex-1">Accept</Button>
            </div>
          </article>
        )) : <p className="rounded-card bg-grey-100 px-4 py-3 text-[13.5px] font-semibold text-muted">Loading bookings…</p>}
        {loaded ? <p className="self-center py-2 text-[14px] font-bold text-muted">5 more waiting</p> : null}
      </div>
    </div>
  );
}

function sampleWeek() {
  const bounds = weekBounds(0);
  const todayKey = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const daily = bounds.days.map((d, i) => (d.key === todayKey ? TODAY_CENTAVOS : (DAY_PESOS[i] ?? 0) * 100));
  const total = daily.reduce((s, n) => s + n, 0);
  const claimMap = new Map<string, { open: number; claimed: number; openOwner: number }>();
  const cells = bounds.days.map((d, i) => {
    const n = daily[i] ?? 0;
    const today = d.key === todayKey;
    const future = d.key > todayKey;
    const open = !future && (today || i === bounds.days.findIndex((x) => x.key === todayKey) - 1);
    return { ...d, n, future, today, st: future || !n ? null : open ? "open" as const : "claimed" as const, open: open ? n : 0 };
  });
  return {
    report: { ...bounds, rows: [], daily, total },
    cells,
    toClaim: cells.reduce((s, c) => s + c.open, 0),
    claimMap,
    remitUnavailable: false,
  };
}
