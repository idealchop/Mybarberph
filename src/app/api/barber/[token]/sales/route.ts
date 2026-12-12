import { linkLocationIds } from "@/lib/barber-locations";
import { json, notFound } from "@/lib/server/auth";
import { barberSales } from "@/lib/server/barber-sales";
import { chairLink, linkBarber } from "@/lib/server/shops";

export const dynamic = "force-dynamic";

/** A barber's own totals on their chair link: ?range=week|month. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const link = await chairLink((await params).token);
  if (!link) return notFound("This link was replaced or turned off.");
  const me = await linkBarber(link.shopId, link.chairId);
  if (!me) return notFound();
  const range = new URL(req.url).searchParams.get("range") === "month" ? "month" : "week";
  // This link's current place, plus places this link has left. A chair still working the other branch is not included.
  const r = await barberSales(link.shopId, { range, barberId: me.barberId });
  const locs = new Set(linkLocationIds(me));
  const barbers = r.barbers.filter((b) => b.barberId === me.barberId && locs.has(b.locationId || "home"));
  const current = barbers.find((b) => (b.locationId || "home") === (me.locationId || "home"));
  return json({ ...r, barbers, mine: current ?? barbers[0] ?? { ...r.total, barberId: me.barberId, barberName: me.barberName, locationId: me.locationId || "home" } });
}
