import { describe, expect, it } from "vitest";
import { buildCity, GROUND_Y } from "@/lib/city";
import { normaliseGraphQL, type GraphQLUser } from "@/lib/normalise";
import { sampleYear } from "@/lib/sample";
import { furnish, seatAt } from "@/lib/street";
import { blocked, ceilingAt, floorAt, PLAYER_HEIGHT } from "@/lib/walk";
import user from "./fixtures/user.json";

describe.each([["sample", sampleYear(2026)], ["busy real user", normaliseGraphQL(user as GraphQLUser, 2026)]])("street life: %s", (_, data) => {
  const city = buildCity(data);
  const street = furnish(city);

  it("always has a cafe, a fountain and a market", () => {
    const kinds = street.props.map((prop) => prop.kind);
    for (const kind of ["cafe", "fountain", "stall"] as const) expect(kinds).toContain(kind);
    expect(furnish(city)).toEqual(street);
  });

  it("puts squares only where there is no building", () => {
    for (const square of city.squares) expect(city.buildings.some((b) => b.x === square.x && b.z === square.z)).toBe(false);
  });

  it("seats you on a bench instead of standing you on it", () => {
    for (const seat of street.seats) {
      const y = floorAt(street.solids, city, seat.x, seat.z, seat.y + 0.05);
      expect(seatAt(street.seats, { ...seat, y })).toBe(seat);
    }
    const [seat] = street.seats;
    expect(seatAt(street.seats, { ...seat, y: GROUND_Y + 0.034 })).toBeUndefined();
  });

  it("lets you walk into the cafe and stand up inside", () => {
    const { x, z } = street.cafes[0];
    let y = GROUND_Y + 0.034;
    for (let at = z + 0.24; at > z + 0.04; at -= 0.01) {
      expect(blocked(street.solids, x, at, y)).toBe(false);
      y = floorAt(street.solids, city, x, at, y);
    }
    expect(ceilingAt(street.solids, x, z + 0.04, y) - y).toBeGreaterThan(PLAYER_HEIGHT);
  });
});
