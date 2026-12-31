import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|js|mjs)$/.test(n) ? [p] : [];
  });
}

describe("Only the redesigned Update Barbers PH page offers updates", () => {
  it("no source file renders the old \"Update available\" bar", () => {
    // Comments may mention the old bar; only rendered JSX text counts.
    const hits = files("src").filter((f) => />\s*Update available\s*</.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
    const host = readFileSync("src/components/pwa/pwa-host.tsx", "utf8");
    expect(host).not.toContain("RefreshCw");
    expect(host).not.toContain("setUpdate");
  });

  it("a new service worker taking over never reloads the page by itself", () => {
    const host = readFileSync("src/components/pwa/pwa-host.tsx", "utf8");
    expect(host).not.toContain("location.reload");
    expect(host).not.toContain("atLaunch");
    // The warm-cache listener is fine; the reload-on-controllerchange handler is gone.
    expect(host).not.toContain("onController");
  });

  it("the root layout mounts the full-screen Update Barbers PH page", () => {
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    expect(layout).toContain("<UpdatePrompt />");
    expect(readFileSync("src/components/pwa/update-prompt.tsx", "utf8")).toContain("Update Barbers PH");
  });
});
