import { busiestDay, longestStreak } from "./stats";
import type { Day, RepoYear, YearData } from "./types";

export type GraphQLUser = {
  login: string;
  name: string | null;
  contributionsCollection: {
    totalPullRequestContributions: number;
    totalPullRequestReviewContributions: number;
    totalIssueContributions: number;
    restrictedContributionsCount: number;
    contributionCalendar: {
      totalContributions: number;
      weeks: { contributionDays: { date: string; contributionCount: number }[] }[];
    };
    commitContributionsByRepository: {
      repository: {
        name: string;
        url: string;
        isPrivate: boolean;
        stargazerCount: number;
        primaryLanguage: { name: string; color: string | null } | null;
      };
      contributions: {
        totalCount: number;
        nodes: { occurredAt: string; commitCount: number }[];
      };
    }[];
  };
};

export function normaliseGraphQL(user: GraphQLUser, year: number): YearData {
  const c = user.contributionsCollection;
  const days = c.contributionCalendar.weeks
    .flatMap((week) => week.contributionDays)
    .filter((day) => day.date.startsWith(String(year)))
    .map((day) => ({ date: day.date, count: day.contributionCount }));

  // The token's owner can see their own private repos through the API. This page is public,
  // so those repos are only ever counted, never named.
  const hidden = c.commitContributionsByRepository.filter((r) => r.repository.isPrivate);
  const visible = c.commitContributionsByRepository.filter((r) => !r.repository.isPrivate);

  return {
    login: user.login,
    name: user.name,
    year,
    total: c.contributionCalendar.totalContributions,
    days,
    repos: visible
      .map(({ repository, contributions }) => ({
        name: repository.name,
        url: repository.url,
        commits: contributions.totalCount,
        stars: repository.stargazerCount,
        language: repository.primaryLanguage?.name ?? null,
        color: repository.primaryLanguage?.color ?? null,
        days: contributions.nodes.map((n) => ({
          date: n.occurredAt.slice(0, 10),
          count: n.commitCount,
        })),
      }))
      .sort((a, b) => b.commits - a.commits),
    partial: c.commitContributionsByRepository.length >= 100,
    privateCount:
      c.restrictedContributionsCount +
      hidden.reduce((sum, r) => sum + r.contributions.totalCount, 0),
    pullRequests: c.totalPullRequestContributions,
    reviews: c.totalPullRequestReviewContributions,
    issues: c.totalIssueContributions,
    streak: longestStreak(days),
    busiest: busiestDay(days),
  };
}

export type PublicRepo = {
  name: string;
  full_name: string;
  html_url: string;
  owner: { login: string };
  fork: boolean;
  stargazers_count: number;
  language: string | null;
  pushed_at: string;
};

export type FoundCommit = {
  sha: string;
  commit: { author: { date: string } };
  repository: { name: string; full_name: string; html_url: string; private: boolean };
};

export const repoPath = (repo: { url: string }) => repo.url.replace("https://github.com/", "");

/**
 * Turns a list of commits into one entry per repo, with the days each was worked on. A commit found in several
 * copies of a repo counts once, for the known copy if there is one.
 */
export function groupCommits(commits: FoundCommit[], known: PublicRepo[]): RepoYear[] {
  const details = new Map(known.map((repo) => [repo.full_name, repo]));
  const repos = new Map<string, { repo: RepoYear; days: Map<string, number> }>();
  const unique = new Map<string, FoundCommit>();
  for (const found of commits) {
    if (found.repository.private) continue;
    const other = unique.get(found.sha);
    if (!other || (details.has(found.repository.full_name) && !details.has(other.repository.full_name))) unique.set(found.sha, found);
  }
  for (const { commit, repository } of unique.values()) {
    let entry = repos.get(repository.full_name);
    if (!entry) {
      const detail = details.get(repository.full_name);
      entry = {
        repo: {
          name: repository.name,
          url: repository.html_url,
          commits: 0,
          stars: detail?.stargazers_count ?? 0,
          language: detail?.language ?? null,
          color: null,
          days: [],
        },
        days: new Map(),
      };
      repos.set(repository.full_name, entry);
    }
    const date = commit.author.date.slice(0, 10);
    entry.repo.commits += 1;
    entry.days.set(date, (entry.days.get(date) ?? 0) + 1);
  }
  return [...repos.values()]
    .map(({ repo, days }) => ({
      ...repo,
      days: [...days].map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date)),
    }))
    .sort((a, b) => b.commits - a.commits);
}

/** Reads github.com/users/<login>/contributions, the same calendar shown on a profile. */
export function parseCalendar(html: string): Day[] {
  const dates = new Map<string, string>();
  for (const [cell] of html.matchAll(/<td[^>]*data-date="[^"]*"[^>]*>/g)) {
    const date = cell.match(/data-date="(\d{4}-\d{2}-\d{2})"/);
    const id = cell.match(/\sid="([^"]+)"/);
    if (date && id) dates.set(id[1], date[1]);
  }
  const days: Day[] = [];
  for (const [, id, label] of html.matchAll(/<tool-tip[^>]*\sfor="([^"]+)"[^>]*>([^<]*)/g)) {
    const date = dates.get(id);
    if (!date) continue;
    const count = label.trim().match(/^([\d,]+) contribution/);
    days.push({ date, count: count ? Number(count[1].replaceAll(",", "")) : 0 });
  }
  return days.sort((a, b) => a.date.localeCompare(b.date));
}
