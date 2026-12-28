/**
 * River Mobile online payments (POST /v1/orders/{id}/payment and the legacy
 * /v1/bookings/{id}/payment). The River Bridge is the merchant of record: it
 * tells us an order was paid through PayMongo, and later if that money was
 * refunded (customer cancel or shop decline). We only record it on the booking
 * as `riverPayment`; no money moves through Mycarwash.
 *
 * Idempotent: the PayMongo payment id (`reference`) is the identity. Repeats of
 * the same state answer `duplicate: true`. A different reference on a paid
 * booking is 409. States only move forward: paid → refunded (pending → succeeded).
 */

export class RiverPaymentConflict extends Error {
  constructor() { super("This booking already has a different River payment."); }
}

/** Parses the Bridge's body; null when it is not a valid payment update. */
export function parseRiverPayment(raw: unknown): (RiverPaymentInput & { shopId?: string }) | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  const int = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 10_000_000;
  const iso = (v: unknown) => v === undefined || (typeof v === "string" && v.length <= 40 && Number.isFinite(Date.parse(v)));
  const str = (v: unknown, max: number) => v === undefined || (typeof v === "string" && v.length <= max);
  if (b.status !== "paid" && b.status !== "refunded") return null;
  if (typeof b.method !== "string" || !(RIVER_PAYMENT_METHODS as readonly string[]).includes(b.method)) return null;
  if (!int(b.amountCentavos)) return null;
  if (typeof b.reference !== "string" || !/^[A-Za-z0-9_.:=-]{4,128}$/.test(b.reference)) return null;
  if (!iso(b.paidAt) || !iso(b.refundedAt)) return null;
  if (b.refundedCentavos !== undefined && !int(b.refundedCentavos)) return null;
  if (b.refundStatus !== undefined && b.refundStatus !== "pending" && b.refundStatus !== "succeeded") return null;
  if (!str(b.refundId, 128) || !str(b.reason, 80) || !str(b.shopId, 128)) return null;
  return b as unknown as RiverPaymentInput & { shopId?: string };
}

export const RIVER_PAYMENT_METHODS = ["online", "gcash", "paymaya", "grab_pay", "card"] as const;

export interface RiverPaymentInput {
  status: "paid" | "refunded";
  method: (typeof RIVER_PAYMENT_METHODS)[number];
  amountCentavos: number;
  reference: string;
  paidAt?: string;
  refundedCentavos?: number;
  refundStatus?: "pending" | "succeeded";
  refundId?: string;
  refundedAt?: string;
  reason?: string;
}

export interface RiverPayment {
  source: "river_mobile";
  status: "paid" | "refunded";
  method: string;
  amountCentavos: number;
  reference: string;
  paidAt: string;
  refundedCentavos: number;
  refundStatus: "pending" | "succeeded" | null;
  refundId: string | null;
  refundedAt: string | null;
  updatedAt: string;
}

const REFUND_RANK = { pending: 1, succeeded: 2 } as const;

/** Next `riverPayment` for this update, or `duplicate` when nothing changes. */
export function nextRiverPayment(prior: RiverPayment | null | undefined, input: RiverPaymentInput, nowIso: string): { payment: RiverPayment; duplicate: boolean } {
  if (prior && prior.reference !== input.reference) {
    throw new RiverPaymentConflict();
  }
  const base: RiverPayment = prior ?? {
    source: "river_mobile",
    status: "paid",
    method: input.method,
    amountCentavos: input.amountCentavos,
    reference: input.reference,
    paidAt: input.paidAt ?? nowIso,
    refundedCentavos: 0,
    refundStatus: null,
    refundId: null,
    refundedAt: null,
    updatedAt: nowIso,
  };
  if (input.status === "paid") {
    return prior ? { payment: prior, duplicate: true } : { payment: base, duplicate: false };
  }
  const refundStatus = input.refundStatus ?? "pending";
  if (prior?.status === "refunded" && prior.refundStatus && REFUND_RANK[prior.refundStatus] >= REFUND_RANK[refundStatus]) {
    return { payment: prior, duplicate: true };
  }
  const refunded = Math.min(input.refundedCentavos ?? input.amountCentavos, base.amountCentavos);
  return {
    payment: {
      ...base,
      status: "refunded",
      refundedCentavos: refunded,
      refundStatus,
      refundId: input.refundId ?? base.refundId,
      refundedAt: input.refundedAt ?? nowIso,
      updatedAt: nowIso,
    },
    duplicate: false,
  };
}

/** What the API returns about a booking's River payment. */
export function riverPaymentView(p: RiverPayment | null | undefined) {
  if (!p) return null;
  return {
    status: p.status,
    method: p.method,
    amountCentavos: p.amountCentavos,
    reference: p.reference,
    paidAt: p.paidAt,
    refundedCentavos: p.refundedCentavos,
    refundStatus: p.refundStatus,
  };
}
