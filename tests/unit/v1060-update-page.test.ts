import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  CHECK_INTERVAL_MS,
  DISMISS_KEY,
  MIN_CHECK_GAP_MS,
  buildIdFromVersionPayload,
  canCheckNow,
  knownBuildId,
  readDismissedBuild,
  shouldPromptUpdate,
  versionCheckUrl,
  writeDismissedBuild,
} from "@/lib/app-update";

describe("v1.0.60 update page compare and dismiss", () => {
  it("TC-UPD-HP-01 a newer deployed build prompts when it has not been skipped", () => {
    expect(shouldPromptUpdate("build-a", "build-b", null)).toBe(true);
  });

  it("TC-UPD-HP-02 the current build does not prompt", () => {
    expect(shouldPromptUpdate("build-a", "build-a", null)).toBe(false);
  });

  it("TC-UPD-HP-03 Skip hides that deployed build for the session", () => {
    expect(shouldPromptUpdate("build-a", "build-b", "build-b")).toBe(false);
    expect(shouldPromptUpdate("build-a", "build-c", "build-b")).toBe(true);
  });

  it("TC-UPD-NEG-01 unknown, blank, or dev build ids never prompt", () => {
    expect(shouldPromptUpdate(null, "build-b", null)).toBe(false);
    expect(shouldPromptUpdate("build-a", null, null)).toBe(false);
    expect(shouldPromptUpdate("dev", "build-b", null)).toBe(false);
    expect(shouldPromptUpdate("build-a", "dev", null)).toBe(false);
    expect(shouldPromptUpdate("", "build-b", null)).toBe(false);
    expect(shouldPromptUpdate("build-a", "  ", null)).toBe(false);
    expect(knownBuildId(undefined)).toBeNull();
    expect(knownBuildId("dev")).toBeNull();
  });

  it("TC-UPD-NEG-02 a failed or incomplete /api/version body is unknown", () => {
    expect(buildIdFromVersionPayload(null)).toBeNull();
    expect(buildIdFromVersionPayload({})).toBeNull();
    expect(buildIdFromVersionPayload({ build: 12 })).toBeNull();
    expect(buildIdFromVersionPayload({ build: "dev" })).toBeNull();
    expect(buildIdFromVersionPayload({ build: "abc123" })).toBe("abc123");
  });

  it("TC-UPD-ODD-01 dismiss is stored in sessionStorage under the skip key", () => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v); },
    };
    writeDismissedBuild(storage, "build-b");
    expect(mem.get(DISMISS_KEY)).toBe("build-b");
    expect(readDismissedBuild(storage)).toBe("build-b");
    writeDismissedBuild(storage, "dev");
    expect(readDismissedBuild(storage)).toBe("build-b");
  });

  it("TC-UPD-ODD-02 checks keep a 10 s gap and a 3 minute interval", () => {
    expect(MIN_CHECK_GAP_MS).toBe(10_000);
    expect(CHECK_INTERVAL_MS).toBe(180_000);
    expect(canCheckNow(0, 1_000)).toBe(true);
    expect(canCheckNow(1_000, 5_000)).toBe(false);
    expect(canCheckNow(1_000, 11_000)).toBe(true);
    expect(versionCheckUrl(42)).toBe("/api/version?_v=42");
  });

  it("TC-UPD-HP-04 root layout mounts the page; service worker cache is v60", () => {
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    expect(layout).toContain("UpdatePrompt");
    const prompt = readFileSync("src/components/pwa/update-prompt.tsx", "utf8");
    expect(prompt).toContain("Update Barbers PH");
    expect(prompt).toContain("cache: \"no-store\"");
    expect(prompt).toContain("versionCheckUrl");
    expect(readFileSync("src/lib/app-update.ts", "utf8")).toContain("/api/version");
    expect(prompt).not.toMatch(/firestore/i);
    const sw = readFileSync("public/sw.js", "utf8");
    expect(sw).toContain('const GEN = "v60"');
    expect(sw).toContain('SKIP_WAITING');
  });
});
