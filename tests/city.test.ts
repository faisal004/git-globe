import { describe, expect, it } from "vitest";
import { buildCity, builtBy, GROUND_Y, INNER_R } from "@/lib/city";
import { groupCommits, normaliseGraphQL, parseCalendar, type FoundCommit, type GraphQLUser } from "@/lib/normalise";
import { sampleYear } from "@/lib/sample";
import { longestStreak } from "@/lib/stats";
import user from "./fixtures/user.json";

const real = normaliseGraphQL(user as GraphQLUser, 2026);

describe.each([["sample", sampleYear(2026)], ["busy real user", real]])("city: %s", (_, data) => {
  const city = buildCity(data);

  it("is the same every time", () => expect(buildCity(data)).toEqual(city));

  it("fits inside the glass", () => {
    for (const b of city.buildings) {
      const r = Math.hypot(b.x, b.z) + Math.hypot(b.w, b.d) / 2;
      expect(Math.hypot(r, GROUND_Y + b.h)).toBeLessThan(INNER_R);
      expect(b.h).toBeGreaterThan(0.3);
    }
  });

  it("gives each building its own lot", () => {
    expect(new Set(city.buildings.map((b) => `${b.x},${b.z}`)).size).toBe(city.buildings.length);
  });

  it("finishes every building by the last day", () => {
    for (const b of city.buildings) expect(builtBy(b.growth, city.lastDay)).toBeCloseTo(1);
  });
});

it("makes an empty city for a quiet year", () => {
  const quiet = { ...sampleYear(2026), repos: [], privateCount: 0, streak: null, days: [], total: 0 };
  expect(buildCity(quiet).buildings).toEqual([]);
});

it("never names a private repo", () => {
  const copy = structuredClone(user) as GraphQLUser;
  const secret = copy.contributionsCollection.commitContributionsByRepository[0];
  secret.repository = { ...secret.repository, name: "top-secret", url: "https://github.com/x/top-secret", isPrivate: true };
  const data = normaliseGraphQL(copy, 2026);
  expect(JSON.stringify(data)).not.toContain("top-secret");
  expect(data.privateCount).toBe(real.privateCount + secret.contributions.totalCount);
});

it("groups public commits by repo, counting each commit once", () => {
  const commit = (sha: string, repo: string, date: string, isPrivate = false): FoundCommit => ({
    sha,
    commit: { author: { date: `${date}T23:30:00.000+05:30` } },
    repository: { name: repo, full_name: `a/${repo}`, html_url: `https://github.com/a/${repo}`, private: isPrivate },
  });
  const found = [commit("3", "x", "2026-02-02"), commit("2", "x", "2026-02-01"), commit("2", "x", "2026-02-01"),
    commit("1", "x", "2026-02-01"), commit("9", "y", "2026-01-01"), commit("8", "secret", "2026-01-01", true)];
  const repos = groupCommits(found, []);
  expect(repos.map((repo) => [repo.name, repo.commits])).toEqual([["x", 3], ["y", 1]]);
  expect(repos[0].days).toEqual([{ date: "2026-02-01", count: 2 }, { date: "2026-02-02", count: 1 }]);

  const mine = { ...commit("1", "mine", "2026-01-01").repository, owner: { login: "a" }, fork: false, stargazers_count: 7, language: "C", pushed_at: "" };
  const copies = groupCommits([commit("1", "copy", "2026-01-01"), commit("1", "mine", "2026-01-01")], [mine]);
  expect(copies).toMatchObject([{ name: "mine", commits: 1, stars: 7, language: "C" }]);
});

it("reads the public calendar page", () => {
  const html = `<td data-date="2026-01-04" id="c-0-1" class="x"></td><td data-date="2026-01-05" id="c-1-1"></td>
    <tool-tip id="t1" for="c-0-1">1,207 contributions on January 4th.</tool-tip><tool-tip id="t2" for="c-1-1">No contributions on January 5th.</tool-tip>`;
  expect(parseCalendar(html)).toEqual([{ date: "2026-01-04", count: 1207 }, { date: "2026-01-05", count: 0 }]);
});

it("finds the longest streak", () => {
  const days = [1, 1, 0, 2, 3, 1, 0].map((count, i) => ({ date: `2026-03-0${i + 1}`, count }));
  expect(longestStreak(days)).toEqual({ length: 3, start: "2026-03-04", end: "2026-03-06" });
});
