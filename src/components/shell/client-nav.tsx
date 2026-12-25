"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type MouseEvent, type ReactNode } from "react";
import { MAIN_TAB_PATHS, clearNavPending, startNavPending } from "@/lib/nav-pending";

function NavPendingClear() {
  const pathname = usePathname() || "/";
  useEffect(() => { clearNavPending(); }, [pathname]);
  return null;
}

function PrefetchMainTabs() {
  const router = useRouter();
  useEffect(() => {
    const run = () => { for (const href of MAIN_TAB_PATHS) router.prefetch(href); };
    const ric = window.requestIdleCallback;
    if (typeof ric === "function") {
      const id = ric(run);
      return () => window.cancelIdleCallback(id);
    }
    const t = window.setTimeout(run, 1);
    return () => window.clearTimeout(t);
  }, [router]);
  return null;
}

/**
 * The kit's Sidebar, MobileTabBar and Button(href) render plain <a href>. This wrapper turns
 * same-origin clicks into client-side navigations so in-memory mock state survives page changes.
 */
function sameOriginNav(e: MouseEvent<HTMLDivElement>) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const a = (e.target as Element).closest("a");
  if (!a || a.target || a.hasAttribute("download")) return null;
  const href = a.getAttribute("href");
  if (!href || href === "#" || href.startsWith("#")) return null;
  const url = new URL(a.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  return url;
}

export function ClientNav({ children, className }: { children: ReactNode; className?: string }) {
  const router = useRouter();
  function onClickCapture(e: MouseEvent<HTMLDivElement>) {
    const url = sameOriginNav(e);
    if (!url) return;
    // Capture runs before Next <Link> calls preventDefault, so the Sales pill can spin too.
    startNavPending(url.pathname + url.search, window.location.pathname + window.location.search);
  }
  function onClick(e: MouseEvent<HTMLDivElement>) {
    if (e.defaultPrevented) return;
    const url = sameOriginNav(e);
    if (!url) return;
    e.preventDefault();
    router.push(url.pathname + url.search + url.hash);
  }
  return (
    <div className={className} onClickCapture={onClickCapture} onClick={onClick}>
      <NavPendingClear />
      <PrefetchMainTabs />
      {children}
    </div>
  );
}
