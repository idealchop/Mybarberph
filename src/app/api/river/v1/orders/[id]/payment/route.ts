import { json } from "@/lib/server/auth";
import { problemResponse, withRiver } from "@/lib/server/river";
import { recordRiverPayment } from "@/lib/server/river-orders";
import { parseRiverPayment, riverPaymentView } from "@/lib/river-payment";
import { toOrder } from "@/lib/river-status";

/**
 * POST /api/river/v1/orders/{id}/payment — the River Bridge reports an online (PayMongo) payment
 * `{status:"paid", method, amountCentavos, reference, paidAt?}` or its refund
 * `{status:"refunded", refundedCentavos, refundStatus: pending|succeeded, refundId?, refundedAt?}`, with `shopId` as a lookup hint.
 * Same reference again → 200 `duplicate: true`; another reference on a paid ticket → 409. Scope orders:write + Idempotency-Key.
 * No money moves through Barbers.ph: River is the merchant of record.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRiver(req, { scope: "orders:write", write: true }, async (ctx) => {
    const body = parseRiverPayment(ctx.body);
    if (!body) return problemResponse(400, "invalid_request");
    const { shopId, ...input } = body;
    const r = await recordRiverPayment((await params).id, input, shopId);
    if (r.kind === "not_found") return problemResponse(404, "not_found");
    if (r.kind === "conflict") return problemResponse(409, "conflict");
    return json({ ...toOrder(r.booking), payment: riverPaymentView(r.booking.riverPayment), duplicate: r.duplicate });
  });
}
