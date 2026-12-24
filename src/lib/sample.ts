import { rng } from "./city";
import { busiestDay, longestStreak } from "./stats";
import type { Day, YearData } from "./types";

const REPOS: [string, string, number, number][] = [
  ["lighthouse", "TypeScript", 612, 2400], ["tidepool", "Rust", 418, 880], ["paper-boats", "JavaScript", 297, 140],
  ["marmalade", "Python", 251, 5100], ["night-bus", "Go", 204, 61], ["postcards", "Ruby", 173, 12],
  ["windowsill", "Swift", 151, 330], ["ferry", "Java", 133, 9], ["lanterns", "TypeScript", 118, 74],
  ["orchard", "Python", 96, 210], ["kettle", "C", 88, 1900], ["tin-roof", "PHP", 71, 3],
  ["signal-box", "Kotlin", 64, 45], ["bakery", "HTML", 52, 6], ["rookery", "C#", 47, 18],
  ["dotfiles", "Shell", 41, 27], ["millpond", "Vue", 33, 8], ["clocktower", "Zig", 28, 96],
  ["harbour", "Dart", 22, 2], ["bandstand", "Ruby", 17, 1], ["footbridge", "Rust", 12, 40],
  ["kiosk", "CSS", 9, 0], ["allotment", "Elixir", 6, 5], ["snowdrift", "GLSL", 4, 13],
];

/** The invented city on the home page. */
export function sampleYear(year: number): YearData {
  const random = rng(2412);
  const start = Date.UTC(year, 0, 1);
  const days: Day[] = Array.from({ length: 358 }, (_, i) => {
    const busy = 0.45 + 0.4 * Math.sin((i / 358) * Math.PI);
    const inStreak = i > 150 && i < 214;
    const works = inStreak || random() < busy;
    return {
      date: new Date(start + i * 86_400_000).toISOString().slice(0, 10),
      count: works ? 1 + Math.floor(random() * 22 * busy) : 0,
    };
  });
  return {
    login: "you",
    name: null,
    year,
    total: days.reduce((sum, day) => sum + day.count, 0),
    days,
    repos: REPOS.map(([name, language, commits, stars]) => {
      const first = Math.floor(random() * 260);
      const span = 20 + Math.floor(random() * (330 - first));
      return {
        name, language, commits, stars, url: `sample:${name}`, color: null,
        days: Array.from({ length: 8 }, (_, i) => ({
          date: days[Math.min(357, first + Math.floor((span * i) / 8))].date,
          count: 1 + Math.floor(random() * 9),
        })),
      };
    }),
    privateCount: 90,
    pullRequests: 48,
    reviews: 60,
    issues: 20,
    streak: longestStreak(days),
    busiest: busiestDay(days),
    sample: true,
  };
}
