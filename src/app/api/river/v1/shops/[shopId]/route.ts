import { json, notFound } from "@/lib/server/auth";
import { withRiver } from "@/lib/server/river";
import { publicShop, riverPartnerOn, shopRef, type ShopDoc } from "@/lib/server/shops";

export const dynamic = "force-dynamic";

/** GET — one listed shop whose owner enabled River Partner. Scope shops:read. */
export async function GET(req: Request, { params }: { params: Promise<{ shopId: string }> }) {
  return withRiver(req, { scope: "shops:read" }, async () => {
    const id = (await params).shopId;
    if (!/^[\w-]{6,128}$/.test(id)) return notFound("Shop not found");
    const snap = await shopRef(id).get();
    const d = snap.exists ? snap.data() as ShopDoc : undefined;
    return d?.listed && riverPartnerOn(d) ? json({ shop: publicShop(id, d) }) : notFound("Shop not found");
  });
}
