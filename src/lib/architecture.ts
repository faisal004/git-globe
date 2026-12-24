import { BufferGeometry, Color, Float32BufferAttribute } from "three";
import { GROUND_Y, rng, type Building, type City } from "./city";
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

export type Parts = { walls: BufferGeometry; lit: BufferGeometry; snow: BufferGeometry; top: number; solids: Solid[]; front: number; terrace?: Terrace };

const DOOR = new Color("#4a2a24");
const BOARD = new Color("#1d2338");
export const SIGN = { y: 0.2, h: 0.07, width: (b: Building) => Math.min(0.56, b.w * 0.92) };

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
          window_(place(u - hw, y - hh), place(u + hw, y - hh), place(u + hw, y + hh), place(u - hw, y + hh), chance);
        }
      }
    }
  };
  const cap = (y: number, bw: number, bd: number, x = 0, z = 0) =>
    snow.box(x, y, z, bw * 0.97, 0.035, bd * 0.97, SNOW);

  // What the building feels like to someone walking into it, or standing on it.
  const solids: Solid[] = [];
  const solid = (sw: number, sd: number, height: number, x = 0) =>
    solids.push({ x: b.x + x, z: b.z, w: sw, d: sd, top: GROUND_Y + height + 0.03,
      bottom: lobby ? GROUND_Y + lobbyHeight : undefined });
  const front = b.style === "spire" ? d / 2 : b.style === "deco" ? d / 2 + 0.025 : d / 2;

  if (lobby) {
    const atriumWidth = Math.min(0.31, w * 0.58);
    const pierWidth = (w - atriumWidth) / 2;
    const trim = base.clone().lerp(STONE, 0.5);
    for (const side of [-1, 1]) {
      const x = side * (atriumWidth + pierWidth) / 2;
      walls.box(x, 0, 0, pierWidth, lobbyHeight, d, trim);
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
      // The streak tower: a clock tower with a pointed roof.
      const roof = new Color("#2f6b5e");
      walls.box(0, 0, 0, w, 0.16, d, STONE);
      const shaft = h - 0.95;
      walls.box(0, 0.16, 0, w * 0.86, shaft - 0.16, d * 0.86, base);
      glaze(0.2, shaft - 0.26, w * 0.86, d * 0.86, { pitch: 0.2, floor: 0.24, fw: 0.38, fh: 0.66, chance: 0.85 });
      walls.box(0, shaft, 0, w * 1.04, 0.44, d * 1.04, CREAM);
      cap(shaft + 0.44, w * 1.04, d * 1.04);
      for (let side = 0; side < 4; side++) {
        const a = (side * Math.PI) / 2;
        const spin = (px: number, py: number, out: number): V3 => {
          const z = w * 0.52 + out;
          return [px * Math.cos(a) + z * Math.sin(a), shaft + 0.22 + py, -px * Math.sin(a) + z * Math.cos(a)];
        };
        const face = (r: number, out: number, color: Color, mesh: Mesher) => {
          for (let i = 0; i < 24; i++) {
            const [p, q] = [(i / 24) * Math.PI * 2, ((i + 1) / 24) * Math.PI * 2];
            mesh.tri(spin(0, 0, out), spin(Math.cos(p) * r, Math.sin(p) * r, out), spin(Math.cos(q) * r, Math.sin(q) * r, out), color);
          }
        };
        face(0.185, 0.004, BRASS, walls);
        face(0.16, 0.008, WARM[2], lit);
        // Hands at midnight on New Year's Eve, near enough.
        for (const [length, tilt] of [[0.13, -0.12], [0.09, 0.32]]) {
          const [dx, dy] = [Math.sin(tilt) * length, Math.cos(tilt) * length];
          const [ox, oy] = [Math.cos(tilt) * 0.011, -Math.sin(tilt) * 0.011];
          walls.quad(spin(-ox, -oy, 0.012), spin(ox, oy, 0.012), spin(dx + ox, dy + oy, 0.012), spin(dx - ox, dy - oy, 0.012), PANE);
        }
      }
      walls.drum(0, shaft + 0.44, 0, w * 0.66, 0, 0.46, 4, roof, Math.PI / 4);
      walls.drum(0, h - 0.07, 0, 0.018, 0.01, 0.16, 6, BRASS);
      top = h + 0.09;
      solid(w, d, 0.16);
      solid(w * 1.04, d * 1.04, shaft + 0.44);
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
  }

  const signWidth = SIGN.width(b) + 0.02;
  for (const side of [1, -1]) {
    if (!lobby && b.style !== "frosted") walls.box(0, 0, side * front, 0.1, 0.15, 0.024, DOOR);
    walls.box(0, SIGN.y + (lobby ? 0.145 : 0) - SIGN.h / 2 - 0.01, side * front, signWidth, SIGN.h + 0.02, 0.05, BOARD);
  }
  return { walls: walls.build(), lit: lit.build(), snow: snow.build(), top, solids, front, terrace };
}
