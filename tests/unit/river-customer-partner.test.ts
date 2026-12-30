import { describe, expect, it } from "vitest";
import { isRiverSource } from "@/lib/river-status";
import { PLANS, WALKIN_LIMIT_MESSAGE } from "@/lib/plans";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("River vs Owner customer classification & Partner plan", () => {
  it("marks only explicit River Mobile sources as River App customers", () => {
    for (const s of ["river_mobile", "river", "river_mobile_api", "river-mobile"]) {
      expect(isRiverSource(s)).toBe(true);
    }
    for (const s of [undefined, null, "", "qr", "online", "online_link", "walk-in", "manual", "shop"]) {
      expect(isRiverSource(s)).toBe(false);
    }
  });

  it("leads Partner plan copy with Unlimited River customers and clarifies own-customer limit", () => {
    const partner = PLANS.find((p) => p.id === "partner")!;
    expect(partner.detail.toLowerCase()).toContain("unlimited river customers");
    expect(WALKIN_LIMIT_MESSAGE.toLowerCase()).toContain("river customers are unlimited");

    const billingSrc = readFileSync(join(process.cwd(), "src/features/settings/billing-screen.tsx"), "utf8");
    expect(billingSrc).toContain('"Unlimited River customers"');
    expect(billingSrc).toContain("of your own customers per day");
  });

  it("excludes River sources from Partner walk-in limit checks on both client and server", () => {
    const serverSrc = readFileSync(join(process.cwd(), "src/lib/server/shops.ts"), "utf8");
    expect(serverSrc).toContain('b.channel === "walk-in" && !isRiverSource(b.source)');
    expect(serverSrc).toContain('!prev && clean.channel === "walk-in" && !isRiverSource(clean.source)');

    const clientSrc = readFileSync(join(process.cwd(), "src/lib/walkin-limit.ts"), "utf8");
    expect(clientSrc).toContain('b.channel === "walk-in" && !isRiverSource(b.source)');
  });
});
