import { GROUND_Y, LOT, PAD, rng, type City } from "./city";
import type { Solid } from "./walk";

/** Each one is a model in public/models, built in metres and shown at a tenth of that. */
export const PROPS = ["cafe", "cafe-set", "bench", "street-lamp", "stall", "fountain", "snowman", "mailbox", "planter", "bicycle"] as const;
export type PropKind = (typeof PROPS)[number];
/** turn is in quarter turns, or any fraction for things you can't bump into squarely. */
export type Placed = { kind: PropKind; x: number; y: number; z: number; turn: number };
export type Regular = { x: number; y: number; z: number; face: number; pose: "Sit" | "Talk" | "Idle" };
/** Somewhere the hero can sit: the middle of a bench, and which way it faces. */
export type Seat = { x: number; y: number; z: number; face: number };
export type Street = { seats: Seat[]; props: Placed[]; solids: Solid[]; people: Regular[]; cafes: { x: number; z: number }[] };

export const METRE = 0.1;
const PAVEMENT = GROUND_Y + 0.034;

/** Solid parts in metres: x, z, width, depth, bottom, top. */
const SOLID: Partial<Record<PropKind, number[][]>> = {
  cafe: [
    [0, 0, 4.6, 2.9, -1, 0.14], [0, -1.29, 4.4, 0.12, -1, 2.8], [-2.14, 0, 0.12, 2.7, -1, 2.8], [2.14, 0, 0.12, 2.7, -1, 2.8],
    [-1.42, 1.29, 1.7, 0.14, -1, 2.8], [1.42, 1.29, 1.7, 0.14, -1, 2.8], [-0.5, -0.35, 2.5, 0.6, -1, 1.1],
    [0, 0, 4.9, 3.2, 2.68, 3.2],
  ],
  "cafe-set": [[0, 0, 0.7, 0.7, -1, 0.74]],
  bench: [[0, 0, 1.5, 0.5, -1, 0.45]],
  "street-lamp": [[0, 0, 0.2, 0.2, -1, 3.4]],
  stall: [[0, 0.35, 2.5, 0.75, -1, 0.95], [0, -0.65, 2.5, 0.15, -1, 2.4]],
  fountain: [[0, 0, 2.3, 2.3, -1, 0.5], [0, 0, 0.5, 0.5, -1, 2]],
  snowman: [[0, 0, 0.6, 0.6, -1, 1.7]],
  mailbox: [[0, 0, 0.4, 0.4, -1, 1.35]],
  planter: [[0, 0, 0.4, 0.4, -1, 1.4]],
};

/** The bench under your feet, if you have landed on one. */
export function seatAt(seats: Seat[], player: { x: number; y: number; z: number }) {
  return seats.find((seat) => Math.abs(player.y - seat.y) < 0.012 && Math.hypot(player.x - seat.x, player.z - seat.z) < 0.115);
}

