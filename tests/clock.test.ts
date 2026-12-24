import { expect, it } from "vitest";
import { raise } from "@/lib/architecture";
import { buildCity } from "@/lib/city";
import { handAngles } from "@/lib/clock-time";
import { sampleYear } from "@/lib/sample";

const degrees = (time: Date) => Object.values(handAngles(time)).map((angle) => Math.round((angle * 180) / Math.PI * 100) / 100);

it("points the hands at the right time", () => {
  expect(degrees(new Date(2026, 11, 24, 3, 0, 0))).toEqual([90, 0, 0]);
  expect(degrees(new Date(2026, 11, 24, 18, 30, 0))).toEqual([195, 180, 0]);
  expect(degrees(new Date(2026, 11, 24, 0, 0, 45))).toEqual([0.38, 4.5, 270]);
});

it("gives only the streak tower a clock", () => {
  for (const b of buildCity(sampleYear(2026)).buildings) {
    const { clock, top } = raise(b);
    expect(Boolean(clock)).toBe(b.style === "spire");
    if (clock) expect(clock.y + clock.r).toBeLessThan(top);
  }
});
