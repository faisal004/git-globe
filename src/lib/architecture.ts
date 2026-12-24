import { BufferGeometry, Color, Float32BufferAttribute } from "three";
import { GROUND_Y, rng, type Building, type City } from "./city";
import { raiseClockTower, type Clock } from "./clock-tower";
import { SPAWN } from "./stage";
import type { Solid, Terrace } from "./walk";

type V3 = [number, number, number];

/** Collects coloured quads and triangles into one geometry, so a building is a few draw calls. */
export class Mesher {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];

  tri(a: V3, b: V3, c: V3, color: Color) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    for (const p of [a, b, c]) {
      this.pos.push(...p);
      this.nor.push(n[0] / l, n[1] / l, n[2] / l);
      this.col.push(color.r, color.g, color.b);
    }
  }

  quad(a: V3, b: V3, c: V3, d: V3, color: Color) {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }

  /** Box standing on y, centred on x and z. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: Color) {
    const [x0, x1, y1, z0, z1] = [x - w / 2, x + w / 2, y + h, z - d / 2, z + d / 2];
    this.quad([x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1], color);
    this.quad([x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0], color);
    this.quad([x1, y, z1], [x1, y, z0], [x1, y1, z0], [x1, y1, z1], color);
    this.quad([x0, y, z0], [x0, y, z1], [x0, y1, z1], [x0, y1, z0], color);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color);
  }

  /** A box you can see from below, for ledges, balconies and awnings. */
  ledge(x: number, y: number, z: number, w: number, h: number, d: number, color: Color) {
    this.box(x, y, z, w, h, d, color);
    const [x0, x1, z0, z1] = [x - w / 2, x + w / 2, z - d / 2, z + d / 2];
    this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], color);
  }

  /** Cylinder, cone or pyramid, depending on radii and sides. */
  drum(x: number, y: number, z: number, r0: number, r1: number, h: number, sides: number, color: Color, turn = 0) {
    const at = (r: number, yy: number, i: number): V3 => {
      const a = turn + (i / sides) * Math.PI * 2;
      return [x + Math.sin(a) * r, yy, z + Math.cos(a) * r];
    };
    for (let i = 0; i < sides; i++) {
      if (r1 > 0) this.quad(at(r0, y, i), at(r0, y, i + 1), at(r1, y + h, i + 1), at(r1, y + h, i), color);
      else this.tri(at(r0, y, i), at(r0, y, i + 1), [x, y + h, z], color);
      if (r1 > 0) this.tri(at(r1, y + h, i), at(r1, y + h, i + 1), [x, y + h, z], color);
    }
  }

  /** Pitched roof with its ridge along x. */
  gable(y: number, w: number, h: number, d: number, roof: Color, wall: Color) {
    const [x0, x1, z0, z1] = [-w / 2, w / 2, -d / 2, d / 2];
    this.quad([x0, y, z1], [x1, y, z1], [x1, y + h, 0], [x0, y + h, 0], roof);
    this.quad([x1, y, z0], [x0, y, z0], [x0, y + h, 0], [x1, y + h, 0], roof);
    this.tri([x1, y, z1], [x1, y, z0], [x1, y + h, 0], wall);
    this.tri([x0, y, z0], [x0, y, z1], [x0, y + h, 0], wall);
  }

  build() {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.pos, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(this.nor, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(this.col, 3));
    return geometry;
  }
}

const CREAM = new Color("#efe4d0");
const STONE = new Color("#b9ab97");
const PANE = new Color("#33465a");
const SNOW = new Color("#ffffff");
const BRASS = new Color("#d6a548");
const WARM = ["#ffd58a", "#ffc46b", "#ffe3b0", "#ffb35c"].map((c) => new Color(c));

export type Parts = { walls: BufferGeometry; lit: BufferGeometry; snow: BufferGeometry; top: number; solids: Solid[]; front: number; sign: number; terrace?: Terrace; clock?: Clock };

