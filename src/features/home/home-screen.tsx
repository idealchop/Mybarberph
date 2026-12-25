"use client";
import { OfflineAsOf } from "@/components/common/offline-banner";
import { cutsLabel } from "@/lib/total-labels";
import { AppLoader } from "@/components/common/app-loader";
import { Sk } from "@/components/common/skeleton";
import { useRemit } from "@/features/sales";
import { EmptyBookings } from "@/components/common/empty-bookings";

import { CoinIcon } from "@river-apps/icons";
import { Plus, ScanLine, User } from "lucide-react";
import { Card, CardHeader, HeroBanner, SectionHeader, StatCard } from "@river-apps/ui";
import { Button } from "@/components/common/button";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { mergeLiveRows } from "@/lib/cut-count";
import { useSalesRows, useSavedHomeSalesRows } from "@/features/sales/use-sales-rows";
import { useAuthGate } from "@/components/auth/auth-gate-provider";
import { useSession } from "@/lib/session";
import { peso } from "@/lib/format";
import { salesReport } from "@/lib/sales-report";
import { ProfitReportCardView, SalesChartCard, useProfitWeekPreview, WEEK_PREVIEW_DAYS } from "@/features/sales";
import { dayBoard, todayKey } from "@/lib/queue-day";
import { elapsedLabel, markInChair, onlineOpenToday, setRequestStatus, todayFigures, useChairRequests, useScopedRequests, type ChairRequest } from "@/lib/chair-bookings";
import { ALL_LOCATIONS, branchName, inLocation, useShopLocations } from "@/lib/shop-locations";
import { useGreeting, useShopProfile } from "@/lib/shop-profile";
import { CompanionCard } from "@/features/companion";
import { LocationSwitcher } from "@/components/shell/location-switcher";
import { NavSpinner, useNavPending } from "@/components/shell/nav-spinner";
import { navPendingMatches } from "@/lib/nav-pending";
import { RiverIcon } from "@/components/common/river-icon";
import { ChevronRight } from "lucide-react";
import { isOwnerCut, ownerCut } from "@/lib/owner-cut";
import { completeCut } from "@/components/transactions/complete-flow";
import { CheckCircle2 } from "lucide-react";
import { asOwnerSplit } from "@/lib/split-view";
import { useShopChairs } from "@/lib/shop-chairs";

const linkCls = "text-[14px] font-bold underline decoration-grey-300 underline-offset-[3px]";
/** Icon-only Scan QR: a rounded square the height of its neighbour button. */
const QR_SM = "relative !size-8 !min-w-0 !rounded-[10px] !p-0 after:absolute after:-inset-1.5 after:content-['']";
const QR_MD = "!size-11 !min-w-0 !rounded-[14px] !p-0";
const PILL = "relative h-8 gap-1 rounded-pill px-2.5 text-[12px] after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']";


function BookingCard({ row, place }: { row: ChairRequest; place?: string }) {
  const who = row.customerLabel || row.contact || "Customer";
  const [note, setNote] = useState("");
  return (
    <article className="min-w-0 rounded-card bg-surface px-3.5 pb-3.5 pt-3 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <b className="block truncate text-[15.5px]">{who}</b>
          <p className="mt-0.5 truncate text-[13px] font-medium text-muted">{row.serviceName} · {row.slotLabel}{place ? ` · ${place}` : ""}</p>
        </div>
        <span className="inline-flex h-[22px] items-center rounded-pill bg-ink px-2 text-[11.5px] font-bold text-on-ink">New</span>
      </div>
      <p className="mt-2 text-[13px] font-semibold text-muted">{row.price ? `${row.ref} · ${peso(row.price)}` : row.ref}</p>
      <div className="mt-3 flex gap-2">
        <Button size="sm" variant="secondary" className="flex-1" data-auth="action" onClick={() => setRequestStatus(row.id, "declined")}>Decline</Button>
        <Button data-auth="action" size="sm" className="flex-1" onClick={() => {
          const chair = markInChair(row.id);
          setNote(chair ? "" : "Every barber is busy, or none have been added in Services yet.");
        }}>Accept</Button>
      </div>
      {note ? <p className="mt-2 text-[13px] font-semibold">{note}</p> : null}
    </article>
  );
}

