import { clientId } from "@/lib/offline-queue";
import { chairBarberName, type ShopChair } from "@/lib/shop-chairs";
import { seatLocation, seatName, type OwnerSeat } from "@/lib/owner-seats";
import type { ChairRequest } from "@/lib/booking-types";

/**
 * Owner Seats record sales: tapping a seat starts the customer, tapping Done finishes them and records a
 * completed, paid walk-in sale for the barber assigned to that seat.
 *
 * A seat points at a barber by the barber record's id (`ShopChair.id`). Sales, History, Remittance and the seat's
 * Sales tab match visits by the barber's own id (`ShopChair.barberId`, falling back to `ShopChair.id`), so the sale
 * stores that id, never the seat's pointer as-is when the two differ.
 */

type ChairLike = Pick<ShopChair, "id" | "barberId" | "barberName" | "label" | "locationId">;

/** The barber record a seat points at, or undefined when the seat has no barber (or that barber was removed). */
export function seatBarber<T extends Pick<ShopChair, "id" | "barberId">>(seat: Pick<OwnerSeat, "barberId">, chairs: readonly T[]): T | undefined {
  if (!seat.barberId) return undefined;
  return chairs.find((c) => c.id === seat.barberId) ?? chairs.find((c) => c.barberId === seat.barberId);
}

/** The id sales are counted under for a barber record (same rule as seat-sales.tsx and cutBarberId). */
export function salesBarberId(chair: Pick<ShopChair, "id" | "barberId">): string {
  return chair.barberId || chair.id;
}

export interface SeatSaleInput {
  seat: Pick<OwnerSeat, "id" | "number" | "name" | "locationId" | "seatedAt">;
  /** The barber who did the cut. Undefined = shop walk-in with no barber. */
  barber?: ChairLike;
  shopId: string;
  /** Haircut name from the shop menu. */
  serviceName: string;
  /** Price in centavos. */
  price: number;
  ref: string;
  now?: number;
}

/** A finished, paid walk-in for one seat, attributed to the seat's barber. */
export function seatSaleBooking(i: SeatSaleInput): ChairRequest {
  const now = i.now ?? Date.now();
  const started = typeof i.seat.seatedAt === "number" && i.seat.seatedAt <= now ? i.seat.seatedAt : now;
  const row: ChairRequest = {
    id: clientId("wk-s", now),
    shopId: i.shopId,
    ref: i.ref,
    channel: "walk-in",
    status: "done",
    contact: "",
    customerLabel: "Walk-in",
    serviceId: "haircut",
    serviceName: i.serviceName?.trim() || "Haircut",
    price: Math.max(0, Math.round(i.price || 0)),
    slotLabel: "Now",
    payWhere: "shop",
    paid: true,
    payMethod: "cash",
    locationId: seatLocation(i.seat),
    seatLabel: i.barber?.label || seatName(i.seat),
    startedAt: started,
    completedAt: now,
    createdAt: started,
    updatedAt: now,
  };
  if (i.barber) {
    row.barberId = salesBarberId(i.barber);
    row.barberName = chairBarberName(i.barber);
  }
  return row;
}

const pesoText = (centavos: number) => {
  const v = centavos / 100;
  return "₱" + v.toLocaleString("en-PH", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
};

/** Confirmation shown after a seat sale is recorded. */
export function seatSaleMessage(row: Pick<ChairRequest, "price" | "barberName">, queued = false): string {
  const who = row.barberName?.trim();
  const base = who ? `Recorded ${pesoText(row.price || 0)} sale for ${who}` : `Recorded ${pesoText(row.price || 0)} shop walk-in sale (no barber)`;
  return queued ? `${base} · saved on this phone, syncs when online` : base;
}

/** Error shown when a seat sale could not be saved. */
export function seatSaleError(message?: string): string {
  const m = message?.trim();
  return m ? `Sale not recorded. ${m}` : "Sale not recorded. Check your connection and tap Done again.";
}