const DOOR = new Color("#4a2a24");
const TIMBER = new Color("#8a5a3a");
const BRICK = new Color("#9d5a43");
const LEAF = new Color("#2f5d3f");
const METAL = new Color("#8b949c");
const AWNINGS = ["#c9362c", "#1f6f68", "#2f5d3f", "#d58a2a", "#34507c"].map((c) => new Color(c));
const BOARD = new Color("#1d2338");
export const SIGN = { h: 0.07, width: (b: Building) => Math.min(0.56, b.w * 0.92) };

/** Signs sit above the door, or as high as a low house allows. */
function signHeight(b: Building, lobby: boolean) {
  if (lobby) return 0.345;
  if (b.style === "spire" || b.style === "frosted") return 0.2;
  const wall = b.style === "house" ? b.h - Math.min(0.32, b.h * 0.45) : b.h;
  return Math.min(0.285, wall - 0.045);
}

export function raiseCity(city: City) {
  const distance = (building: Building) => Math.hypot(building.x - SPAWN.x, building.z - SPAWN.z);
  const lobbies = city.buildings
    .filter((building) => building.h > 0.75 && building.url)
    .sort((a, b) => distance(a) - distance(b))
    .slice(0, 3);
  return city.buildings.map((building) => {
    if (!lobbies.includes(building)) return raise(building);
    const style = ["glass", "tower", "deco"].includes(building.style) ? building.style : "glass";
    return raise({ ...building, style }, true);
  });
}