function Bookings({ rows, loading, max, placeFor, locationId }: { rows: ChairRequest[]; loading: boolean; max: number; placeFor?: (row: ChairRequest) => string; locationId?: string }) {
  const shown = rows.slice(0, max);
  const more = rows.length - shown.length;
  if (loading) return <p className="rounded-card bg-grey-100 px-4 py-3 text-[13.5px] font-semibold text-muted">Loading bookings…</p>;
  return (
    <div className="flex flex-col gap-3">
      {shown.length === 0 ? (
        <EmptyBookings locationId={locationId} />
      ) : (
        <div className="flex flex-col gap-3">
          {shown.map((row) => <BookingCard key={row.id} row={row} place={placeFor?.(row)} />)}
        </div>
      )}
      {more > 0 ? <Link href="/queue?channel=online" className={`${linkCls} self-center py-2`}>See {more} more</Link> : null}
    </div>
  );
}

/** Home matches Laundry.ph: greeting, today hero, three stats, bookings to accept. */
export function HomeScreen() {
  const greeting = useGreeting();
  const { profile } = useShopProfile();
  const shops = useShopLocations();
  const { rows, ready } = useScopedRequests();
  const live = useChairRequests().rows;
  const { chairs } = useShopChairs({ all: true });
  // v1.0.24: today's counts come from the server's whole-Manila-day query (sales-rows, every branch), merged with the
  // live copies (newer wins). The live list is only the newest 300 bookings, so on a busy day it dropped the morning.
  // v1.0.56: one 8-day read feeds today and the week card. The week never starts more than 6 days ago, so today is in it.
  // v1.0.57: paint a saved copy at once (including the old 2-day window) while that 8-day read finishes. Home still
  // polls only the 8-day window.
  const weekRows = useSalesRows(WEEK_PREVIEW_DAYS);
  const savedRows = useSavedHomeSalesRows();
  const homeRows = weekRows ?? savedRows;
  // v1.0.51: one weekly-profit computation for both layouts (mobile + desktop are both in the page).
  const weekly = useProfitWeekPreview(homeRows);
  const counted = useMemo(
    () => mergeLiveRows(homeRows, live).filter((row) => inLocation(row.locationId, shops.enabled, shops.viewingAll, shops.scopeId)),
    [homeRows, live, shops.enabled, shops.viewingAll, shops.scopeId],
  );
  // Owner sees only their split of each cut (split-view.ts); counts are unchanged.
  const split = asOwnerSplit(counted, chairs);
  const figures = todayFigures(split);
  const todayTitle = shops.viewingAll ? `All shops: ${peso(figures.sales)}` : `Today: ${peso(figures.sales)}`;
  const placeFor = shops.viewingAll ? (row: ChairRequest) => branchName(shops.branches, row.locationId) : undefined;
  const fresh = rows.filter((row) => row.channel === "online" && row.status === "requested");
  // v1.0.26: one board for every Home count (queue-day.ts dayBoard), same as the Queue's Current / Completed cards.
  // "waiting" used to come from the live list for ANY day, so a visit left open yesterday showed as waiting today.
  const board = dayBoard(counted, todayKey());
  const busy = rows.filter((row) => row.status === "in_chair" && !isOwnerCut(row)).length;
  const now = useTick(busy > 0);
  // The owner's own walk-in in progress: the hero shows it live with Complete (Jimboy, 2026-10-21).
  const mine = ownerCut(rows);
  // v1.0.26: Customers = served today at the selected location (= the haircut count); it used to count every visit
  // opened today, waiting ones included, so it read 12 next to "11 haircuts".
  const customers = board.done;
  const online = onlineOpenToday(rows).length;
  const remit = useRemit(shops.viewingAll || !shops.enabled ? "all" : shops.scopeId ?? "all");
  // Owner screens show the owner's share only (v1.0.26): `total` is the full price incl. the barbers' part.
  const toClaim = remit.data ? (remit.data.ownerTotal ?? remit.data.total) : 0;
  const todaySales = salesReport(split, 0, "today");
  const aside = !ready ? "" : fresh.length ? `${fresh.length} new` : "Live";
  const { user } = useSession();
  const salesLoading = Boolean(user) && homeRows === null;
  const { requireAuth } = useAuthGate();
  const shopName = profile.name || (user ? "your shop" : "Barbers.ph");
  const needsSetup = Boolean(user) && ready && !profile.name;
  const dayLabel = new Date().toLocaleDateString("en-US", { timeZone: "Asia/Manila", weekday: "long", month: "short", day: "numeric" });

  const brand = (
                <div className="flex min-h-11 min-w-0 items-center gap-2 py-1 pl-1 pr-1.5">
                  <Link href="/settings" aria-label="My Account" className="flex-none">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={profile.logoUrl || "/icons3d/barbers/128/home.webp"} alt="" width={36} height={36} className={`size-9 rounded-[11px] ${profile.logoUrl ? "object-cover ring-1 ring-line" : "bg-grey-50 object-contain p-0.5"}`} />
                  </Link>
                  <span className="flex min-w-0 flex-col leading-[1.2]">
                    <Link href="/settings" className="max-w-[170px] truncate text-[14px] font-extrabold tracking-[-0.01em]">{shopName}</Link>
                    {shops.enabled && shops.branches.length > 1 ? (
                      <LocationSwitcher className="max-w-[170px] text-[11.5px] font-semibold text-muted" value={shops.viewId} allId={ALL_LOCATIONS} loading={remit.loading}
                        label={shops.viewingAll ? "All locations" : shops.branch?.name ?? "Main"} onChange={shops.setView}
                        options={shops.branches.map((b) => ({ id: b.id, name: b.name, sub: b.area || b.address }))} />
                    ) : <span className="max-w-[170px] truncate text-[11.5px] font-semibold text-muted">{profile.area || profile.address.split(",")[0] || "Your shop"}</span>}
                  </span>
                </div>
  );
  if (!ready) return <AppLoader />;
  return (
    <>
      {/* Screen-reader page title (a11y: one h1 per page, both layouts); visually unchanged. */}
      <h1 className="sr-only">Home</h1>
      <div className="mx-auto w-full max-w-[402px] pb-4 lg:hidden">
        <header className="px-4 pt-1">
          <div className="flex h-16 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center">
              {user ? (
                brand
              ) : (
                <button type="button" onClick={() => requireAuth()} className="flex min-h-11 items-center gap-2 rounded-[14px] py-1 pl-1 pr-1.5 text-left">
                  <span aria-hidden className="inline-flex size-9 flex-none items-center justify-center rounded-full bg-grey-100 text-ink"><User size={18} strokeWidth={2.2} /></span>
                  <span className="flex min-w-0 flex-col leading-[1.2]">
                    <span className="text-[13px] font-bold">Sign up or log in</span>
                    <span className="text-[11px] font-medium text-muted">Save your shop</span>
                  </span>
                </button>
              )}
            </div>
            <SalesNavLink />
          </div>
        </header>
        <OfflineAsOf className="px-5" />
        <section className={`relative isolate mx-4 mt-3 flex items-center overflow-hidden rounded-banner px-4 text-on-ink ${liveHero(busy, mine)}`} style={{ height: 150 }}>
          <div className="relative z-10 min-w-0 flex-1">
            <p className="truncate text-[12px] leading-4">
              <span className="font-medium text-on-ink-muted">{greeting}, </span>
              <span className="font-semibold text-on-ink/90">{shopName}</span>
            </p>
            <h2 className="mt-1 text-[18px] font-extrabold leading-[1.15] tracking-[-0.025em]">
              {salesLoading ? <span className="inline-block h-6 w-40 animate-pulse rounded-md bg-white/25" role="status" aria-label="Loading today's sales" /> : todayTitle}
            </h2>
            <p className="mt-0.5 text-[12.5px] font-medium text-on-ink-muted">{cutsLabel(figures.cuts)}</p>
            {mine ? (
              <p className="mt-1.5 flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold" data-testid="owner-cut">
                <span className="live-dot" aria-hidden /><span className="truncate">{mine.serviceName} · {mine.customerLabel || "Walk-in"}</span>
                {mine.startedAt ? <b className="flex-none tabular-nums">{elapsedLabel(mine.startedAt, now)}</b> : null}
              </p>
            ) : null}
            <div className="mt-2.5 flex flex-nowrap items-center gap-1.5">
              {mine ? (
                <Button variant="white" size="sm" className={PILL} leadingIcon={<CheckCircle2 size={14} strokeWidth={2.2} />} onClick={() => completeCut(mine)}>Complete</Button>
              ) : (
                <>
                  {/* v1.0.27: Walk-in + icon-only Scan QR back on the hero (Jimboy); same flows as before v1.0.22. */}
                  <Button href="/queue/new?me=1" variant="white" size="sm" className={PILL} leadingIcon={<Plus size={14} strokeWidth={2} />}>Walk-in</Button>
                  <Button href="/scan" variant="ghost-inverse" size="sm" aria-label="Scan QR" title="Scan QR" className={QR_SM}><ScanLine size={16} strokeWidth={1.9} aria-hidden /></Button>
                </>
              )}
            </div>
          </div>
          <div aria-hidden className="pointer-events-none relative z-0 -mr-2 w-[116px] flex-none">
            {/* eslint-disable-next-line @next/next/no-img-element -- decorative pre-sized local WebP; next/image adds nothing here */}
            <img src="/barber-hero.webp" alt="" width={116} height={111} className="h-auto w-[116px]" /></div>
        </section>
        <div className="mx-4 mt-3 grid grid-cols-3 gap-3">
          <Link href="/queue" aria-label="Customers today" className="block min-w-0 rounded-card"><StatCard className="min-w-0 overflow-hidden px-3 pb-3" label="Customers" value={salesLoading ? <Sk className="mt-1 h-7 w-10" /> : <FitValue full={String(customers)} compact={compactCount(customers)} />} /></Link>
          <Link href="/queue?channel=online" aria-label="Online bookings today" className="block min-w-0 rounded-card"><StatCard className="min-w-0 overflow-hidden px-3 pb-3" label="Online" value={<FitValue full={String(online)} compact={compactCount(online)} />} /></Link>
          <Link href="/sales/profit" aria-label="Cash to claim from barbers" className="block min-w-0 rounded-card"><StatCard className="min-w-0 overflow-hidden px-3 pb-3" label="To Claim" value={remit.loading ? <Sk className="mt-1 h-7 w-20" /> : remit.unavailable ? "–" : <FitValue full={peso(toClaim)} compact={compactPeso(toClaim)} />} /></Link>
        </div>
        <ProfitReportCardView className="mx-4 mt-3" preview={weekly} />
        {needsSetup ? <SetupCard className="mx-4 mt-3" /> : null}
        <CompanionCard className="mx-4 mt-3" />
        <HomeShortcuts className="mx-4 mt-3" />
        <SalesChartCard className="mx-4 mt-3" series={todaySales.series} kind="hour" sales={todaySales.sales} />
        <SectionHeader className="px-5 pb-1 pt-4" title="Bookings to accept" aside={aside} />
        <div className="mx-4"><Bookings rows={fresh} loading={!ready} max={4} placeFor={placeFor} locationId={shops.viewingAll ? undefined : shops.scopeId ?? undefined} /></div>
      </div>

      <div className="mx-auto hidden w-full max-w-[1120px] px-4 pb-6 pt-4 lg:block lg:px-[30px] lg:pt-6">
        <DesktopBar brand={user ? brand : null} onSignIn={user ? undefined : () => requireAuth()} />
        {needsSetup ? <SetupCard className="mt-5" /> : null}
        <div className="mt-5">{/* v1.0.27: hero full width (Today’s barbers card removed) */}
          <HeroBanner
            size="lg"
            eyebrow={`Today · ${dayLabel}`}
            title={`${todayTitle} · ${cutsLabel(figures.cuts)}`}
            className={liveHero(busy, mine, "")}
            titleSize="lg"
            description={mine ? `You’re cutting: ${mine.serviceName} · ${mine.customerLabel || "Walk-in"}${mine.startedAt ? ` · ${elapsedLabel(mine.startedAt, now)}` : ""}` : undefined}
            contentWidth={460}
            actions={
              <div className="flex flex-nowrap items-center gap-2.5">
                {mine ? (
                  <Button variant="white" size="md" leadingIcon={<CheckCircle2 size={18} strokeWidth={2} />} onClick={() => completeCut(mine)}>Complete</Button>
                ) : (
                  <>
                    <Button href="/queue/new?me=1" variant="white" size="md" leadingIcon={<Plus size={18} strokeWidth={1.9} />}>Walk-in</Button>
                    <Button href="/scan" variant="ghost-inverse" size="md" aria-label="Scan QR" title="Scan QR" className={QR_MD}><ScanLine size={19} strokeWidth={1.75} aria-hidden /></Button>
                  </>
                )}
              </div>
            }
            // eslint-disable-next-line @next/next/no-img-element -- decorative pre-sized local WebP
            illustration={<img src="/barber-hero.webp" alt="" width={230} height={220} className="h-auto w-[230px]" />}
            illustrationClassName="right-[30px] top-1/2 -translate-y-1/2"
          />
        </div>
        <div className="mt-5 grid grid-cols-3 gap-5">
          <Link href="/queue" aria-label="Customers today" className="block min-w-0 rounded-card"><StatCard className="pb-3" label="Customers" value={salesLoading ? <Sk className="mt-1 h-7 w-12" /> : String(customers)} /></Link>
          <Link href="/queue?channel=online" aria-label="Online bookings today" className="block min-w-0 rounded-card"><StatCard className="pb-3" label="Online" value={String(online)} /></Link>
          <Link href="/sales?view=barbers" aria-label="Cash to claim from barbers" className="block min-w-0 rounded-card"><StatCard className="pb-3" label="To Claim" value={remit.loading ? <Sk className="mt-1 h-7 w-24" /> : remit.unavailable ? "–" : peso(toClaim)} /></Link>
        </div>
        <ProfitReportCardView className="mt-5" preview={weekly} />
        <CompanionCard className="mt-5" />
        <HomeShortcuts className="mt-5" />
        <SalesChartCard className="mt-5" series={todaySales.series} kind="hour" sales={todaySales.sales} />
        <Card padding="none" className="mt-5 px-[18px] pb-4 pt-4">
          <CardHeader className="mb-3" title="Bookings to accept" subtitle={aside} action={<Link href="/queue?channel=online" className={linkCls}>All bookings</Link>} />
          <Bookings rows={fresh} loading={!ready} max={4} placeFor={placeFor} locationId={shops.viewingAll ? undefined : shops.scopeId ?? undefined} />
        </Card>
      </div>
    </>
  );
}

