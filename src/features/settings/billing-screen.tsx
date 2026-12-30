"use client";

import { Check } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { peso } from "@/lib/format";
import { Button } from "@/components/common/button";
import { PageBack } from "@/components/shell/page-back";
import { api, refreshCloud, useCloud } from "@/lib/cloud";
import { isPlanUnavailable, ONE_TIME_UNAVAILABLE_MESSAGE, PARTNER_WALKINS_PER_DAY, PLANS, normalizePlan, planInfo, type Plan, type PlanId } from "@/lib/plans";
import { useTier } from "@/lib/tier";

/** Plans come from the shop record. Paid plans go through PayMongo checkout; the plan changes only after payment. */
export function BillingScreen() {
  const { plan: rawPlan } = useTier();
  const plan = normalizePlan(rawPlan);
  const cloud = useCloud();
  const params = useSearchParams();
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState<PlanId | null>(null);
  const status = params.get("status");
  const [note, setNote] = useState(status === "success" ? "Payment received. Your plan updates as soon as PayMongo confirms it." : status === "cancel" ? "Checkout was cancelled. Nothing was charged." : "");

  useEffect(() => {
    fetch("/api/billing/status").then((r) => r.json()).then((d) => setConfigured(Boolean(d.paymongo))).catch(() => setConfigured(false));
  }, []);
  useEffect(() => { if (status === "success") void refreshCloud(); }, [status]);

  async function checkout(id: PlanId) {
    if (isPlanUnavailable(id)) { setNote(ONE_TIME_UNAVAILABLE_MESSAGE); return; }
    setBusy(id);
    setNote("");
    try {
      const d = await api("/api/billing/checkout", { method: "POST", body: JSON.stringify({ plan: id }) });
      window.location.assign(d.checkoutUrl);
    } catch (e) {
      setNote((e as Error).message);
      setBusy(null);
    }
  }

  const renews = plan === "pro_499" && cloud.shop?.planRenewsAt
    ? new Date(cloud.shop.planRenewsAt).toLocaleDateString("en-US", { timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric" })
    : "";

  return (
    <div className="mx-auto w-full max-w-[402px] px-4 pb-8 pt-4 sm:max-w-[640px] md:max-w-[960px] lg:max-w-[1040px] lg:px-[30px] lg:pt-6">
      <header className="border-b border-line px-1 pb-4">
        <div className="flex min-w-0 items-start gap-1">
          <PageBack fallback="/settings" />
          <div className="min-w-0 flex-1">
            <h1 className="text-[28px] font-extrabold leading-[1.15] tracking-[-0.03em]">Plan &amp; billing</h1>
            <p className="mt-1 text-[14px] font-medium text-muted">Partner is where every shop starts. Pro adds every feature.</p>
          </div>
        </div>
      </header>
      {toast ? <p role="status" className="fixed inset-x-0 bottom-24 z-[90] mx-auto w-fit rounded-pill bg-ink px-4 py-2 text-[13px] font-bold text-on-ink shadow-card">{toast}</p> : null}
      <ul aria-label="Plans" className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 lg:gap-5">
        {PLANS.map((p) => {
          const on = plan === p.id;
          const unavailable = !on && isPlanUnavailable(p.id);
          const d = DISPLAY[p.id];
          return (
            <li key={p.id} aria-current={on ? "true" : undefined}
              className={"flex h-full min-w-0 flex-col rounded-[22px] border bg-white p-5 text-ink transition-[border-color,box-shadow] duration-200 sm:p-6 " + (on
                ? "border-[#059669] shadow-[0_1px_2px_rgba(6,78,59,0.08),0_0_0_4px_rgba(16,185,129,0.10),0_12px_28px_-12px_rgba(5,150,105,0.32),0_28px_48px_-28px_rgba(5,150,105,0.30)]"
                : unavailable ? "!bg-[#F7F7F6] border-[#E7E5E1] !text-[#787570] shadow-none [&_b]:text-[#787570] [&_li]:opacity-75"
                : "border-[#E7E5E1] shadow-[0_1px_1px_rgba(28,25,23,0.03),0_2px_4px_-1px_rgba(28,25,23,0.04),0_12px_24px_-12px_rgba(28,25,23,0.12),0_24px_40px_-24px_rgba(28,25,23,0.12)]")} >
              <div className="flex items-start justify-between gap-3">
                <h2 className="min-w-0 text-[18px] font-semibold leading-7 tracking-[-0.025em]">{p.title}</h2>
                {on ? (
                  <span className="inline-flex h-7 flex-none items-center gap-1.5 whitespace-nowrap rounded-full bg-[#F0FBF5] px-2.5 text-[11.5px] font-semibold text-[#047857] ring-1 ring-inset ring-[#BFE8D2]">
                    <span className="size-1.5 rounded-full bg-[#059669]" aria-hidden /> Current plan
                  </span>
                ) : unavailable ? (
                  <span className="inline-flex h-7 flex-none items-center whitespace-nowrap rounded-full bg-[#EEEDEB] px-2.5 text-[11.5px] font-semibold text-[#787570] ring-1 ring-inset ring-[#E2E0DC]">Unavailable</span>
                ) : (
                  <span className="inline-flex h-7 flex-none items-center whitespace-nowrap rounded-full bg-[#FAFAF9] px-2.5 text-[11.5px] font-semibold text-[#787570] ring-1 ring-inset ring-[#E7E5E1]">{d.eyebrow}</span>
                )}
              </div>
              <p className="mt-1.5 text-[13.5px] font-medium leading-5 text-[#787570]">{d.summary}</p>
              <div className="mt-5 flex min-h-[46px] flex-wrap items-baseline gap-x-2 gap-y-1">
                {p.id === "partner" ? (
                  <>
                    <b className="text-[30px] font-bold leading-[1.2] tracking-[-0.035em]">Entry plan</b>
                    <span className="text-[13px] font-medium text-[#787570]">for 1 location</span>
                  </>
                ) : (
                  <>
                    <b className="text-[38px] font-bold leading-none tracking-[-0.04em] tabular-nums">{peso(p.amountCentavos as Parameters<typeof peso>[0])}</b>
                    <span className="text-[13px] font-medium text-[#787570]">{d.cadence}</span>
                    {p.wasPrice ? <s className="text-[13px] font-medium text-[#A1A1AA] tabular-nums" aria-label={"Was " + p.wasPrice}>{p.wasPrice}</s> : null}
                  </>
                )}
              </div>
              <ul className="mb-6 mt-5 flex flex-col gap-3 border-t border-[#F0EFEC] pt-5" aria-label={p.title + " includes"}>
                {features(p).map((f, i) => (
                  <li key={f} className="flex items-start gap-2.5 text-[13.5px] leading-5">
                    <span className={"mt-px inline-flex size-[18px] flex-none items-center justify-center rounded-full " + (on ? "bg-[#E8F7EF] text-[#047857]" : "bg-[#F4F4F2] text-[#57534E]")} aria-hidden><Check size={11} strokeWidth={2.5} /></span>
                    <span className={i === 0 ? "font-semibold text-ink" : "font-medium text-[#57534E]"}>{f}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-auto min-h-11 w-full">
                {on ? (
                  <Button fullWidth className="!h-11 w-full" variant="secondary" leadingIcon={<Check size={16} />} disabled>
                    {p.id === "pro_499" && renews ? "Current · renews " + renews : "Current plan"}
                  </Button>
                ) : unavailable ? (
                  <Button fullWidth variant="secondary" className="!h-11 w-full !cursor-not-allowed !bg-[#EEEDEB] !text-[#787570] !shadow-none" disabled>
                    Unavailable
                  </Button>
                ) : p.amountCentavos > 0 ? (
                  <Button fullWidth data-auth="action" className="!h-11 w-full" disabled={busy !== null} onClick={() => { if (!configured) { setToast("Coming soon"); window.setTimeout(() => setToast(""), 1800); return; } void checkout(p.id); }}>
                    {busy === p.id ? "Opening checkout…" : "Get " + p.title}
                  </Button>
                ) : (
                  <p className="flex h-11 w-full items-center justify-center rounded-pill bg-[#FAFAF9] px-4 text-center text-[13px] font-medium text-[#787570]">Entry plan for every shop</p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {note ? <p className="mt-4 rounded-[18px] bg-grey-100 px-4 py-3 text-[13.5px] font-semibold">{note}</p> : null}
    </div>
  );
}

const DISPLAY: Record<PlanId, { eyebrow: string; cadence: string; summary: string }> = {
  partner: { eyebrow: "Starter", cadence: "", summary: "Bookings and the queue for one shop." },
  pro_499: { eyebrow: "Monthly", cadence: "/mo per location", summary: "All features, billed monthly." },
  lifetime_5: { eyebrow: "One-time", cadence: "one-time", summary: "All features for up to 10 locations." },
  lifetime_unlimited: { eyebrow: "One-time", cadence: "one-time", summary: "All features for 20 or more locations." },
};

function features(p: Plan): string[] {
  const plan = planInfo(p.id);
  const locations = plan.maxLocations === Infinity ? "Unlimited locations" : plan.maxLocations === 1 ? "1 location" : "Up to " + plan.maxLocations + " locations";
  if (p.id === "partner") return [
    "Unlimited River customers",
    locations,
    "Up to " + PARTNER_WALKINS_PER_DAY + " of your own customers per day",
    "Queue",
    "Shop settings",
  ];
  return [
    locations,
    "Unlimited walk-ins",
    "Shop QR code",
    "Chairs and barber links",
    "Sales",
  ];
}