export function raise(b: Building, lobby = false): Parts {
  const random = rng(b.seed);
  const walls = new Mesher();
  const lit = new Mesher();
  const snow = new Mesher();
  const base = new Color(b.color);
  const { h, w, d } = b;
  const lobbyHeight = lobby ? 0.29 : 0;
  const sign = signHeight(b, lobby);
  const trim = base.clone().lerp(CREAM, 0.62);
  const shade = base.clone().multiplyScalar(0.62);

  /** A block standing out from one side of the building: u across, `out` from the middle. */
  const jut = (side: number, u: number, y: number, out: number, bw: number, bh: number, bd: number, color: Color, mesh = walls) => {
    const at = out + bd / 2;
    if (side === 0) mesh.ledge(u, y, at, bw, bh, bd, color);
    else if (side === 1) mesh.ledge(at, y, -u, bd, bh, bw, color);
    else if (side === 2) mesh.ledge(-u, y, -at, bw, bh, bd, color);
    else mesh.ledge(-at, y, u, bd, bh, bw, color);
  };

  const window_ = (a: V3, c: V3, e: V3, f: V3, chance: number) => {
    if (random() < chance) lit.quad(a, c, e, f, WARM[Math.floor(random() * WARM.length)]);
    else walls.quad(a, c, e, f, PANE);
  };

  /** Windows on all four sides of a box. */
  const glaze = (
    y0: number, height: number, bw: number, bd: number,
    { floor = 0.2, pitch = 0.15, fw = 0.55, fh = 0.55, chance = 0.6 } = {},
  ) => {
    const floors = Math.floor((height - 0.06) / floor);
    const gap = 0.004;
    for (let side = 0; side < 4; side++) {
      const span = side % 2 === 0 ? bw : bd;
      const out = (side % 2 === 0 ? bd : bw) / 2 + gap;
      const cols = Math.max(1, Math.floor((span - 0.06) / pitch));
      const cell = (span - 0.06) / cols;
      const place = (u: number, y: number): V3 =>
        side === 0 ? [u, y, out] : side === 1 ? [out, y, -u] : side === 2 ? [-u, y, -out] : [-out, y, u];
      for (let f = 0; f < floors; f++) {
        for (let c = 0; c < cols; c++) {
          const u = -span / 2 + 0.03 + cell * (c + 0.5);
          const y = y0 + 0.05 + floor * (f + 0.5);
          const [hw, hh] = [(cell * fw) / 2, (floor * fh) / 2];
          // The street front belongs to the shop.
          if (side % 2 === 0 && y0 < 0.2 && !lobby && b.style !== "spire" && y - hh < sign + 0.05) continue;
          window_(place(u - hw, y - hh), place(u + hw, y - hh), place(u + hw, y + hh), place(u - hw, y + hh), chance);
          // Sill, lintel and glazing bars.
          jut(side, u, y - hh - 0.012, out - gap, hw * 2 + 0.022, 0.012, 0.017, trim);
          jut(side, u, y + hh, out - gap, hw * 2 + 0.014, 0.011, 0.012, trim);
          jut(side, u, y - hh, out, 0.0045, hh * 2, 0.004, shade);
          if (fh > 0.6) jut(side, u, y + hh * 0.25, out, hw * 2, 0.0045, 0.004, shade);
          if (side % 2 === 0 && f > 0 && y > sign + 0.12 && random() < 0.13) {
            // A little balcony, some with a box of greenery.
            const wide = hw * 2 + 0.036;
            jut(side, u, y - hh - 0.02, out - gap, wide, 0.012, 0.055, STONE);
            jut(side, u, y - hh + 0.044, out + 0.046, wide, 0.006, 0.006, PANE);
            for (let k = 0; k <= 4; k++) jut(side, u + (k / 4 - 0.5) * (wide - 0.006), y - hh - 0.008, out + 0.047, 0.0035, 0.054, 0.0035, PANE);
            for (const k of [-1, 1]) jut(side, u + (k * (wide - 0.005)) / 2, y - hh + 0.044, out - gap, 0.005, 0.006, 0.05, PANE);
            if (random() < 0.6) jut(side, u, y - hh - 0.008, out + 0.022, wide * 0.8, 0.03, 0.022, LEAF);
          }
        }
        // A shallow band at every floor.
        if (f > 0) jut(side, 0, y0 + 0.05 + floor * f - 0.005, out - gap, span, 0.009, 0.008, trim);
      }
      // Piers at the corners.
      for (const k of [-1, 1]) jut(side, k * (span / 2 - 0.014), y0, out - gap, 0.028, height, 0.011, trim);
    }
  };
  const cap = (y: number, bw: number, bd: number, x = 0, z = 0) => {
    snow.box(x, y, z, bw * 0.97, 0.035, bd * 0.97, SNOW);
    if (b.style === "frosted" || b.style === "spire") return;
    // A cornice on brackets, with icicles.
    walls.ledge(x, y - 0.03, z, bw + 0.022, 0.014, bd + 0.022, shade);
    walls.ledge(x, y - 0.016, z, bw + 0.044, 0.02, bd + 0.044, trim);
    const count = Math.max(4, Math.round(bw / 0.07));
    for (const side of [1, -1]) {
      for (let i = 0; i < count; i++) {
        const u = x + ((i + 0.5) / count - 0.5) * bw;
        walls.ledge(u, y - 0.05, z + side * (bd / 2 + 0.007), 0.014, 0.022, 0.014, trim);
        if (random() < 0.5) snow.drum(u + 0.02, y - 0.016 - 0.03 * random() - 0.008, z + side * (bd / 2 + 0.02), 0.0005, 0.004, 0.038, 4, SNOW);
      }
    }
  };

  // What the building feels like to someone walking into it, or standing on it.
  const solids: Solid[] = [];
  const solid = (sw: number, sd: number, height: number, x = 0) =>
    solids.push({ x: b.x + x, z: b.z, w: sw, d: sd, top: GROUND_Y + height + 0.03,
      bottom: lobby ? GROUND_Y + lobbyHeight : undefined });
  const front = b.style === "spire" ? d / 2 : b.style === "deco" ? d / 2 + 0.025 : d / 2;

  if (lobby) {
    const atriumWidth = Math.min(0.31, w * 0.58);
    const pierWidth = (w - atriumWidth) / 2;
    const pier = base.clone().lerp(STONE, 0.5);
    for (const side of [-1, 1]) {
      const x = side * (atriumWidth + pierWidth) / 2;
      walls.box(x, 0, 0, pierWidth, lobbyHeight, d, pier);
      solids.push({ x: b.x + x, z: b.z, w: pierWidth, d, top: GROUND_Y + lobbyHeight });
      for (const end of [-1, 1]) {
        walls.box(x, 0.045, end * (d / 2 + 0.003), pierWidth * 0.77, 0.175, 0.008, PANE);
      }
    }
    walls.box(0, 0.026, 0, atriumWidth, 0.008, d, CREAM);
    for (const z of [-d * 0.28, 0, d * 0.28]) {
      lit.box(0, lobbyHeight - 0.01, z, atriumWidth * 0.76, 0.008, 0.026, WARM[2]);
    }
  }

  let top = h;
  let clock: Clock | undefined;
  switch (b.style) {
    case "glass": {
      // Glassy slabs with a setback.
      const body = base.clone().lerp(CREAM, 0.22);
      const low = h * (h > 1.3 ? 0.62 + random() * 0.12 : 1);
      walls.box(0, lobbyHeight, 0, w, low - lobbyHeight, d, body);
      glaze(lobbyHeight, low - lobbyHeight, w, d, { pitch: 0.13, fw: 0.82, fh: 0.7 });
      cap(low, w, d);
      solid(w, d, low);
      if (low < h) {
        walls.box(0, low, 0, w * 0.7, h - low, d * 0.7, body);
        glaze(low, h - low, w * 0.7, d * 0.7, { pitch: 0.13, fw: 0.82, fh: 0.7 });
        cap(h, w * 0.7, d * 0.7);
        solid(w * 0.7, d * 0.7, h);
      }
      break;
    }
    case "tower": {
      // Heavy stepped concrete with a mast.
      const body = base.clone().lerp(STONE, 0.45);
      const steps = h > 1.6 ? 3 : h > 0.9 ? 2 : 1;
      let y = 0;
      for (let i = 0; i < steps; i++) {
        const k = 1 - i * 0.2;
        const height = i === steps - 1 ? h - y : (h / steps) * (1.15 - i * 0.1);
        const start = Math.max(y, lobbyHeight);
        walls.box(0, start, 0, w * k, y + height - start, d * k, body);
        glaze(start, y + height - start, w * k, d * k, { pitch: 0.17, fw: 0.4, fh: 0.62 });
        y += height;
        cap(y, w * k, d * k);
        solid(w * k, d * k, y);
      }
      if (h > 1.2) {
        top = h + 0.34;
      }
      break;
    }
    case "round": {
      const body = base.clone().lerp(CREAM, 0.28);
      const r = w / 2;
      const sides = 20;
      walls.drum(0, 0, 0, r, r, h, sides, body);
      const floors = Math.floor((h - 0.05) / 0.2);
      for (let f = 0; f < floors; f++) {
        for (let i = 0; i < sides; i++) {
          if (i % 2) continue;
          const at = (k: number, y: number): V3 => {
            const a = ((i + 0.5 + k) / sides) * Math.PI * 2;
            return [Math.sin(a) * (r + 0.006), y, Math.cos(a) * (r + 0.006)];
          };
          const y = 0.05 + 0.2 * (f + 0.5);
          window_(at(-0.42, y - 0.06), at(0.42, y - 0.06), at(0.42, y + 0.06), at(-0.42, y + 0.06), 0.6);
        }
      }
      // A shallow dome.
      walls.drum(0, h, 0, r * 1.06, r * 1.06, 0.05, sides, CREAM);
      walls.drum(0, h + 0.05, 0, r * 0.9, r * 0.5, 0.13, sides, body);
      walls.drum(0, h + 0.18, 0, r * 0.5, 0, 0.08, sides, body);
      snow.drum(0, h + 0.075, 0, r * 0.9, r * 0.5, 0.13, sides, SNOW);
      snow.drum(0, h + 0.205, 0, r * 0.5, 0, 0.08, sides, SNOW);
      top = h + 0.26;
      solid(w * 0.92, d * 0.92, h + 0.05);
      break;
    }
    case "deco": {
      const body = base.clone().lerp(CREAM, 0.4);
      walls.box(0, lobbyHeight, 0, w, h - lobbyHeight, d, body);
      glaze(lobbyHeight + 0.05, h - lobbyHeight - 0.12, w, d, { pitch: 0.16, fw: 0.42, fh: 0.72 });
      for (const y of [lobbyHeight, h * 0.5, h - 0.05]) walls.box(0, y, 0, w + 0.05, 0.045, d + 0.05, CREAM);
      cap(h, w, d);
      walls.box(0, h, 0, w * 0.42, 0.18, d * 0.42, body);
      cap(h + 0.18, w * 0.42, d * 0.42);
      solid(w + 0.05, d + 0.05, h);
      solid(w * 0.42, d * 0.42, h + 0.18);
      top = h + 0.2;
      break;
    }
    case "slim": {
      // Two thin blades, one a little shorter.
      const body = base.clone().lerp(CREAM, 0.2);
      const other = h * 0.84;
      walls.box(-w * 0.26, 0, 0, w * 0.48, h, d, body);
      walls.box(w * 0.26, 0, 0, w * 0.48, other, d * 0.86, body.clone().multiplyScalar(0.86));
      const strips = (x: number, height: number, depth: number, sign: number) => {
        for (let y = 0.1; y < height - 0.12; y += 0.16) {
          for (const s of [1, -1]) {
            const z = s * (depth / 2 + 0.004);
            const [l, r] = [x - s * w * 0.18, x + s * w * 0.18];
            window_([l, y, z], [r, y, z], [r, y + 0.09, z], [l, y + 0.09, z], 0.6);
          }
          const out = x + sign * (w * 0.24 + 0.004);
          const [n, f] = [sign * depth * 0.36, -sign * depth * 0.36];
          window_([out, y, n], [out, y, f], [out, y + 0.09, f], [out, y + 0.09, n], 0.6);
        }
      };
      strips(-w * 0.26, h, d, -1);
      strips(w * 0.26, other, d * 0.86, 1);
      cap(h, w * 0.48, d, -w * 0.26);
      cap(other, w * 0.48, d * 0.86, w * 0.26);
      solid(w * 0.5, d, h, -w * 0.26);
      solid(w * 0.5, d * 0.86, other, w * 0.26);
      break;
    }
    case "house": {
      const wall = base.clone().lerp(CREAM, 0.55);
      const roof = base.clone().lerp(new Color("#5d2f28"), 0.45);
      const pitch = Math.min(0.32, h * 0.45);
      const body = h - pitch;
      walls.box(0, 0, 0, w, body, d, wall);
      glaze(0, body, w, d, { pitch: 0.19, floor: 0.22, fw: 0.42, fh: 0.5, chance: 0.7 });
      walls.gable(body, w + 0.08, pitch, d + 0.08, roof, wall);
      walls.box(w * 0.26, body + pitch * 0.3, d * 0.16, 0.08, pitch * 0.95, 0.08, roof);
      snow.gable(body + 0.03, w + 0.09, pitch, d + 0.09, SNOW, SNOW);
      top = h + 0.1;
      solid(w, d, body);
      solid(w, d * 0.35, body + pitch * 0.8);
      break;
    }
    case "frosted": {
      // Private work: solid ice, no windows to look through.
      walls.box(0, 0, 0, w, h, d, base);
      walls.box(0, 0, 0, w * 1.03, h * 0.34, d * 1.03, base.clone().multiplyScalar(0.94));
      cap(h, w, d);
      solid(w * 1.03, d * 1.03, h);
      break;
    }
    case "spire": {
      // The longest streak gets the clock tower.
      clock = raiseClockTower(b, { walls, lit, snow }, random);
      top = h + 0.09;
      solid(w + 0.03, d + 0.03, 0.28);
      solid(w * 0.84, d * 0.84, clock.y - 0.25);
      solid(w * 1.04, d * 1.04, clock.y + 0.25);
      break;
    }
  }

  // A door and a sign board, front and back.
  let terrace: Terrace | undefined;
  if (["glass", "tower", "deco", "slim"].includes(b.style)) {
    const roof = solids.reduce((highest, part) => part.top > highest.top ? part : highest);
    const x = roof.x - b.x;
    const y = roof.top - GROUND_Y;
    const width = Math.max(0.32, roof.w);
    const depth = Math.max(0.32, roof.d);
    const deck = { ...roof, w: width, d: depth, top: roof.top + 0.015 };
    terrace = { id: b.id, deck, entrance: { x: b.x, z: b.z + (lobby ? 0 : front + 0.095) }, lobby };
    solids.push(deck);
    walls.box(x, y - 0.012, 0, width, 0.027, depth, PANE);
    for (let z = -depth / 2 + 0.04; z < depth / 2 - 0.02; z += 0.045) {
      walls.box(x, y + 0.015, z, width * 0.88, 0.001, 0.0015, STONE);
    }
    for (const side of [-1, 1]) {
      const edge = x + side * (width / 2 - 0.012);
      walls.box(edge, y + 0.095, -0.015, 0.008, 0.008, depth - 0.05, BRASS);
      for (const z of [-depth * 0.43, 0, depth * 0.35]) walls.box(edge, y + 0.015, z, 0.006, 0.084, 0.006, PANE);
    }
    walls.box(x, y + 0.095, -depth / 2 + 0.012, width - 0.02, 0.008, 0.008, BRASS);
    for (const side of [-1, 1]) {
      lit.box(x + side * 0.09, y + 0.017, depth * 0.4, 0.037, 0.003, 0.012, WARM[2]);
      lit.box(side * (lobby ? 0.18 : 0.075), 0.1, front + 0.024, 0.016, 0.085, 0.009, WARM[2]);
    }
    top = Math.max(h, y + 0.104);

    // Rooftop clutter along the back, out of the way of the jump.
    const back = -depth * 0.34;
    const clutter = (cx: number, cw: number, height: number, cd: number) =>
      solids.push({ x: b.x + cx, z: b.z + back, w: cw, d: cd, top: deck.top + height, bottom: deck.top });
    const left = x - width * 0.3;
    walls.box(left, y + 0.015, back, 0.1, 0.055, 0.075, METAL);
    walls.box(left, y + 0.07, back, 0.106, 0.006, 0.081, STONE);
    for (let i = 0; i < 5; i++) walls.box(left - 0.036 + i * 0.018, y + 0.023, back + 0.038, 0.007, 0.038, 0.002, PANE);
    clutter(left, 0.1, 0.06, 0.075);
    const right = x + width * 0.28;
    if (h > 1.1) {
      // A timber water tank on legs.
      for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) walls.box(right + lx * 0.032, y + 0.015, back + lz * 0.032, 0.008, 0.06, 0.008, PANE);
      walls.box(right, y + 0.073, back, 0.084, 0.007, 0.084, PANE);
      walls.drum(right, y + 0.08, back, 0.046, 0.043, 0.085, 14, TIMBER);
      for (const band of [0.012, 0.042, 0.07]) walls.drum(right, y + 0.08 + band, back, 0.0475, 0.0475, 0.005, 14, PANE);
      walls.drum(right, y + 0.165, back, 0.052, 0, 0.04, 14, PANE);
      snow.drum(right, y + 0.172, back, 0.046, 0, 0.038, 14, SNOW);
      clutter(right, 0.09, 0.2, 0.09);
    } else {
      walls.box(right, y + 0.015, back, 0.055, 0.1, 0.055, BRICK);
      walls.box(right, y + 0.115, back, 0.066, 0.012, 0.066, trim);
      for (const k of [-1, 1]) walls.drum(right + k * 0.013, y + 0.127, back, 0.009, 0.008, 0.022, 8, DOOR);
      clutter(right, 0.06, 0.13, 0.06);
    }
    walls.drum(x, y + 0.015, back, 0.003, 0.002, 0.2, 5, PANE);
    for (const [i, span] of [0.07, 0.055, 0.04].entries()) walls.box(x, y + 0.13 + i * 0.03, back, span, 0.003, 0.003, PANE);
  }

  const signWidth = SIGN.width(b) + 0.02;
  const board = sign - SIGN.h / 2 - 0.01;
  for (const side of [0, 2]) {
    if (!lobby && b.style !== "frosted" && b.style !== "spire") {
      const doorTop = Math.min(0.2, board - 0.012);
      const awning = AWNINGS[b.seed % AWNINGS.length];
      // Recessed door with a frame, panels, handle and step.
      jut(side, 0, 0, front, 0.142, 0.012, 0.045, STONE);
      jut(side, 0, 0.012, front, 0.102, doorTop - 0.012, 0.008, DOOR);
      for (const k of [-1, 1]) jut(side, k * 0.057, 0.012, front, 0.014, doorTop - 0.006, 0.02, trim);
      jut(side, 0, doorTop, front, 0.142, 0.012, 0.026, trim);
      jut(side, 0, doorTop * 0.52, front + 0.008, 0.066, doorTop * 0.36, 0.003, WARM[b.seed % 4], lit);
      jut(side, 0, doorTop * 0.52, front + 0.011, 0.004, doorTop * 0.36, 0.003, DOOR);
      for (const k of [-1, 1]) jut(side, k * 0.021, 0.03, front + 0.008, 0.03, doorTop * 0.34, 0.004, shade);
      jut(side, 0.036, doorTop * 0.44, front + 0.008, 0.006, 0.014, 0.008, BRASS);
      if (b.style !== "round" && b.style !== "slim") {
        // Shop windows with something on display.
        const room = b.w / 2 - 0.095;
        const middle = 0.08 + room / 2;
        for (const k of [-1, 1]) {
          const u = k * middle;
          jut(side, u, 0.012, front, room, 0.045, 0.016, shade);
          jut(side, u, 0.057, front, room, 0.009, 0.026, trim);
          jut(side, u, 0.066, front, room - 0.012, doorTop - 0.066, 0.003, WARM[(b.seed + 1) % 4], lit);
          for (const p of [-0.5, -0.17, 0.17, 0.5]) jut(side, u + p * (room - 0.008), 0.066, front, 0.007, doorTop - 0.066, 0.013, trim);
          jut(side, u, doorTop - 0.034, front, room, 0.005, 0.011, trim);
          for (let i = 0; i < 6; i++) {
            const tall = 0.012 + random() * 0.034;
            jut(side, u + ((i + 0.5) / 6 - 0.5) * (room - 0.03), 0.066, front + 0.003, 0.013, tall, 0.005, AWNINGS[Math.floor(random() * 5)]);
          }
        }
        // A striped awning under the sign.
        const reach = 0.075;
        const [x0, x1] = [-b.w * 0.47, b.w * 0.47];
        const stripes = 2 * Math.round((x1 - x0) / 0.085) + 1;
        const flip = side === 0 ? 1 : -1;
        const at = (u: number, y: number, out: number): V3 => [flip * u, y, flip * (front + out)];
        const [high, low] = [board - 0.002, board - 0.042];
        for (let i = 0; i < stripes; i++) {
          const [l, r] = [x0 + ((x1 - x0) * i) / stripes, x0 + ((x1 - x0) * (i + 1)) / stripes];
          const tint = i % 2 ? CREAM : awning;
          const under = tint.clone().multiplyScalar(0.6);
          walls.quad(at(l, low, reach), at(r, low, reach), at(r, high, 0.01), at(l, high, 0.01), tint);
          walls.quad(at(r, low - 0.001, reach), at(l, low - 0.001, reach), at(l, high - 0.001, 0.01), at(r, high - 0.001, 0.01), under);
          walls.quad(at(l, low - 0.012, reach), at(r, low - 0.012, reach), at(r, low, reach), at(l, low, reach), tint);
          walls.tri(at(l, low - 0.012, reach), at((l + r) / 2, low - 0.022, reach), at(r, low - 0.012, reach), tint);
        }
      }
      // Wall lanterns at the edges of the shop front.
      for (const k of [-1, 1]) {
        jut(side, k * (b.w / 2 - 0.018), sign - 0.01, front, 0.006, 0.006, 0.03, PANE);
        jut(side, k * (b.w / 2 - 0.018), sign - 0.044, front + 0.016, 0.016, 0.03, 0.016, WARM[1], lit);
        jut(side, k * (b.w / 2 - 0.018), sign - 0.014, front + 0.013, 0.022, 0.005, 0.022, PANE);
      }
    }
    jut(side, 0, board, front - 0.025, signWidth, SIGN.h + 0.02, 0.05, BOARD);
    jut(side, 0, board + SIGN.h + 0.02, front - 0.02, signWidth + 0.016, 0.008, 0.055, BRASS);
  }
  return { walls: walls.build(), lit: lit.build(), snow: snow.build(), top, solids, front, sign, terrace, clock };
}