function SetupCard({ className }: { className?: string }) {
  return (
    <Card padding="none" className={`flex items-center justify-between gap-3 px-4 py-3.5 ${className ?? ""}`}>
      <span className="min-w-0">
        <b className="block text-[14.5px]">Set up your shop</b>
        <small className="text-[12.5px] font-semibold text-muted">Add the name, map pin, barbers and prices so customers can book.</small>
      </span>
      <Button href="/settings/edit" size="sm" className="flex-none">Set up</Button>
    </Card>
  );
}

function SalesNavLink() {
  const pending = useNavPending();
  const loading = navPendingMatches("/sales", pending);
  return (
    <Link href="/sales" aria-label="Sales" aria-busy={loading || undefined} className="inline-flex min-h-11 flex-none items-center gap-1.5 rounded-full border border-line py-1 pl-1 pr-3">
      {loading ? <NavSpinner size={22} className="size-[26px] text-ink" /> : <CoinIcon size={26} />}
      <span className="text-[13px] font-bold leading-none text-ink">Sales</span>
    </Link>
  );
}

function DesktopBar({ brand, onSignIn }: { brand: React.ReactNode; onSignIn?: () => void }) {
  return (
    <div className="flex min-h-16 items-center justify-between gap-4 px-1">
      <div className="min-w-0">{brand}</div>
      <div className="flex flex-none items-center gap-3">
        <SalesNavLink />
        {onSignIn ? <Button size="sm" onClick={onSignIn}>Sign up or log in</Button> : null}
      </div>
    </div>
  );
}

