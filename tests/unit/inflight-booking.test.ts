import { describe, expect, it } from "vitest";
import type { ChairRequest } from "@/lib/booking-types";
import { preferInflightRows } from "@/lib/cloud";

function row(patch: Partial<ChairRequest> & Pick<ChairRequest, "id" | "status">): ChairRequest {
  return {
    shopId: "s", ref: "A", channel: "walk-in", contact: "", customerLabel: "Diego",
    serviceId: "haircut", serviceName: "Haircut", price: 15000, slotLabel: "Now", payWhere: "shop",
    createdAt: 1, updatedAt: 1, ...patch,
  };
}

describe("a poll does not restart a timer this phone just finished", () => {
  it("keeps the finished visit while that save is still in flight", () => {
    const finished = row({ id: "wk-1", status: "done", completedAt: 20, updatedAt: 20, startedAt: 10 });
    const server = [row({ id: "wk-1", status: "in_chair", chairLabel: "1", startedAt: 10, updatedAt: 10 })];
    const merged = preferInflightRows(server, [finished], new Set(["wk-1"]));
    expect(merged.map((b) => b.status)).toEqual(["done"]);
  });

  it("keeps a haircut the server has not listed yet", () => {
    const started = row({ id: "wk-2", status: "in_chair", chairLabel: "1", startedAt: 10 });
    const merged = preferInflightRows([], [started], new Set(["wk-2"]));
    expect(merged.map((b) => b.id)).toEqual(["wk-2"]);
  });

  it("takes the server row once nothing is in flight", () => {
    const server = [row({ id: "wk-1", status: "in_chair", chairLabel: "1" })];
    expect(preferInflightRows(server, [row({ id: "wk-1", status: "done" })], new Set())).toBe(server);
  });

  it("accepts a finish that landed on the server first", () => {
    const local = row({ id: "wk-1", status: "in_chair", chairLabel: "1" });
    const server = [row({ id: "wk-1", status: "done", completedAt: 30 })];
    expect(preferInflightRows(server, [local], new Set(["wk-1"]))[0].status).toBe("done");
  });
});
