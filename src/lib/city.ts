import { dayOfYear, daysInYear } from "./stats";
import type { YearData } from "./types";

/** World units. The glass is centred on the origin. */
export const GLASS_R = 5;
export const INNER_R = 4.74;
export const GROUND_Y = -1.6;
export const TRACK_R = 4.16;
/** Distance between buildings, and the size of the pavement each one stands on. */
export const LOT = 1.02;
export const PAD = 0.8;
const CITY_R = 3.62;

export type Style = "tower" | "glass" | "round" | "deco" | "slim" | "house" | "frosted" | "spire";

export type Building = {
  id: string;
  name: string;
  url: string | null;
  style: Style;
  color: string;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  commits: number;
  stars: number;
  language: string | null;
  /** [day of year, share built by the end of that day], share rising to 1. */
  growth: [number, number][];
  seed: number;
};

export type Tree = { x: number; z: number; s: number; pine: boolean; day: number };
export type Lamp = { x: number; z: number };
/** What fills a lot that has no building. */
export type Square = { x: number; z: number; kind: "cafe" | "plaza" | "market" | "park" };

/** Always kept free, close to where you land: a cafe, a fountain and a market. */
const COMMONS: Square[] = [
  { x: LOT, z: LOT * 2, kind: "cafe" }, { x: 0, z: LOT * 3, kind: "plaza" }, { x: -LOT, z: LOT * 3, kind: "market" },
];
const commonAt = (lot: { x: number; z: number }) => COMMONS.find((c) => c.x === lot.x && c.z === lot.z);

export type City = {
  seed: number;
  buildings: Building[];
  lots: { x: number; z: number }[];
  squares: Square[];
  trees: Tree[];
  lamps: Lamp[];
  trainCars: number;
  /** Repos that had commits but didn't fit. */
  hiddenRepos: number;
  lastDay: number;
  yearDays: number;
};

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

const STYLES: Record<Exclude<Style, "frosted" | "spire" | "house">, string[]> = {
  glass: ["JavaScript", "TypeScript", "HTML", "CSS", "SCSS", "Vue", "Svelte", "Astro", "MDX"],
  tower: ["C", "C++", "Rust", "Go", "Zig", "Assembly", "Objective-C", "CUDA", "Nim"],
  round: ["Python", "Jupyter Notebook", "R", "Julia", "MATLAB", "Cython"],
  deco: ["Java", "C#", "Scala", "F#", "Clojure", "Groovy", "Visual Basic .NET"],
  slim: ["Swift", "Kotlin", "Dart", "GDScript", "ShaderLab", "GLSL", "Lua"],
};

/** GitHub's own language colours, for when the API doesn't send them. */
const COLORS: Record<string, string> = {
  JavaScript: "#f1e05a", TypeScript: "#3178c6", HTML: "#e34c26", CSS: "#663399", SCSS: "#c6538c",
  Vue: "#41b883", Svelte: "#ff3e00", Astro: "#ff5a03", MDX: "#fcb32c", C: "#555555", "C++": "#f34b7d",
  Rust: "#dea584", Go: "#00add8", Zig: "#ec915c", Assembly: "#6e4c13", Python: "#3572a5",
  "Jupyter Notebook": "#da5b0b", R: "#198ce7", Julia: "#a270ba", Java: "#b07219", "C#": "#178600",
  Scala: "#c22d40", Swift: "#f05138", Kotlin: "#a97bff", Dart: "#00b4ab", Lua: "#000080",
  Ruby: "#701516", PHP: "#4f5d95", Shell: "#89e051", Elixir: "#6e4a7e", Makefile: "#427819",
};

export function styleFor(language: string | null): Style {
  for (const [style, languages] of Object.entries(STYLES)) {
    if (language && languages.includes(language)) return style as Style;
  }
  return "house";
}

/** Tallest thing that stays inside the glass at distance r from the centre. */
export function headroom(r: number) {
  return Math.sqrt(Math.max(0, INNER_R ** 2 - r ** 2)) - GROUND_Y - 0.12;
}

function growthFrom(
  days: { date: string; count: number }[],
  lastDay: number,
  commits = 0,
): [number, number][] {
  const listed = days.reduce((sum, day) => sum + day.count, 0);
  const total = Math.max(listed, commits);
  if (listed === 0) return [[0, 1]];
  let built = 0;
  const growth = days
    .filter((day) => day.count > 0)
    .map((day): [number, number] => [dayOfYear(day.date), (built += day.count) / total]);
  // GitHub lists at most 100 active days per repo. Spread anything after that evenly.
  const [from, share] = growth[growth.length - 1];
  if (share < 1) {
    for (let day = from + 1; day < lastDay; day++) {
      growth.push([day, share + ((1 - share) * (day - from)) / (lastDay - from)]);
    }
    growth.push([Math.max(from, lastDay), 1]);
  }
  return growth;
}

export function builtBy(growth: [number, number][], day: number) {
  let share = 0;
  for (const [at, value] of growth) {
    if (at > day) break;
    share = value;
  }
  return share;
}

