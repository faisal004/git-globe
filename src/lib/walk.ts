import { GROUND_Y, INNER_R, LOT, PAD, rng, type Building, type City } from "./city";
import { SPAWN } from "./stage";

/** A box you can bump into, or stand on top of. */
export type Solid = { x: number; z: number; w: number; d: number; top: number; bottom?: number };

export type Terrace = {
  id: string;
  deck: Solid;
  entrance: { x: number; z: number };
  lobby: boolean;
};

export const PLAYER_HEIGHT = 0.16;
export const MIN_CHUTE_HEIGHT = 0.32;

export const BODY = 0.035;
export const EDGE = Math.sqrt(INNER_R ** 2 - GROUND_Y ** 2) - 0.14;
const STEP = 0.016;

const within = (s: Solid, x: number, z: number, room: number) =>
  Math.abs(x - s.x) < s.w / 2 + room && Math.abs(z - s.z) < s.d / 2 + room;

/** Is there a wall here, for something whose feet are at y? */
export function blocked(solids: Solid[], x: number, z: number, y: number, room = BODY, height = PLAYER_HEIGHT) {
  return solids.some((s) => y < s.top - STEP && y + height > (s.bottom ?? -Infinity) && within(s, x, z, room));
}

export function ceilingAt(solids: Solid[], x: number, z: number, y: number) {
  let ceiling = Infinity;
  for (const s of solids) {
    if (s.bottom !== undefined && y < s.bottom && within(s, x, z, BODY)) ceiling = Math.min(ceiling, s.bottom);
  }
  return ceiling;
}

export function terraceAt(terraces: Terrace[], player: { x: number; y: number; z: number }) {
  return terraces.find(({ deck }) => Math.abs(player.y - deck.top) < 0.025 && within(deck, player.x, player.z, BODY * 0.4));
}

export function liftAt(terraces: Terrace[], player: { x: number; y: number; z: number }) {
  if (player.y > GROUND_Y + 0.08) return undefined;
  return terraces.find(({ entrance, lobby }) =>
    Math.abs(player.x - entrance.x) < 0.125 && Math.abs(player.z - entrance.z) < (lobby ? 0.32 : 0.14));
}

export function fallSpeed(velocity: number, delta: number, parachute: boolean) {
  return parachute ? Math.max(-0.36, velocity - delta * 1.1) : velocity - delta * 2.3;
}

/** The highest thing under your feet: road, pavement or roof. */
export function floorAt(solids: Solid[], city: City, x: number, z: number, y: number) {
  let floor = GROUND_Y + 0.008;
  if (city.lots.some((lot) => Math.abs(x - lot.x) < PAD / 2 && Math.abs(z - lot.z) < PAD / 2)) floor = GROUND_Y + 0.034;
  for (const s of solids) if (s.top > floor && y >= s.top - STEP && within(s, x, z, BODY * 0.4)) floor = s.top;
  return floor;
}

/** Moves along each axis separately, so you slide along walls. */
export function slide(solids: Solid[], from: { x: number; z: number }, dx: number, dz: number, y: number) {
  let { x, z } = from;
  if (!blocked(solids, x + dx, z, y)) x += dx;
  if (!blocked(solids, x, z + dz, y)) z += dz;
  const r = Math.hypot(x, z);
  const limit = Math.min(EDGE, Math.sqrt(Math.max(0, (INNER_R - 0.15) ** 2 - (y + 0.13) ** 2)));
  if (r > limit) {
    x *= limit / r;
    z *= limit / r;
  }
  return { x, z };
}

/** How far back the camera can sit before a wall gets in the way. */
export function clearance(
  solids: Solid[], from: [number, number, number], dir: [number, number, number], wanted: number,
) {
  const steps = 24;
  for (let i = 1; i <= steps; i++) {
    const at = (wanted * i) / steps;
    const [x, y, z] = [from[0] + dir[0] * at, from[1] + dir[1] * at, from[2] + dir[2] * at];
    const outside = Math.hypot(x, y, z) > INNER_R - 0.12;
    if (outside || blocked(solids, x, z, y, 0.03, 0.02)) return Math.max(0.07, (wanted * (i - 1)) / steps);
  }
  return wanted;
}

/** The building you're standing beside, if any. */
export function nearest(buildings: Building[], x: number, z: number, reach = 0.24) {
  let best: Building | null = null;
  let closest = reach;
  for (const b of buildings) {
    const gap = Math.hypot(Math.max(0, Math.abs(x - b.x) - b.w / 2), Math.max(0, Math.abs(z - b.z) - b.d / 2));
    if (gap < closest) {
      closest = gap;
      best = b;
    }
  }
  return best;
}

/** Crossroads to leave gifts at: spread out, and never right where you land. */
export function giftSpots(count: number, seed: number) {
  const random = rng(seed ^ 0x61f7);
  const crossings: { x: number; z: number; key: number }[] = [];
  for (let i = -4; i < 4; i++) {
    for (let j = -4; j < 4; j++) {
      const [x, z] = [(i + 0.5) * LOT, (j + 0.5) * LOT];
      if (Math.hypot(x, z) < 3.75 && Math.hypot(x - SPAWN.x, z - SPAWN.z) > 1.2) crossings.push({ x, z, key: random() });
    }
  }
  crossings.sort((a, b) => a.key - b.key);
  const chosen: typeof crossings = [];
  for (const gap of [1.9, 1.4, 1, 0]) {
    for (const spot of crossings) {
      if (chosen.length === count) break;
      if (chosen.includes(spot)) continue;
      if (chosen.every((c) => Math.hypot(c.x - spot.x, c.z - spot.z) >= gap)) chosen.push(spot);
    }
  }
  return chosen.map(({ x, z }) => ({ x, z }));
}
