import { Color } from "three";
import type { Mesher } from "./architecture";
import type { Building } from "./city";

type V3 = [number, number, number];

/** Where the moving parts go: the four dials and the bell. */
export type Clock = { y: number; out: number; r: number; bell: number };

const STONE = new Color("#e4d2ad");
const PALE = new Color("#f3e8d0");
const SHADE = new Color("#b99f78");
const BRICK = new Color("#b9694a");
const BRICK_DARK = new Color("#a2583d");
const COPPER = new Color("#3f8f7d");
const COPPER_DARK = new Color("#2f7466");
const GOLD = new Color("#e0ac45");
const GLASS = new Color("#2c3f56");
const OAK = new Color("#5b3423");
const GLOW = ["#ffd58a", "#ffc46b", "#ffe3b0"].map((c) => new Color(c));
const SNOW = new Color("#ffffff");

/** Height of the head: clock stage, bell chamber, roof and finial. */
const DIAL = 0.5;
const BELFRY = 0.22;
const ROOF = 0.42;
const HEAD = DIAL + BELFRY + ROOF + 0.06;
const PLINTH = 0.28;

/** Brick shaft, stone dressings, four dials, an open bell chamber and a copper roof. */
export function raiseClockTower(
  { w, h }: Building, { walls, lit, snow }: { walls: Mesher; lit: Mesher; snow: Mesher }, random: () => number,
): Clock {
  /** Maps a flat drawing onto one of the four sides: u across, y up, out from the middle. */
  const on = (side: number) => (u: number, y: number, out: number): V3 =>
    side === 0 ? [u, y, out] : side === 1 ? [out, y, -u] : side === 2 ? [-u, y, -out] : [-out, y, u];
  /** A block that sticks out of a side. */
  const block = (side: number, u: number, y: number, out: number, bw: number, bh: number, bd: number, color: Color, mesh = walls) => {
    const [x, , z] = on(side)(u, 0, out + bd / 2);
    if (side % 2 === 0) mesh.box(x, y, z, bw, bh, bd, color);
    else mesh.box(x, y, z, bd, bh, bw, color);
  };
  /** A pointed-arch panel. */
  const lancet = (side: number, u: number, y: number, out: number, bw: number, bh: number, color: Color, mesh: Mesher) => {
    const at = on(side);
    const spring = bh - bw * 0.8;
    const edge: [number, number][] = [[-bw / 2, 0], [bw / 2, 0]];
    for (let i = 0; i <= 4; i++) edge.push([(bw / 2) * Math.cos((i / 4) * Math.PI / 2) ** 0.8, spring + bw * 0.8 * Math.sin((i / 4) * Math.PI / 2)]);
    for (let i = 3; i >= 0; i--) edge.push([-(bw / 2) * Math.cos((i / 4) * Math.PI / 2) ** 0.8, spring + bw * 0.8 * Math.sin((i / 4) * Math.PI / 2)]);
    for (let i = 1; i < edge.length - 1; i++) {
      const [a, b, c] = [edge[0], edge[i], edge[i + 1]];
      mesh.tri(at(u + a[0], y + a[1], out), at(u + b[0], y + b[1], out), at(u + c[0], y + c[1], out), color);
    }
  };
  const window_ = (side: number, u: number, y: number, out: number, bw: number, bh: number, chance: number) => {
    lancet(side, u, y - 0.012, out + 0.003, bw + 0.028, bh + 0.026, PALE, walls);
    const on_ = random() < chance;
    lancet(side, u, y, out + 0.007, bw, bh, on_ ? GLOW[Math.floor(random() * 3)] : GLASS, on_ ? lit : walls);
    block(side, u, y, out + 0.007, 0.005, bh * 0.93, 0.004, OAK);
    block(side, u, y + bh * 0.45, out + 0.007, bw, 0.005, 0.004, OAK);
    block(side, u, y - 0.018, out, bw + 0.04, 0.014, 0.018, STONE);
  };

  const shaft = h - HEAD;
  const [sw, half] = [w * 0.8, w * 0.4];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

  // Plinth: rusticated blocks, a moulding, and an arched oak door on each side but the signs' two.
  walls.box(0, 0, 0, w, PLINTH, w, STONE);
  for (let row = 0; row < 3; row++) walls.box(0, 0.012 + row * 0.05, 0, w + 0.012, 0.038, w + 0.012, row % 2 ? STONE : PALE);
  walls.box(0, PLINTH - 0.018, 0, w + 0.03, 0.022, w + 0.03, PALE);
  snow.box(0, PLINTH + 0.004, 0, w * 0.99, 0.014, w * 0.99, SNOW);
  for (const side of [1, 3]) {
    lancet(side, 0, 0.004, w / 2 + 0.0075, 0.17, 0.225, PALE, walls);
    lancet(side, 0, 0.004, w / 2 + 0.0105, 0.13, 0.195, OAK, walls);
    block(side, 0, 0.004, w / 2 + 0.0105, 0.005, 0.18, 0.004, SHADE);
    for (const y of [0.05, 0.11]) block(side, 0, y, w / 2 + 0.0105, 0.12, 0.006, 0.004, GOLD);
  }
  for (let side = 0; side < 4; side++) {
    for (const u of [-1, 1]) {
      // Lanterns on brackets.
      block(side, u * w * 0.4, 0.17, w / 2, 0.008, 0.008, 0.03, OAK);
      block(side, u * w * 0.4, 0.128, w / 2 + 0.014, 0.022, 0.038, 0.022, GLOW[1], lit);
      block(side, u * w * 0.4, 0.166, w / 2 + 0.01, 0.03, 0.007, 0.03, OAK);
    }
  }

  // Shaft: brick, with stone courses between floors and quoins climbing each corner.
  walls.box(0, PLINTH, 0, sw, shaft - PLINTH, sw, BRICK);
  const floors = Math.max(2, Math.round((shaft - PLINTH) / 0.27));
  const pitch = (shaft - PLINTH) / floors;
  for (let f = 0; f < floors; f++) {
    const y = PLINTH + f * pitch;
    if (f > 0) {
      walls.box(0, y - 0.012, 0, sw + 0.03, 0.022, sw + 0.03, PALE);
      snow.box(0, y + 0.01, 0, sw + 0.026, 0.006, sw + 0.026, SNOW);
    }
    for (let side = 0; side < 4; side++) {
      for (const u of [-1, 1]) window_(side, u * sw * 0.17, y + pitch * 0.25, half, 0.082, pitch * 0.58, 0.72);
      // A few darker brick courses, so the wall isn't one flat colour.
      for (let i = 0; i < 4; i++) block(side, (random() - 0.5) * sw * 0.66, y + pitch * (0.06 + random() * 0.86), half, 0.05 + random() * 0.05, 0.009, 0.0015, BRICK_DARK);
    }
  }
  const rows = Math.floor((shaft - PLINTH) / 0.048);
  for (const [cx, cz] of corners) {
    for (let i = 0; i < rows; i++) {
      const wide = i % 2 ? 0.105 : 0.078;
      walls.box(cx * (half - wide / 2 + 0.012), PLINTH + i * 0.048 + 0.003, cz * (half - wide / 2 + 0.012), wide, 0.042, wide, i % 2 ? STONE : PALE);
    }
  }

  // Clock stage, carried on corbels.
  const cw = w * 1.04;
  const face = cw / 2;
  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < 9; i++) {
      const u = ((i - 4) / 4) * (sw / 2 - 0.02);
      block(side, u, shaft - 0.075, half, 0.03, 0.04, 0.04, STONE);
      block(side, u, shaft - 0.04, half, 0.034, 0.04, 0.075, PALE);
    }
  }
  walls.box(0, shaft, 0, cw, DIAL, cw, STONE);
  walls.box(0, shaft, 0, cw + 0.03, 0.026, cw + 0.03, PALE);
  const eaves = shaft + DIAL;
  walls.box(0, eaves - 0.03, 0, cw + 0.07, 0.034, cw + 0.07, PALE);
  walls.box(0, eaves - 0.012, 0, cw + 0.075, 0.006, cw + 0.075, GOLD);
  snow.box(0, eaves + 0.004, 0, cw + 0.06, 0.016, cw + 0.06, SNOW);
  const r = 0.196;
  const middle = shaft + DIAL / 2 - 0.004;
  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < 15; i++) block(side, ((i - 7) / 7) * (face - 0.02), eaves - 0.052, face, 0.022, 0.022, 0.024, PALE);
    // A square gilt frame with a leaf in each corner.
    const at = on(side);
    const s = r + 0.022;
    for (const k of [-1, 1]) {
      block(side, 0, middle + k * s - 0.006, face, s * 2 + 0.012, 0.012, 0.012, GOLD);
      block(side, k * s, middle - s, face, 0.012, s * 2, 0.012, GOLD);
      for (const j of [-1, 1]) {
        const tip = (d: number, e: number) => at(k * (s - d), middle + j * (s - e), face + 0.004);
        const leaf: [V3, V3, V3] = [tip(0.014, 0.014), tip(0.074, 0.02), tip(0.02, 0.074)];
        if (k * j > 0) walls.tri(leaf[0], leaf[1], leaf[2], GOLD);
        else walls.tri(leaf[0], leaf[2], leaf[1], GOLD);
      }
      // Slim shafts either side of the dial.
      block(side, k * (face - 0.045), shaft + 0.026, face, 0.02, DIAL - 0.08, 0.014, PALE);
      block(side, k * (face - 0.045), shaft + DIAL * 0.5, face, 0.028, 0.012, 0.018, GOLD);
    }
  }
  for (const [cx, cz] of corners) {
    const [x, z] = [cx * (face + 0.006), cz * (face + 0.006)];
    walls.drum(x, shaft - 0.05, z, 0.012, 0.036, 0.05, 8, STONE);
    walls.drum(x, shaft, z, 0.036, 0.036, DIAL, 8, PALE);
    for (const y of [0.09, 0.25, 0.41]) walls.drum(x, shaft + y, z, 0.041, 0.041, 0.012, 8, STONE);
    // Pinnacles.
    walls.drum(x, eaves + 0.004, z, 0.043, 0.043, 0.016, 8, STONE);
    walls.drum(x, eaves + 0.02, z, 0.032, 0.032, 0.05, 8, PALE);
    walls.drum(x, eaves + 0.07, z, 0.04, 0, 0.13, 8, COPPER);
    walls.drum(x, eaves + 0.185, z, 0.011, 0.011, 0.018, 6, GOLD);
  }

  // Bell chamber: open arches, with the bell hanging in the lamplight.
  const bw = w * 0.74;
  const top = eaves + BELFRY;
  lit.box(0, eaves + 0.004, 0, bw * 0.6, 0.004, bw * 0.6, GLOW[1]);
  for (const [cx, cz] of corners) walls.box(cx * (bw / 2 - 0.035), eaves, cz * (bw / 2 - 0.035), 0.07, BELFRY, 0.07, STONE);
  for (let side = 0; side < 4; side++) {
    const at = on(side);
    const bay = (bw - 0.14) / 3;
    for (const u of [-0.5, 0.5]) {
      block(side, u * bay, eaves, bw / 2 - 0.032, 0.02, BELFRY - 0.03, 0.02, PALE);
      block(side, u * bay, eaves + 0.012, bw / 2 - 0.036, 0.03, 0.014, 0.028, STONE);
      block(side, u * bay, top - 0.092, bw / 2 - 0.036, 0.03, 0.01, 0.028, GOLD);
    }
    for (let i = -1; i <= 1; i++) {
      // Two triangles leave a pointed opening.
      const out = bw / 2 - 0.02;
      const [l, c, rr] = [(i - 0.5) * bay, i * bay, (i + 0.5) * bay];
      walls.tri(at(l, top - 0.085, out), at(c, top - 0.028, out), at(l, top - 0.02, out), PALE);
      walls.tri(at(rr, top - 0.085, out), at(rr, top - 0.02, out), at(c, top - 0.028, out), PALE);
    }
    block(side, 0, eaves + 0.05, bw / 2 - 0.03, bw - 0.14, 0.007, 0.007, GOLD);
  }
  walls.box(0, top - 0.026, 0, bw, 0.03, bw, STONE);
  walls.box(0, top, 0, bw + 0.05, 0.02, bw + 0.05, PALE);

  // Roof: overlapping copper courses that flare at the eaves, gilt ridges and a dormer on each side.
  const courses = 11;
  const radius = (k: number) => (bw * 0.75) * ((1 - k) ** 1.18 * 0.93 + 0.07 * (1 - k) ** 6) + 0.014;
  for (let i = 0; i < courses; i++) {
    const [a, b] = [i / courses, (i + 1) / courses];
    walls.drum(0, top + 0.02 + a * ROOF, 0, radius(a) + 0.007, radius(b), ROOF / courses, 4, i % 2 ? COPPER_DARK : COPPER, Math.PI / 4);
    for (const [cx, cz] of corners) {
      const q = (radius(a) + 0.007) * Math.SQRT1_2;
      walls.box(cx * q, top + 0.02 + a * ROOF, cz * q, 0.013, 0.013, 0.013, GOLD);
    }
  }
  for (let side = 0; side < 4; side++) {
    const at = on(side);
    const [y, out] = [top + 0.075, radius(0.13) * Math.SQRT1_2 + 0.012];
    block(side, 0, y, out - 0.085, 0.09, 0.075, 0.085, PALE);
    lancet(side, 0, y + 0.008, out + 0.002, 0.046, 0.066, GLOW[0], lit);
    const [l, r2, peak, back] = [-0.058, 0.058, y + 0.128, out - 0.11];
    walls.tri(at(-0.045, y + 0.075, out), at(0.045, y + 0.075, out), at(0, peak - 0.006, out), PALE);
    walls.quad(at(r2, y + 0.068, out + 0.012), at(r2, y + 0.068, back), at(0, peak, back), at(0, peak, out + 0.012), COPPER_DARK);
    walls.quad(at(l, y + 0.068, back), at(l, y + 0.068, out + 0.012), at(0, peak, out + 0.012), at(0, peak, back), COPPER_DARK);
    snow.quad(at(r2, y + 0.072, out + 0.01), at(r2, y + 0.072, back), at(0, peak + 0.004, back), at(0, peak + 0.004, out + 0.01), SNOW);
    snow.quad(at(l, y + 0.072, back), at(l, y + 0.072, out + 0.01), at(0, peak + 0.004, out + 0.01), at(0, peak + 0.004, back), SNOW);
  }
  // Finial and weathervane.
  const tip = top + 0.02 + ROOF;
  walls.drum(0, tip - 0.012, 0, 0.026, 0.016, 0.02, 8, GOLD);
  walls.drum(0, tip + 0.008, 0, 0.012, 0.022, 0.014, 8, GOLD);
  walls.drum(0, tip + 0.022, 0, 0.022, 0.008, 0.014, 8, GOLD);
  walls.drum(0, tip + 0.03, 0, 0.005, 0.003, 0.11, 6, GOLD);

  return { y: middle, out: face, r, bell: top - 0.045 };
}
