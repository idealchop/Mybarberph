import { describe, expect, it } from "vitest";
import { linkLocationIds, rememberLeftLocation, visitOnLink } from "@/lib/barber-locations";

describe("link locations after a move", () => {
  it("remembers the place just left and does not keep the new place as a prior", () => {
    expect(rememberLeftLocation(undefined, "pacita", "lakeside")).toEqual(["pacita"]);
    expect(rememberLeftLocation(["pacita", "home"], "lakeside", "bayan")).toEqual(["lakeside", "pacita", "home"]);
    expect(rememberLeftLocation(["pacita"], "pacita", "pacita")).toEqual([]);
  });

  it("a visit counts on this link only at the current place or a place this link left", () => {
    const moved = { locationId: "lakeside", priorLocationIds: ["pacita"] };
    expect(linkLocationIds(moved)).toEqual(["lakeside", "pacita"]);
    expect(visitOnLink("pacita", moved)).toBe(true);
    expect(visitOnLink("lakeside", moved)).toBe(true);
    expect(visitOnLink("bayan", moved)).toBe(false);
    expect(visitOnLink(undefined, { locationId: "home" })).toBe(true);
  });
});
