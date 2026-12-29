"use client";
import Link from "next/link";
import { useState } from "react";
import { CalendarCheck, Check, ChevronRight, MapPin, Wallet } from "lucide-react";
import { AppLoader } from "@/components/common/app-loader";
import { Button } from "@/components/common/button";
import { Toggle } from "@/components/common/dialog";
import { RiverIcon } from "@/components/common/river-icon";
import { PageBack } from "@/components/shell/page-back";
import { RiverPartnerHero } from "./river-partner-hero";
import heroStyles from "./river-partner-hero.module.css";
import { useAuthGate } from "@/components/auth/auth-gate-provider";
import { setRiverPartner, useRiverPartner } from "@/lib/river-partner";
import { useSession } from "@/lib/session";
import { useShopLocations } from "@/lib/shop-locations";
import { useShopProfile } from "@/lib/shop-profile";

export function RiverPartnerScreen() {
  const partner = useRiverPartner();
  const shops = useShopLocations();
  const { profile } = useShopProfile();
  const { user } = useSession();
  const { requireAuth } = useAuthGate();
  const [error, setError] = useState("");
  if (!partner.ready) return <AppLoader />;

  const locations = shops.enabled && shops.branches.length
    ? shops.branches.map((b) => ({ id: b.id, name: b.name, detail: b.address || b.area || "" }))
    : [{ id: "home", name: profile.name || "Your barbershop", detail: profile.address || profile.area || "" }];

  const change = (next: boolean) => {
    setError("");
    if (!user) { requireAuth(); return; }
    try { setRiverPartner(next); }
    catch (e) { setError((e as Error).message || "Couldn’t save River Partner. Try again."); }
  };

  return (
    <div className="mx-auto w-full max-w-[402px] px-4 pb-8 pt-4 sm:max-w-[640px] lg:max-w-[960px] lg:px-[30px] lg:pt-6">
      <header className="border-b border-line px-1 pb-4">
        <div className="flex min-w-0 items-center gap-1">
          <PageBack fallback="/settings" />
          <div className="min-w-0">
            <h1 className="text-[28px] font-extrabold leading-[1.15] tracking-[-0.03em]">River Partner</h1>
            <p className="mt-1 text-[14px] font-medium text-muted">Connect your barbershop with the River Mobile App.</p>
          </div>
        </div>
      </header>

      <div className={"mt-5 grid grid-cols-1 gap-4 lg:gap-5 " + heroStyles.layout}>
        <RiverPartnerHero name={locations[0]?.name || "Your barbershop"} count={locations.length} enabled={partner.enabled} />

        <div className={"flex min-w-0 flex-col gap-4 lg:gap-5 " + heroStyles.side}>
          <section className={"rounded-[22px] border bg-white p-5 sm:p-6 " + (partner.enabled
            ? "border-[#059669] shadow-[0_0_0_4px_rgba(16,185,129,0.10),0_12px_28px_-12px_rgba(5,150,105,0.25)]"
            : "border-[#E7E5E1] shadow-[0_1px_2px_rgba(28,25,23,0.04),0_12px_24px_-12px_rgba(28,25,23,0.12)]")}>
            <span className={"inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-semibold ring-1 ring-inset " + (partner.enabled ? "bg-[#F0FBF5] text-[#047857] ring-[#BFE8D2]" : "bg-[#FAFAF9] text-[#787570] ring-[#E7E5E1]")}>
              <span className={"size-1.5 rounded-full " + (partner.enabled ? "bg-[#059669]" : "bg-[#A8A29E]")} aria-hidden />{partner.enabled ? "River Partner is on" : "River Partner is off"}
            </span>
            <h2 className="mt-4 text-[24px] font-bold leading-tight tracking-[-0.03em]">Let more customers find your shop</h2>
            <p className="mt-2 text-[14px] font-medium leading-6 text-[#57534E]">Turn on River Partner to make all of your shop’s locations accessible in the <b className="font-semibold text-ink">River Mobile App</b>. Customers can find your locations, see your services, and send booking requests.</p>
            <div className="mt-5 flex items-center justify-between gap-4 rounded-[16px] bg-[#FAFAF9] px-4 py-4 ring-1 ring-inset ring-[#EFEEEC]">
              <div className="min-w-0">
                <b className="block text-[14.5px]">Enable River Partner</b>
                <span className="mt-0.5 block text-[12.5px] font-medium leading-5 text-muted">By turning this on, you agree to share your public shop details and all locations with River Mobile.</span>
              </div>
              <Toggle checked={partner.enabled} onChange={change} label="Enable River Partner" />
            </div>
            {error ? <p role="alert" className="mt-3 text-[13px] font-semibold text-[#D92D20]">{error}</p> : null}
            {!profile.name ? <p className="mt-3 text-[12.5px] font-medium text-muted">Add your shop name before customers can find you. <Link href="/settings/edit" className="font-semibold text-ink underline underline-offset-2">Set up shop</Link></p> : null}
            <ul className="mt-5 flex flex-col gap-3 text-[13.5px] font-medium text-[#57534E]">
              <li className="flex items-center gap-2.5"><MapPin size={17} strokeWidth={1.7} className="text-ink" aria-hidden />All current and future locations</li>
              <li className="flex items-center gap-2.5"><CalendarCheck size={17} strokeWidth={1.7} className="text-ink" aria-hidden />Booking requests from River Mobile</li>
              <li className="flex items-center gap-2.5"><Wallet size={17} strokeWidth={1.7} className="text-ink" aria-hidden />Your shop’s E-wallet in Settings</li>
            </ul>
          </section>

          <section className="rounded-[22px] border border-[#E7E5E1] bg-white p-5 shadow-[0_1px_2px_rgba(28,25,23,0.04),0_12px_24px_-12px_rgba(28,25,23,0.12)]">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[16px] font-semibold">Your locations</h2>
              <Link href="/settings/shops" className="inline-flex items-center gap-0.5 text-[12.5px] font-semibold text-muted hover:text-ink">Manage <ChevronRight size={14} aria-hidden /></Link>
            </div>
            <ul className="mt-3 divide-y divide-[#F0EFEC]">
              {locations.map((l) => (
                <li key={l.id} className="flex items-center gap-3 py-3 first:pt-1 last:pb-0">
                  <RiverIcon name="location" size={32} />
                  <span className="min-w-0 flex-1"><b className="block truncate text-[14px]">{l.name}</b>{l.detail ? <small className="block truncate text-[12px] font-medium text-muted">{l.detail}</small> : null}</span>
                  {partner.enabled ? <Check size={16} strokeWidth={2.2} className="flex-none text-[#059669]" aria-label="Available in River Mobile" /> : null}
                </li>
              ))}
            </ul>
          </section>
          <p className={"px-1 text-[12.5px] font-medium leading-5 text-muted " + heroStyles.note}>You can turn River Partner off at any time. This hides your shop from River Mobile and stops new bookings there. Your own shop QR booking page continues to work.</p>
          {partner.enabled ? <div className={heroStyles.note}><Button href="/settings" variant="secondary" fullWidth>Back to Settings</Button></div> : null}
        </div>
      </div>
    </div>
  );
}
