import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { showWaitingAndHistory } from "@/lib/barber-home";

describe("barber home waiting list", () => {
  it("hides the list while a haircut is in the chair", () => {
    expect(showWaitingAndHistory(undefined)).toBe(true);
    expect(showWaitingAndHistory({ status: "in_chair" })).toBe(false);
    expect(showWaitingAndHistory({ status: "done" })).toBe(true);
    expect(showWaitingAndHistory({ status: "cancelled" })).toBe(true);
  });
  it("shows Waiting only when someone is booked, and keeps History on My sales", () => {
    const home = readFileSync("src/features/barber/barber-link-screen.tsx", "utf8");
    const sales = readFileSync("src/features/barber/barber-self.tsx", "utf8");
    expect(home).toContain("showWaitingAndHistory(current) && waiting.length > 0");
    expect(home).not.toContain("No one waiting");
    expect(home).toContain("onHistory={() => setHistory(true)}");
    expect(home).not.toContain(">History</Button>");
    expect(sales).toContain(">History</Button>");
  });
});
