import { groupCommits, repoPath, type FoundCommit, type PublicRepo } from "./normalise";
import type { RepoYear } from "./types";

// Public GitHub data that needs no token. It runs on the server first. When the server's allowance is used up,
// it runs again in the visitor's browser, which has an allowance of its own.

export type FailureReason = "not-found" | "rate-limited" | "unavailable";

export class GitHubError extends Error {
  constructor(public reason: FailureReason) {
    super(reason);
  }
}

// Browsers set their own User-Agent, and may reuse GitHub's answers for the minute it allows.
const onServer = typeof window === "undefined";
const HEADERS: Record<string, string> = {
  Accept: "application/vnd.github+json",
  ...(onServer && { "User-Agent": "git-globe" }),
};

export async function request(url: string, init?: RequestInit) {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: { ...HEADERS, ...init?.headers },
      cache: onServer ? "no-store" : "default",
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

export function yearRange(year: number) {
  const end = new Date(Math.min(Date.now(), Date.UTC(year, 11, 31, 23, 59, 59)));
  return { from: `${year}-01-01T00:00:00Z`, to: end.toISOString() };
}

const API = "https://api.github.com";
const PAGE = 100;

/** Commit count for one repo: ask for one commit per page and read the last page number. */
async function countCommits(login: string, repo: string, from: string, to: string) {
  const url = `${API}/repos/${repo}/commits?author=${login}&since=${from}&until=${to}&per_page=1`;
  const response = await request(url);
  const last = response.headers.get("link")?.match(/[?&]page=(\d+)>; rel="last"/);
  if (last) return Number(last[1]);
  return ((await response.json()) as unknown[]).length;
}

/**
 * The year's public commits, whoever owns the repo. Search has its own allowance of 10 requests a minute, so a
 * very busy year is read from the user's own repos only, from both ends: the newest 300 commits and the oldest 100.
 * That also skips the many copies other people keep of famous repos.
 */
async function searchCommits(login: string, year: number) {
  const read = async (order: "asc" | "desc", page: number, scope = "") => {
    const q = `author:${login}+author-date:${year}-01-01..${year}-12-31+is:public${scope}`;
    const response = await request(`${API}/search/commits?q=${q}&sort=author-date&order=${order}&per_page=${PAGE}&page=${page}`);
    return (await response.json()) as { total_count: number; items: FoundCommit[] };
  };
  const first = await read("desc", 1);
  const total = first.total_count;
  if (total > 5 * PAGE) {
    const own = `+user:${login}`;
    const ends = await Promise.all([read("desc", 1, own), read("desc", 2, own), read("desc", 3, own), read("asc", 1, own)]);
    return { commits: ends.flatMap((page) => page.items), complete: false, busy: true };
  }
  const rest = Array.from({ length: Math.max(0, Math.ceil(total / PAGE) - 1) }, (_, i) => i + 2);
  const pages = await Promise.allSettled(rest.map((page) => read("desc", page)));
  const commits = [first, ...pages.flatMap((page) => page.status === "fulfilled" ? [page.value] : [])].flatMap((page) => page.items);
  return { commits, complete: commits.length >= total, busy: false };
}

async function countPullRequests(login: string, year: number) {
  const q = `author:${login}+type:pr+created:${year}-01-01..${year}-12-31`;
  const response = await request(`${API}/search/issues?q=${q}&per_page=1`);
  return ((await response.json()) as { total_count: number }).total_count;
}

export type PublicRepos = {
  /** The login as its owner writes it, when we know it. */
  login: string | null;
  repos: RepoYear[];
  pullRequests: number | null;
  partial: boolean;
  /** Something didn't load, so it's worth asking again. */
  unfinished: boolean;
};

/** `countAnyway` counts commits repo by repo when search is busy. It costs up to 12 requests. */
export async function loadRepos(login: string, year: number, countAnyway: boolean): Promise<PublicRepos> {
  const { from, to } = yearRange(year);
  const [list, search, pullRequests] = await Promise.all([
    request(`${API}/users/${login}/repos?sort=pushed&per_page=100`).then((r) => r.json() as Promise<PublicRepo[]>).catch(() => null),
    searchCommits(login, year).catch(() => null),
    countPullRequests(login, year).catch(() => null),
  ]);
  const owned = list ?? [];
  let repos: RepoYear[] = [];
  if (search) {
    // The repo list covers the user's own. Look up the stars and language of a few they helped with.
    const known = new Set(owned.map((repo) => repo.full_name));
    const others = list ? groupCommits(search.commits, owned).filter((repo) => !known.has(repoPath(repo))).slice(0, 5) : [];
    const looked = await Promise.allSettled(
      others.map(async (repo) => (await (await request(`${API}/repos/${repoPath(repo)}`)).json()) as PublicRepo),
    );
    repos = groupCommits(search.commits, [...owned, ...looked.flatMap((r) => r.status === "fulfilled" ? [r.value] : [])]);
    if (search.busy) {
      // Search doesn't reach every commit, so ask the biggest repos for their real totals.
      await Promise.allSettled(repos.slice(0, 8).map(async (repo) => {
        repo.commits = Math.max(repo.commits, await countCommits(login, repoPath(repo), from, to));
      }));
    }
  } else if (countAnyway) {
    const candidates = owned.filter((repo) => !repo.fork && repo.pushed_at >= from).slice(0, 12);
    const counted = await Promise.allSettled(candidates.map(async (repo): Promise<RepoYear> => ({
      name: repo.name,
      url: repo.html_url,
      commits: await countCommits(login, repo.full_name, from, to),
      stars: repo.stargazers_count,
      language: repo.language,
      color: null,
      days: [],
    })));
    repos = counted.flatMap((r) => r.status === "fulfilled" && r.value.commits > 0 ? [r.value] : []);
  }
  return {
    login: owned[0]?.owner.login ?? null,
    repos: repos.sort((a, b) => b.commits - a.commits),
    pullRequests,
    partial: !search?.complete,
    unfinished: !list || !search || (!search.complete && !search.busy) || pullRequests === null,
  };
}
