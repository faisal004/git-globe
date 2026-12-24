import { Color } from "three";

/** Sky runs top to bottom, with a glow behind the globe. */
type Look = { ground: string; leaf: string; top: string; bottom: string; glow: string; flake: string; sun: string; snow: number };

/** One look for each month. Skies stay dark enough on the left for white text. */
const MONTHS: Look[] = [
  { ground: "#eef3fa", leaf: "#dfe8f0", top: "#1f3a70", bottom: "#456aa0", glow: "#b4d6f5", flake: "#ffffff", sun: "#dbe9ff", snow: 1 },
  { ground: "#e3e9ea", leaf: "#d6dcda", top: "#2a3f78", bottom: "#5368a3", glow: "#ccd6f7", flake: "#ffffff", sun: "#e6eeff", snow: 0.75 },
  { ground: "#b9cf98", leaf: "#f3b4c8", top: "#3b3f7d", bottom: "#755a98", glow: "#f5c9dc", flake: "#ffd3df", sun: "#fff0df", snow: 0.1 },
  { ground: "#97c66c", leaf: "#f794b4", top: "#2f4fa0", bottom: "#8a5aa6", glow: "#ffb3cb", flake: "#ffc2d3", sun: "#fff0d6", snow: 0 },
  { ground: "#80bd58", leaf: "#7cc45c", top: "#145a9c", bottom: "#1f7f86", glow: "#8fe3cf", flake: "#ffd0dc", sun: "#fff2d2", snow: 0 },
  { ground: "#76b84c", leaf: "#50a648", top: "#0d5aa2", bottom: "#12808f", glow: "#8be6e0", flake: "#fff3b8", sun: "#fff0c4", snow: 0 },
  { ground: "#80b448", leaf: "#479a44", top: "#0a55a8", bottom: "#0f78a0", glow: "#92dcff", flake: "#fff0a0", sun: "#ffedb8", snow: 0 },
  { ground: "#98b24a", leaf: "#6c9f3e", top: "#1f52a0", bottom: "#3f6d94", glow: "#ffd092", flake: "#ffe88f", sun: "#ffe6ac", snow: 0 },
  { ground: "#b3a64c", leaf: "#dba030", top: "#4a3a72", bottom: "#99513b", glow: "#ffc070", flake: "#f0b04a", sun: "#ffdc9e", snow: 0 },
  { ground: "#b88c44", leaf: "#e26a22", top: "#54285a", bottom: "#a34630", glow: "#ffab57", flake: "#e8853a", sun: "#ffcf90", snow: 0 },
  { ground: "#c2af96", leaf: "#ad5229", top: "#3a2a5c", bottom: "#784265", glow: "#f0a58a", flake: "#e9d9cf", sun: "#ffd9b0", snow: 0.25 },
  { ground: "#eef3fb", leaf: "#dde7f2", top: "#202c74", bottom: "#63409a", glow: "#ffae92", flake: "#ffffff", sun: "#c5d0ff", snow: 1 },
];

const COLORS = ["ground", "leaf", "top", "bottom", "glow", "flake", "sun"] as const;
export type Season = Record<(typeof COLORS)[number], Color> & { snow: number };

export const emptySeason = () =>
  ({ ...Object.fromEntries(COLORS.map((key) => [key, new Color()])), snow: 0 }) as Season;

const parsed = MONTHS.map(
  (m) => ({ ...Object.fromEntries(COLORS.map((key) => [key, new Color(m[key])])), snow: m.snow }) as Season,
);

/** Blend between the middles of neighbouring months. */
export function seasonAt(day: number, yearDays: number, out: Season) {
  const at = Math.min(11, Math.max(0, (day / yearDays) * 12 - 0.5));
  const a = parsed[Math.floor(at)];
  const b = parsed[Math.min(11, Math.floor(at) + 1)];
  const k = at - Math.floor(at);
  for (const key of COLORS) out[key].lerpColors(a[key], b[key], k);
  out.snow = a.snow + (b.snow - a.snow) * k;
  return out;
}