/** Ticks every second only while a cut is live. */
function useTick(on: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [on]);
  return now;
}

/** Shortcuts under the Companion card (Jimboy, 2026-10-21). */
export function HomeShortcuts({ className = "" }: { className?: string }) {
  const items = [
    { href: "/settings/shops", icon: "home" as const, title: "Manage shops", sub: "Locations, barbers, QR" },
    { href: "/settings/services", icon: "services" as const, title: "Services", sub: "Prices and payment QR" },
  ];
  return (
    <nav aria-label="Shortcuts" className={`grid grid-cols-2 gap-3 ${className}`}>
      {items.map((it) => (
        <Link key={it.href} href={it.href} className="relative flex min-w-0 flex-col items-start rounded-card bg-surface px-3.5 pb-3 pt-3 shadow-card active:scale-[0.99]">
          <RiverIcon name={it.icon} size={44} />
          <b className="mt-2 block w-full truncate text-[15px] tracking-[-0.01em]">{it.title}</b>
          <small className="block w-full truncate text-[12px] font-semibold text-muted">{it.sub}</small>
          <ChevronRight size={16} className="absolute right-3 top-3.5 text-subtle" aria-hidden />
        </Link>
      ))}
    </nav>
  );
}

/** v1.0.32: one source for the live (cut in progress) hero look, used by the phone and desktop heroes. */
function liveHero(busy: number, mine: unknown, idle = "bg-ink") {
  return busy || mine ? "live-hero" : idle;
}



function compactNum(n: number) {
  const a = Math.abs(n);
  if (a >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`;
  if (a >= 1_000) return `${+(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}
function compactCount(n: number) { return n >= 10_000 ? compactNum(n) : String(n); }
function compactPeso(n: number) { return `₱${compactNum(n)}`; }

/** v1.0.32: phone stat value that never overflows its card: shrinks by length, then switches to compact (₱22.8k). */
function FitValue({ full, compact }: { full: string; compact: string }) {
  const text = full.length > 8 ? compact : full;
  const size = text.length <= 5 ? "text-[20px]" : text.length <= 7 ? "text-[17px]" : "text-[15px]";
  return <span title={full} aria-label={full} className={`block max-w-full truncate tabular-nums ${size}`}>{text}</span>;
}
