import type { Day, Streak } from "./types";

const DAY_MS = 86_400_000;

export function longestStreak(days: Day[]): Streak | null {
  let best: Streak | null = null;
  let start: string | null = null;
  let length = 0;
  let previous = 0;
  for (const day of days) {
    const time = Date.parse(day.date);
    if (day.count === 0) {
      length = 0;
      continue;
    }
    if (length === 0 || time - previous !== DAY_MS) {
      start = day.date;
      length = 0;
    }
    length += 1;
    previous = time;
    if (!best || length > best.length) best = { length, start: start!, end: day.date };
  }
  return best;
}

export function busiestDay(days: Day[]): Day | null {
  let best: Day | null = null;
  for (const day of days) if (day.count > (best?.count ?? 0)) best = day;
  return best;
}

export function daysInYear(year: number) {
  return (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / DAY_MS;
}

export function dayOfYear(date: string) {
  const time = Date.parse(date.slice(0, 10));
  return Math.floor((time - Date.UTC(new Date(time).getUTCFullYear(), 0, 1)) / DAY_MS);
}

export function formatDay(date: string) {
  return new Date(`${date.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
}
