import "server-only";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { normaliseGraphQL, parseCalendar, type GraphQLUser } from "./normalise";
import { GitHubError, request, yearRange, type FailureReason } from "./public-github";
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

/**
 * No token: read the public calendar page. The visitor's browser loads the repos, because GitHub limits requests
 * per address and Workers share theirs. It also keeps the work here small enough for Cloudflare's free plan.
 */
async function fromPublicPages(login: string, year: number): Promise<YearData> {
  const html = await request(
    `https://github.com/users/${login}/contributions?from=${year}-01-01&to=${year}-12-31`,
    { headers: { Accept: "text/html" } },
  ).then((r) => r.text());
  const today = yearRange(year).to.slice(0, 10);
  const days = parseCalendar(html).filter((day) => day.date <= today);
  if (days.length === 0) throw new GitHubError("unavailable");
  return {
    login,
    name: null,
    year,
    total: days.reduce((sum, day) => sum + day.count, 0),
    days,
    repos: [],
    unfinished: true,
    privateCount: 0,
    pullRequests: null,
    reviews: null,
    issues: null,
    streak: longestStreak(days),
    busiest: busiestDay(days),
  };
}

const cachedYear = unstable_cache(
  async (login: string, year: number) => {
    const token = process.env.GITHUB_TOKEN;
    return token ? fromGraphQL(login, year, token) : fromPublicPages(login, year);
  },
  ["globe-year-v5"],
  { revalidate: 6 * 60 * 60 },
);

export const getYear = cache(async (username: string, year: number): Promise<YearResult> => {
  if (!isUsername(username)) return { ok: false, reason: "not-found" };
  try {
    return { ok: true, data: await cachedYear(username.toLowerCase(), year) };
  } catch (error) {
    const reason = (error as { reason?: FailureReason }).reason;
    if (!reason) console.error("Could not load GitHub year", error);
    return { ok: false, reason: reason ?? "unavailable" };
  }
});
