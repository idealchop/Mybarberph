"use client";

import { RiverSmile } from "@/components/shell/brand";
import { RiverPartnerHero } from "@/features/settings/river-partner-hero";
import { BUILD_ID } from "@/lib/app-version";
import {
  CHECK_INTERVAL_MS,
  applyAppUpdate,
  buildIdFromVersionPayload,
  canCheckNow,
  knownBuildId,
  readDismissedBuild,
  shouldPromptUpdate,
  versionCheckUrl,
  writeDismissedBuild,
} from "@/lib/app-update";
import { useCallback, useEffect, useRef, useState } from "react";

const LOGO_W = 64;
const LOGO_H = Math.round(LOGO_W * 256 / 472);

function sessionStore(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Full-screen "Update Barbers PH" page. Checks on launch, when the tab is focused or visible,
 * and every 3 minutes (10 s minimum gap). Silent when offline, when either build is unknown,
 * or when the fetch fails. Does not block the first paint: the overlay mounts only after a
 * newer deployed build is confirmed. Never reloads until Update is tapped.
 */
export function UpdatePrompt() {
  const [available, setAvailable] = useState<string | null>(null);
  const lastCheck = useRef(0);
  const inFlight = useRef(false);
  const running = knownBuildId(BUILD_ID);

  const check = useCallback(async () => {
    if (typeof window === "undefined" || typeof fetch !== "function") return;
    if (!running || inFlight.current) return;
    const now = Date.now();
    if (!canCheckNow(lastCheck.current, now)) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    inFlight.current = true;
    lastCheck.current = now;
    try {
      const res = await fetch(versionCheckUrl(now), { cache: "no-store", credentials: "same-origin" });
      if (!res.ok) return;
      const deployed = buildIdFromVersionPayload(await res.json());
      if (!deployed) return;
      if (deployed === running) {
        setAvailable(null);
        return;
      }
      const dismissed = readDismissedBuild(sessionStore());
      setAvailable(shouldPromptUpdate(running, deployed, dismissed) ? deployed : null);
    } catch {
      /* offline or blocked: stay quiet */
    } finally {
      inFlight.current = false;
    }
  }, [running]);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!running) return;
    // First check after paint so the overlay never blocks the opening screen.
    const launch = window.setTimeout(() => void check(), 0);
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    const onFocus = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void check();
    }, CHECK_INTERVAL_MS);
    return () => {
      window.clearTimeout(launch);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
      window.clearInterval(timer);
    };
  }, [check, running]);

  if (!available) return null;

  const skip = () => {
    writeDismissedBuild(sessionStore(), available);
    setAvailable(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-barbers-title"
      aria-describedby="update-barbers-body"
      data-testid="update-prompt"
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-white px-6 py-[max(20px,env(safe-area-inset-top))] pb-[max(16px,env(safe-area-inset-bottom))]"
    >
      <div className="flex w-full max-w-[402px] flex-col items-center gap-6 py-2">
        <div className="flex flex-col items-center gap-2.5">
          <RiverSmile color="#111111" className="block" style={{ width: LOGO_W, height: LOGO_H }} />
          <h1 id="update-barbers-title" className="text-center text-[26px] font-bold leading-[32px] tracking-[-0.02em] text-[#111111] min-[360px]:text-[32px] min-[360px]:leading-[38px]">
            Update Barbers PH
          </h1>
          <p id="update-barbers-body" className="max-w-[340px] text-center text-[16px] font-medium leading-[23px] text-[#8A8A8E]">
            A newer version is available. Update for the latest fixes, or keep going on this one.
          </p>
        </div>

        <div
          className="relative aspect-square w-[min(380px,calc(100vw-48px),max(168px,calc(100dvh-340px)))] overflow-hidden"
          data-testid="update-hero"
        >
          <RiverPartnerHero plain />
        </div>

        <div className="flex w-full flex-none items-center gap-3">
          <button
            type="button"
            onClick={skip}
            aria-label="Skip this update"
            data-testid="update-skip"
            className="h-14 flex-none rounded-full bg-[#F7F7F8] px-[26px] text-[16px] font-bold text-[#111111] shadow-[0_2px_8px_rgba(15,23,42,0.06)] outline-none"
          >
            Skip
          </button>
          <button
            type="button"
            onClick={() => void applyAppUpdate()}
            aria-label="Update now"
            data-testid="update-now"
            className="h-14 min-w-0 flex-1 rounded-full bg-ink text-[17px] font-bold text-on-ink outline-none"
          >
            Update
          </button>
        </div>
      </div>
    </div>
  );
}
