import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { activeKeyFor } from "@/components/shell/nav";
import { pendingNavKey } from "@/lib/nav-pending";
import { amountToCentavos, availableWallet, parseRiverPartner, parseWallet } from "@/lib/river-partner-model";

describe("owner navigation", () => {
  it("lists Home, Seats and Settings in that order", () => {
    const nav = readFileSync("src/components/shell/nav.tsx", "utf8");
    const labels = [...nav.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]);
    expect(labels).toEqual(["Home", "Seats", "Settings"]);
  });
  it("highlights Settings on Settings and its subpages", () => {
    expect(activeKeyFor("/settings")).toBe("settings");
    expect(activeKeyFor("/settings/river-partner")).toBe("settings");
    expect(pendingNavKey("/settings")).toBe("settings");
    expect(activeKeyFor("/settings-other")).toBeUndefined();
  });
});

describe("River Partner and E-wallet state", () => {
  it("River Partner is on by default until the owner turns it off", () => {
    expect(parseRiverPartner(null).enabled).toBe(true);
    expect(parseRiverPartner("broken").enabled).toBe(true);
    expect(parseRiverPartner("{}").enabled).toBe(true);
    expect(parseRiverPartner('{"enabled":true}').enabled).toBe(true);
    // Explicit off stays off.
    expect(parseRiverPartner('{"enabled":false}').enabled).toBe(false);
  });
  it("validates amounts and reserves pending withdrawals", () => {
    expect(amountToCentavos("125.50")).toBe(12550);
    expect(amountToCentavos("0")).toBeNull();
    expect(amountToCentavos("-5")).toBeNull();
    expect(amountToCentavos("1.234")).toBeNull();
    expect(amountToCentavos("100001")).toBeNull();
    const w = parseWallet(JSON.stringify({
      balanceCentavos: 10000,
      transactions: [
        { id: "1", type: "withdraw", amountCentavos: 3000, method: "GCash", status: "pending", createdAt: 1 },
        { id: "2", type: "withdraw", amountCentavos: 2000, method: "Maya", status: "cancelled", createdAt: 2 },
        { id: "3", type: "load", amountCentavos: 5000, method: "GCash", status: "pending", createdAt: 3 },
      ],
    }));
    expect(availableWallet(w)).toBe(7000);
    expect(parseWallet(null)).toEqual({ balanceCentavos: 0, transactions: [] });
  });
});
