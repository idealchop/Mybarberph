import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { _restart, _setDisk, fetchShared, setSwrScope } from "@/lib/swr";
import { salesKey, savedHomeSalesRows, savedSalesRows } from "@/features/sales/use-sales-rows";

function memDisk() {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } };
}

describe("v1.0.57 Home paints saved sales while the 8-day window loads", () => {
  beforeEach(() => {
    _setDisk(memDisk());
    setSwrScope(null);
    _restart();
    setSwrScope("owner-a");
  });

  it("uses a saved 2-day copy when the 8-day window is not saved yet", async () => {
    await fetchShared(salesKey(2, false), async () => ({ rows: [{ id: "today-cut" }], rev: 4 }));
    expect(savedSalesRows(8)).toBeNull();
    expect(savedHomeSalesRows()?.map((r) => r.id)).toEqual(["today-cut"]);
  });

  it("prefers a saved 8-day copy when both windows are on the phone", async () => {
    await fetchShared(salesKey(2, false), async () => ({ rows: [{ id: "two-day" }], rev: 4 }));
    await fetchShared(salesKey(8, false), async () => ({ rows: [{ id: "eight-day" }], rev: 5 }));
    expect(savedHomeSalesRows()?.map((r) => r.id)).toEqual(["eight-day"]);
  });

  it("Home still polls only the 8-day window", () => {
    const home = readFileSync("src/features/home/home-screen.tsx", "utf8");
    expect(home.match(/useSalesRows\(/g)).toHaveLength(1);
    expect(home).toMatch(/useSalesRows\(WEEK_PREVIEW_DAYS\)/);
    expect(home).not.toMatch(/useSalesRows\(2\)/);
    expect(home).toContain("useSavedHomeSalesRows");
    expect(home).toContain("homeRows === null");
  });
});
