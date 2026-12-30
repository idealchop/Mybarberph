"use client";

import { RiverSmile } from "@/components/shell/brand";
import { cn } from "@river-apps/ui";

const SIZE_CLASS = {
  xs: "h-7 w-7",
  sm: "h-10 w-10",
  md: "h-12 w-12",
} as const;

const MARK_CLASS = {
  xs: "h-3 w-5",
  sm: "h-4 w-7",
  md: "h-5 w-8",
} as const;

/** Exact Smart Refill card highlight for River App customers. */
export const RIVER_CUSTOMER_CARD_CLASS =
  "border-slate-800 bg-slate-100 shadow-[0_8px_24px_rgba(15,23,42,0.08)]";

/** River smile mark in a dark charcoal avatar — shown for River App customers only. */
export function RiverCustomerBadge({
  className,
  size = "sm",
  shape = "circle",
}: {
  className?: string;
  size?: keyof typeof SIZE_CLASS;
  shape?: "circle" | "rounded";
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center bg-slate-900",
        shape === "rounded" ? "rounded-xl" : "rounded-full",
        SIZE_CLASS[size],
        className,
      )}
      aria-label="River App customer"
      title="River App customer"
      data-testid="river-customer-badge"
    >
      <RiverSmile color="#fff" className={MARK_CLASS[size]} />
    </span>
  );
}