export function buildCity(data: YearData): City {
  const seed = hash(`${data.login.toLowerCase()}:${data.year}`);
  const random = rng(seed);

  const lots: { x: number; z: number; r: number }[] = [];
  for (let i = -4; i <= 4; i++) {
    for (let j = -4; j <= 4; j++) {
      const x = i * LOT;
      const z = j * LOT;
      const r = Math.hypot(x, z);
      if (r > 0 && r + 0.32 < CITY_R) lots.push({ x, z, r });
    }
  }
  // Tallest near the middle, with enough shuffle that it doesn't look like a graph.
  // The lots right in front of the clock tower go to small repos, so you can always read the time.
  const order = lots
    .map((lot) => ({ lot, key: lot.r + random() * 1.1 + (data.streak && lot.x === 0 && lot.z > 0 ? 2.2 : 0) + (commonAt(lot) ? 100 : 0) }))
    .sort((a, b) => a.key - b.key)
    .map(({ lot }) => lot);

  const lastDay = data.days.length ? dayOfYear(data.days[data.days.length - 1].date) : 0;
  const calendarGrowth = growthFrom(data.days, lastDay);
  const frostedCount =
    data.privateCount > 0 ? Math.min(7, Math.ceil(Math.log2(1 + data.privateCount / 12))) || 1 : 0;
  const shown = data.repos.slice(0, order.length - frostedCount - COMMONS.length);

  const plans = [
    ...shown.map((repo) => ({
      id: repo.url,
      name: repo.name,
      url: repo.url as string | null,
      style: styleFor(repo.language),
      color: repo.color ?? COLORS[repo.language ?? ""] ?? "#a9927a",
      commits: repo.commits,
      stars: repo.stars,
      language: repo.language,
      growth: repo.days.length ? growthFrom(repo.days, lastDay, repo.commits) : calendarGrowth,
    })),
    ...Array.from({ length: frostedCount }, (_, i) => ({
      id: `private-${i}`,
      name: "Private work",
      url: null as string | null,
      style: "frosted" as Style,
      color: "#d5e3ec",
      commits: Math.max(1, Math.round(data.privateCount / frostedCount)),
      stars: 0,
      language: null as string | null,
      growth: calendarGrowth,
    })),
  ].sort((a, b) => b.commits - a.commits);

  const most = Math.max(60, ...plans.map((plan) => plan.commits));
  const buildings: Building[] = plans.map((plan, i) => {
    const lot = order[i];
    const own = rng(hash(plan.id) ^ seed);
    const scale = Math.log1p(plan.commits) / Math.log1p(most);
    const slim = plan.style === "slim" || plan.style === "round";
    const w = slim ? 0.5 + own() * 0.1 : 0.58 + own() * 0.18;
    const d = slim ? w : 0.58 + own() * 0.18;
    const wanted = 0.42 + 3.7 * scale ** 1.7 * (0.9 + own() * 0.2);
    return {
      ...plan,
      x: lot.x,
      z: lot.z,
      w,
      d,
      h: Math.min(wanted, headroom(lot.r + Math.hypot(w, d) / 2) - 0.45),
      seed: Math.floor(own() * 1e9),
    };
  });

  if (data.streak) {
    const from = dayOfYear(data.streak.start);
    const { length } = data.streak;
    buildings.push({
      id: "streak",
      name: `${length}-day streak`,
      url: null,
      style: "spire",
      color: "#e8dcc4",
      x: 0,
      z: 0,
      w: 0.74,
      d: 0.74,
      h: 2.2 + 3.2 * Math.min(1, length / 100) ** 0.5,
      commits: 0,
      stars: 0,
      language: null,
      // One floor for each day of the streak, on the days it happened.
      growth: Array.from({ length }, (_, i) => [from + i, (i + 1) / length]),
      seed: seed % 1e9,
    });
  }

  // One tree for each week with a contribution, planted that week.
  const weeks = new Set<number>();
  for (const day of data.days) if (day.count > 0) weeks.add(Math.floor(dayOfYear(day.date) / 7));
  const squares: Square[] = order.slice(plans.length).map((lot, i) => {
    const { x, z } = lot;
    // Quiet years have room to spare, so they get a second cafe and market.
    return commonAt(lot) ?? { x, z, kind: i === 1 ? "cafe" : i === 4 ? "market" : "park" };
  });
  // Up to three trees in each park, clear of the benches. The rest ring the railway.
  const plots = squares
    .filter((square) => square.kind === "park")
    .flatMap(({ x, z }) => [[-0.29, -0.13], [0.29, -0.17], [-0.3, 0.18]].map(([dx, dz]) => ({ x: x + dx, z: z + dz })));
  const inPark = Math.min(plots.length, Math.ceil(weeks.size / 2));
  const around = Math.max(1, weeks.size - inPark);
  const trees: Tree[] = [...weeks].map((week, i) => {
    const plot = i % 2 === 0 && i / 2 < inPark ? plots[i / 2] : null;
    const onRing = i - Math.min(inPark, Math.ceil(i / 2));
    const angle = ((onRing + random() * 0.5) / around) * Math.PI * 2;
    const r = 4.42 + random() * 0.14;
    return {
      x: plot ? plot.x + (random() - 0.5) * 0.05 : Math.cos(angle) * r,
      z: plot ? plot.z + (random() - 0.5) * 0.05 : Math.sin(angle) * r,
      s: (plot ? 0.5 : 0.62) + random() * (plot ? 0.2 : 0.35),
      pine: random() < 0.62,
      day: week * 7 + 3,
    };
  });

  // Ten lamps come with the city. Reviews add more.
  const lampCount = 10 + (data.reviews ? Math.min(20, Math.round(3.2 * Math.log2(1 + data.reviews))) : 0);
  const lamps = Array.from({ length: lampCount }, (_, i) => {
    const angle = (i / lampCount) * Math.PI * 2;
    return { x: Math.cos(angle) * 3.84, z: Math.sin(angle) * 3.84 };
  });

  return {
    seed,
    buildings,
    lots: [{ x: 0, z: 0 }, ...lots.map(({ x, z }) => ({ x, z }))],
    squares,
    trees,
    lamps,
    trainCars: Math.min(10, 3 + (data.pullRequests ? Math.floor(Math.log2(1 + data.pullRequests)) : 0)),
    hiddenRepos: data.repos.length - shown.length,
    lastDay,
    yearDays: daysInYear(data.year),
  };
}
