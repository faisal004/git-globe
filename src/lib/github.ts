import "server-only";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { normaliseGraphQL, parseCalendar, type GraphQLUser } from "./normalise";
import { GitHubError, loadRepos, request, yearRange, type FailureReason } from "./public-github";
import { busiestDay, longestStreak } from "./stats";
import type { YearData } from "./types";

export type YearResult = { ok: true; data: YearData } | { ok: false; reason: FailureReason };

const USERNAME = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
export const isUsername = (value: string) => USERNAME.test(value);

const QUERY = `query($login:String!,$from:DateTime!,$to:DateTime!){
  user(login:$login){
    login name
    contributionsCollection(from:$from,to:$to){
      totalPullRequestContributions totalPullRequestReviewContributions totalIssueContributions
      restrictedContributionsCount
      contributionCalendar{ totalContributions weeks{ contributionDays{ date contributionCount } } }
      commitContributionsByRepository(maxRepositories:100){
        repository{ name url isPrivate stargazerCount primaryLanguage{ name color } }
        contributions(first:100,orderBy:{field:OCCURRED_AT,direction:ASC}){
          totalCount nodes{ occurredAt commitCount }
        }
      }
    }
  }
}`;

async function fromGraphQL(login: string, year: number, token: string): Promise<YearData> {
  const response = await request("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ query: QUERY, variables: { login, ...yearRange(year) } }),
  });
  const body = (await response.json()) as {
    data?: { user: GraphQLUser | null };
    errors?: { type?: string }[];
  };
  if (body.errors?.some((error) => error.type === "NOT_FOUND")) throw new GitHubError("not-found");
  if (body.errors?.some((error) => error.type === "RATE_LIMITED")) throw new GitHubError("rate-limited");
  if (!body.data?.user) throw new GitHubError("unavailable");
  return normaliseGraphQL(body.data.user, year);
}

/** The calendar was read, but some of the repos weren't. Thrown so it is never cached in place of a full year. */
class Unfinished extends Error {
  constructor(public data: YearData) {
    super("unfinished");
  }
}

/** No token: the public calendar page, then whatever GitHub's public API will give us. */
async function fromPublicPages(login: string, year: number): Promise<YearData> {
  const html = await request(
    `https://github.com/users/${login}/contributions?from=${year}-01-01&to=${year}-12-31`,
    { headers: { Accept: "text/html" } },
  ).then((r) => r.text());
  const today = yearRange(year).to.slice(0, 10);
  const days = parseCalendar(html).filter((day) => day.date <= today);
  if (days.length === 0) throw new GitHubError("unavailable");
  const { login: written, unfinished, ...found } = await loadRepos(login, year, false);
  const data: YearData = {
    login: written ?? login,
    name: null,
    year,
    total: days.reduce((sum, day) => sum + day.count, 0),
    days,
    ...found,
    privateCount: 0,
    reviews: null,
    issues: null,
    streak: longestStreak(days),
    busiest: busiestDay(days),
  };
  if (unfinished) throw new Unfinished({ ...data, unfinished });
  return data;
}

/** Unfinished years are kept for a minute, so one busy page doesn't ask GitHub over and over. */
const recent = new Map<string, { data: YearData; until: number }>();

const cachedYear = unstable_cache(
  async (login: string, year: number) => {
    const token = process.env.GITHUB_TOKEN;
    return token ? fromGraphQL(login, year, token) : fromPublicPages(login, year);
  },
  ["globe-year-v4"],
  { revalidate: 6 * 60 * 60 },
);

export const getYear = cache(async (username: string, year: number): Promise<YearResult> => {
  if (!isUsername(username)) return { ok: false, reason: "not-found" };
  const login = username.toLowerCase();
  const waiting = recent.get(login);
  if (waiting && waiting.until > Date.now()) return { ok: true, data: waiting.data };
  try {
    return { ok: true, data: await cachedYear(login, year) };
  } catch (error) {
    if (error instanceof Unfinished) {
      if (recent.size > 500) recent.clear();
      recent.set(login, { data: error.data, until: Date.now() + 60_000 });
      return { ok: true, data: error.data };
    }
    const reason = (error as { reason?: FailureReason }).reason;
    if (!reason) console.error("Could not load GitHub year", error);
    return { ok: false, reason: reason ?? "unavailable" };
  }
});
