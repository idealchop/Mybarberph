import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCaller: vi.fn(),
  createPaymongoCheckout: vi.fn(),
  hasPaymongo: vi.fn(),
  ensureShop: vi.fn(),
}));
vi.mock("@/lib/server/auth", () => ({
  getCaller: mocks.getCaller,
  json: (data: unknown, status = 200) => Response.json(data, { status }),
  badRequest: (error: string) => Response.json({ error, code: "bad_request" }, { status: 400 }),
  unauthorized: () => Response.json({ error: "Sign in to continue." }, { status: 401 }),
}));
vi.mock("@/lib/server/paymongo", () => ({
  createPaymongoCheckout: mocks.createPaymongoCheckout,
  hasPaymongo: mocks.hasPaymongo,
}));
vi.mock("@/lib/server/shops", () => ({ ensureShop: mocks.ensureShop }));

import { POST } from "@/app/api/billing/checkout/route";

const checkout = (plan: string) => POST(new Request("http://localhost/api/billing/checkout", {
  method: "POST",
  body: JSON.stringify({ plan }),
}));

describe("billing checkout availability", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCaller.mockResolvedValue({ uid: "owner-1" });
    mocks.hasPaymongo.mockReturnValue(true);
    mocks.createPaymongoCheckout.mockResolvedValue({ checkoutUrl: "https://checkout.example/pro" });
  });

  it.each(["lifetime_5", "lifetime_unlimited", "lifetime_10000"])("rejects unavailable one-time plan %s", async (plan) => {
    for (const configured of [true, false]) {
      mocks.hasPaymongo.mockReturnValue(configured);
      const res = await checkout(plan);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: "One-time plans are currently unavailable." });
    }
    expect(mocks.createPaymongoCheckout).not.toHaveBeenCalled();
    expect(mocks.ensureShop).not.toHaveBeenCalled();
  });

  it("still starts checkout for monthly Pro", async () => {
    const res = await checkout("pro_499");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ checkoutUrl: "https://checkout.example/pro" });
    expect(mocks.createPaymongoCheckout).toHaveBeenCalledWith(expect.objectContaining({
      amountCentavos: 49900,
      metadata: { shopId: "owner-1", plan: "pro_499" },
    }));
  });
});
