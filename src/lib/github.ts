import "server-only";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { normaliseGraphQL, parseCalendar, type GraphQLUser } from "./normalise";
import { busiestDay, longestStreak } from "./stats";
import type { RepoYear, YearData } from "./types";

export type FailureReason = "not-found" | "rate-limited" | "unavailable";
export type YearResult = { ok: true; data: YearData } | { ok: false; reason: FailureReason };

class GitHubError extends Error {
  constructor(public reason: FailureReason) {
    super(reason);
  }
}

const USERNAME = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
export const isUsername = (value: string) => USERNAME.test(value);

const HEADERS = { "User-Agent": "git-globe", Accept: "application/vnd.github+json" };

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

async function request(url: string, init?: RequestInit) {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: { ...HEADERS, ...init?.headers },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new GitHubError("unavailable");
  }
  if (response.status === 404) throw new GitHubError("not-found");
  if (response.status === 403 || response.status === 429) throw new GitHubError("rate-limited");
  if (!response.ok) throw new GitHubError("unavailable");
  return response;
}

function yearRange(year: number) {
  const end = new Date(Math.min(Date.now(), Date.UTC(year, 11, 31, 23, 59, 59)));
  return { from: `${year}-01-01T00:00:00Z`, to: end.toISOString() };
}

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

type RestRepo = {
  name: string;
  html_url: string;
  fork: boolean;
  stargazers_count: number;
  language: string | null;
  pushed_at: string;
};

/** Commit count for one repo: ask for one commit per page and read the last page number. */
async function countCommits(login: string, repo: string, from: string, to: string) {
  const url = `https://api.github.com/repos/${login}/${encodeURIComponent(repo)}/commits?author=${login}&since=${from}&until=${to}&per_page=1`;
  const response = await request(url);
  const last = response.headers.get("link")?.match(/[?&]page=(\d+)>; rel="last"/);
  if (last) return Number(last[1]);
  return ((await response.json()) as unknown[]).length;
}

/** No token: the public calendar page, plus the user's 12 most recently pushed repos. */
async function fromPublicPages(login: string, year: number): Promise<YearData> {
  const { from, to } = yearRange(year);
  const profile = (await (await request(`https://api.github.com/users/${login}`)).json()) as {
    login: string;
    name: string | null;
  };
  const [html, repos] = await Promise.all([
    request(
      `https://github.com/users/${login}/contributions?from=${year}-01-01&to=${year}-12-31`,
      { headers: { Accept: "text/html" } },
    ).then((r) => r.text()),
    request(`https://api.github.com/users/${login}/repos?sort=pushed&per_page=100`).then(
      (r) => r.json() as Promise<RestRepo[]>,
    ),
  ]);
  const days = parseCalendar(html).filter((day) => day.date <= to.slice(0, 10));
  if (days.length === 0) throw new GitHubError("unavailable");

  const candidates = repos.filter((repo) => !repo.fork && repo.pushed_at >= from).slice(0, 12);
  const counted = await Promise.all(
    candidates.map(async (repo): Promise<RepoYear | null> => {
      try {
        const commits = await countCommits(profile.login, repo.name, from, to);
        if (commits === 0) return null;
        return {
          name: repo.name,
          url: repo.html_url,
          commits,
          stars: repo.stargazers_count,
          language: repo.language,
          color: null,
          days: [],
        };
      } catch (error) {
        // An empty repo answers 409. Leave it out, but don't hide a rate limit.
        if (error instanceof GitHubError && error.reason === "rate-limited") throw error;
        return null;
      }
    }),
  );
  return {
    login: profile.login,
    name: profile.name,
    year,
    total: days.reduce((sum, day) => sum + day.count, 0),
    days,
    repos: counted.filter((repo) => repo !== null).sort((a, b) => b.commits - a.commits),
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
  ["globe-year-v1"],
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
