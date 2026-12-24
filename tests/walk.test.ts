import { describe, expect, it } from "vitest";
import { raise } from "@/lib/architecture";
import { buildCity, GROUND_Y } from "@/lib/city";
import { yearFacts } from "@/lib/facts";
import { normaliseGraphQL, type GraphQLUser } from "@/lib/normalise";
import { sampleYear } from "@/lib/sample";
import { SPAWN } from "@/lib/stage";
import { blocked, EDGE, floorAt, giftSpots, slide } from "@/lib/walk";
import user from "./fixtures/user.json";

describe.each([["sample", sampleYear(2026)], ["busy real user", normaliseGraphQL(user as GraphQLUser, 2026)]])("walking in: %s", (_, data) => {
  const city = buildCity(data);
  const solids = city.buildings.flatMap((b) => raise(b).solids);
  const road = GROUND_Y + 0.008;

  it("lands you on open road", () => expect(blocked(solids, SPAWN.x, SPAWN.z, road)).toBe(false));

  it("leaves every gift where you can walk to it", () => {
    const facts = yearFacts(data);
    const spots = giftSpots(facts.length, city.seed);
    expect(facts.length).toBe(7);
    expect(spots.length).toBe(7);
    // Flood the streets from where you land, in small steps.
    const key = (x: number, z: number) => `${Math.round(x / 0.05)},${Math.round(z / 0.05)}`;
    const seen = new Set([key(SPAWN.x, SPAWN.z)]);
    const queue = [{ x: SPAWN.x, z: SPAWN.z }];
    for (let at = queue.pop(); at; at = queue.pop()) {
      for (const [dx, dz] of [[0.05, 0], [-0.05, 0], [0, 0.05], [0, -0.05]]) {
        const next = { x: at.x + dx, z: at.z + dz };
        if (seen.has(key(next.x, next.z)) || Math.hypot(next.x, next.z) > EDGE || blocked(solids, next.x, next.z, road)) continue;
        seen.add(key(next.x, next.z));
        queue.push(next);
      }
    }
    for (const spot of spots) {
      const near = [...seen].some((k) => {
        const [x, z] = k.split(",").map((v) => Number(v) * 0.05);
        return Math.hypot(x - spot.x, z - spot.z) < 0.08;
      });
      expect(near).toBe(true);
    }
  });

  it("stops at walls and stands on roofs", () => {
    const b = city.buildings[0];
    const start = { x: b.x, z: b.z + 0.51 };
    let at = start;
    for (let i = 0; i < 100; i++) at = slide(solids, at, 0, -0.02, road);
    expect(at.z).toBeGreaterThan(b.z + b.d / 2);
    const roof = Math.max(...raise(b).solids.map((s) => s.top));
    expect(floorAt(solids, city, b.x, b.z, roof + 0.5)).toBeCloseTo(roof);
  });

  it("never lets you out of the glass", () => {
    let at: { x: number; z: number } = { ...SPAWN };
    for (let i = 0; i < 300; i++) at = slide(solids, at, 0.03, 0.03, road);
    expect(Math.hypot(at.x, at.z)).toBeLessThanOrEqual(EDGE + 1e-6);
  });
});

it("has nothing to say about an empty year", () => {
  expect(yearFacts({ ...sampleYear(2026), days: [], streak: null, busiest: null, repos: [] })).toEqual([]);
});
