import { formatDay } from "./stats";
import type { YearData } from "./types";

export type Fact = { title: string; text: string };

const WEEKDAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
const n = (value: number) => value.toLocaleString("en-US");
const many = (value: number, word: string) => `${n(value)} ${word}${value === 1 ? "" : "s"}`;
const topKey = <K>(totals: Map<K, number>) => [...totals].sort((a, b) => b[1] - a[1])[0];

/** What's inside the gifts. Everything here comes from the year itself. */
export function yearFacts(data: YearData): Fact[] {
  const active = data.days.filter((day) => day.count > 0);
  if (active.length === 0) return [];
  const facts: Fact[] = [];

  facts.push({ title: formatDay(active[0].date), text: `The first contribution of ${data.year}.` });
  if (data.busiest) facts.push({ title: formatDay(data.busiest.date), text: `The biggest day, with ${many(data.busiest.count, "contribution")}.` });

  const weekdays = new Map<number, number>();
  const months = new Map<string, number>();
  for (const day of active) {
    const date = new Date(`${day.date}T00:00:00Z`);
    const month = date.toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
    weekdays.set(date.getUTCDay(), (weekdays.get(date.getUTCDay()) ?? 0) + day.count);
    months.set(month, (months.get(month) ?? 0) + day.count);
  }
  const [weekday, onWeekday] = topKey(weekdays);
  facts.push({ title: WEEKDAYS[weekday], text: `The favourite day to build: ${many(onWeekday, "contribution")} in all.` });
  const [month, inMonth] = topKey(months);
  facts.push({ title: month, text: `The busiest month, with ${many(inMonth, "contribution")}.` });

  const [repo] = data.repos;
  if (repo) facts.push({ title: repo.name, text: `The repo of the year: ${many(repo.commits, "commit")}.` });
  if (data.streak && data.streak.length > 1) {
    facts.push({ title: `${data.streak.length} days`, text: `The longest streak, from ${formatDay(data.streak.start)} to ${formatDay(data.streak.end)}.` });
  }

  let rest = { length: 0, start: "" };
  let run = { length: 0, start: "" };
  for (const day of data.days) {
    run = day.count > 0 ? { length: 0, start: "" } : { length: run.length + 1, start: run.start || day.date };
    if (run.length > rest.length) rest = run;
  }
  facts.push(rest.length > 0
    ? { title: many(rest.length, "day") + " off", text: `The longest rest, starting ${formatDay(rest.start)}. Well earned.` }
    : { title: "No days off", text: "There was something every single day. Go outside." });
  return facts.slice(0, 7);
}
