"use client";

import { Loader2 } from "lucide-react";
import { useSyncExternalStore } from "react";
import { getNavPending, subscribeNavPending } from "@/lib/nav-pending";

/** Subtle ink/grey spinner that replaces a tapped nav icon while the route is in flight. */
export function NavSpinner({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <span role="status" aria-label="Loading" className={`inline-flex items-center justify-center ${className ?? ""}`}>
      <Loader2 size={size} strokeWidth={2.2} className="animate-spin text-current opacity-70" aria-hidden />
    </span>
  );
}

export function useNavPending() {
  return useSyncExternalStore(subscribeNavPending, getNavPending, () => null);
}
