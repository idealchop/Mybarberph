import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { salesBarberId, seatBarber, seatSaleBooking, seatSaleError, seatSaleMessage } from "@/lib/seat-sale";
import { cutBarberId, isFinishedCut } from "@/lib/cut-count";
import type { ShopChair } from "@/lib/shop-chairs";

const chair = (over: Partial<ShopChair>): ShopChair => ({ id: "c-1", number: 1, label: "Chair 1", barberId: "b-1", barberName: "Boyet", ...over }) as ShopChair;

describe("Seat Done records a sale per barber", () => {
  it("stores the assigned barber's own barberId (b-...), not the seat's pointer (chair id)", () => {
    const chairs = [chair({ id: "chair-abc", barberId: "b-boyet", barberName: "Boyet" })];
    const seat = { id: "seat-1", number: 1, name: "Seat1", locationId: "lakeside", barberId: "chair-abc", seatedAt: 1_000 };
    const barber = seatBarber(seat, chairs);
    expect(barber?.id).toBe("chair-abc");
    const row = seatSaleBooking({ seat, barber, shopId: "shop", serviceName: "Haircut", price: 15000, ref: "BK-AAAAAA", now: 5_000 });
    expect(row.barberId).toBe("b-boyet");
    expect(row.barberId).not.toBe("chair-abc");
    expect(row.barberName).toBe("Boyet");
    // The seat Sales tab matches finished cuts by cutBarberId === (barber.barberId || barber.id).
    expect(cutBarberId(row)).toBe(salesBarberId(barber!));
    expect(row).toMatchObject({ channel: "walk-in", status: "done", paid: true, payMethod: "cash", payWhere: "shop", locationId: "lakeside", price: 15000, serviceName: "Haircut", startedAt: 1_000, completedAt: 5_000 });
    expect(isFinishedCut(row)).toBe(true);
    expect(row.id.startsWith("wk-s")).toBe(true);
  });

  it("falls back to the chair id when a barber record has no separate barberId", () => {
    const barber = chair({ id: "chair-x", barberId: "" });
    const row = seatSaleBooking({ seat: { id: "s", number: 2 }, barber, shopId: "shop", serviceName: "", price: 0, ref: "BK-B", now: 9 });
    expect(row.barberId).toBe("chair-x");
    expect(row.serviceName).toBe("Haircut");
    expect(row.locationId).toBe("home");
  });

  it("a seat with no barber still records a shop walk-in sale", () => {
    expect(seatBarber({ barberId: undefined }, [chair({})])).toBeUndefined();
    expect(seatBarber({ barberId: "gone" }, [chair({})])).toBeUndefined();
    const row = seatSaleBooking({ seat: { id: "s", number: 3 }, shopId: "shop", serviceName: "Haircut", price: 20000, ref: "BK-C", now: 9 });
    expect(row.barberId).toBeUndefined();
    expect(row.status).toBe("done");
    expect(seatSaleMessage(row)).toBe("Recorded ₱200 shop walk-in sale (no barber)");
  });

  it("confirmation names the barber and amount; failures say the sale was not recorded", () => {
    expect(seatSaleMessage({ price: 15000, barberName: "Boyet" })).toBe("Recorded ₱150 sale for Boyet");
    expect(seatSaleMessage({ price: 15050, barberName: "Boyet" }, true)).toContain("syncs when online");
    expect(seatSaleError("You've seated 10 of your own walk-in customers today")).toMatch(/^Sale not recorded\. You've seated 10/);
    expect(seatSaleError()).toMatch(/^Sale not recorded\./);
  });

  it("the Seats board records on Done, confirms with a notification, and never clears an active seat by tapping it", () => {
    const board = readFileSync("src/features/queue/queue-board.tsx", "utf8");
    expect(board).toContain("saveBookingConfirmed(row)");
    expect(board).toContain("seatSaleMessage(row, res.queued)");
    expect(board).toContain("seatSaleError(");
    expect(board).toContain("if (!busy) setSeatCustomer(seat.id, true);");
    expect(board).not.toContain("setSeatCustomer(seat.id, !busy)");
    expect(board).not.toContain("setSeatCustomer(seat.id, false); }}");
    expect(board).toContain("Record as shop walk-in (no barber)");
  });
});