/** Cafes, market stalls, benches and lamps. The same city always gets the same street life. */
export function furnish(city: City): Street {
  const random = rng(city.seed ^ 0x5f3a);
  const props: Placed[] = [];
  const solids: Solid[] = [];
  const people: Regular[] = [];
  const cafes: Street["cafes"] = [];

  const seats: Seat[] = [];

  const put = (kind: PropKind, x: number, z: number, turn = 0, y = PAVEMENT) => {
    props.push({ kind, x, y, z, turn });
    if (kind === "bench") seats.push({ x, y: y + 0.45 * METRE, z, face: (turn * Math.PI) / 2 });
    const odd = Math.round(turn) % 2 !== 0;
    const a = (turn * Math.PI) / 2;
    for (const [sx, sz, w, d, bottom, top] of SOLID[kind] ?? []) {
      solids.push({
        x: x + (sx * Math.cos(a) + sz * Math.sin(a)) * METRE,
        z: z + (-sx * Math.sin(a) + sz * Math.cos(a)) * METRE,
        w: (odd ? d : w) * METRE, d: (odd ? w : d) * METRE,
        top: y + top * METRE, bottom: bottom < 0 ? undefined : y + bottom * METRE,
      });
    }
  };

  for (const { x, z, kind } of city.squares) {
    if (kind === "cafe") {
      put("cafe", x, z - 0.2);
      cafes.push({ x, z: z - 0.2 });
      people.push({ x: x - 0.05, y: PAVEMENT + 0.014, z: z - 0.285, face: 0, pose: "Talk" });
      for (const [dx, dz, seats] of [[-0.24, 0.17, 2], [0.24, 0.2, 1]]) {
        put("cafe-set", x + dx, z + dz);
        for (let i = 0; i < seats; i++) {
          const side = i === 0 ? -1 : 1;
          people.push({ x: x + dx + side * 0.062, y: PAVEMENT + 0.046, z: z + dz, face: (-side * Math.PI) / 2, pose: "Sit" });
        }
      }
      put("planter", x - 0.36, z + 0.36);
      put("planter", x + 0.36, z + 0.36);
      put("bicycle", x + 0.33, z - 0.06, 1.12);
      put("street-lamp", x - 0.36, z - 0.04);
    } else if (kind === "plaza") {
      put("fountain", x, z);
      for (let side = 0; side < 4; side++) {
        const a = (side * Math.PI) / 2;
        // Benches look in at the fountain.
        put("bench", x + Math.sin(a) * 0.32, z + Math.cos(a) * 0.32, side + 2);
      }
      for (const [dx, dz] of [[-1, -1], [1, 1]]) put("street-lamp", x + dx * 0.35, z + dz * 0.35);
      for (const [dx, dz] of [[1, -1], [-1, 1]]) put("planter", x + dx * 0.35, z + dz * 0.35);
      people.push({ x: x - 0.03, y: PAVEMENT + 0.047, z: z - 0.31, face: 0, pose: "Sit" });
    } else if (kind === "market") {
      put("stall", x - 0.02, z - 0.27);
      put("stall", x - 0.29, z + 0.06, 1);
      people.push({ x: x + 0.02, y: PAVEMENT, z: z - 0.285, face: 0, pose: "Talk" });
      people.push({ x: x + 0.06, y: PAVEMENT, z: z - 0.1, face: Math.PI, pose: "Idle" });
      put("street-lamp", x + 0.35, z + 0.35);
      put("snowman", x + 0.26, z + 0.08, -0.3);
      put("bench", x + 0.02, z + 0.33, 2);
      put("mailbox", x - 0.35, z + 0.35);
    } else {
      put("bench", x, z + 0.3);
      if (random() < 0.45) put("snowman", x + (random() - 0.5) * 0.2, z - 0.02, random() - 0.5);
      else put("bench", x, z - 0.3, 2);
      put("street-lamp", x + 0.36, z + 0.36);
    }
  }

  // Every pavement gets a lamp on one corner and something small on another.
  const corner = PAD / 2 - 0.03;
  city.buildings.forEach((b, i) => {
    if (b.w > 0.74 || b.d > 0.74) return;
    const flip = i % 2 ? 1 : -1;
    put("street-lamp", b.x + corner * flip, b.z + corner);
    if (i % 3 === 0) put("mailbox", b.x - corner * flip, b.z + corner);
    if (i % 3 === 1) put("planter", b.x - corner * flip, b.z + corner);
    if (i % 4 === 2 && b.w < 0.66) put("bicycle", b.x - corner * flip, b.z - 0.1, 1);
  });
  for (const lamp of city.lamps) {
    // Keep the rim lamps off the pavements, where the corner lamps already stand.
    const off = (v: number) => Math.abs(v - Math.round(v / LOT) * LOT);
    if (Math.hypot(lamp.x, lamp.z) > 3.7 || off(lamp.x) > PAD / 2 || off(lamp.z) > PAD / 2) put("street-lamp", lamp.x, lamp.z, 0, GROUND_Y);
  }
  return { props, solids, people, cafes, seats };
}
