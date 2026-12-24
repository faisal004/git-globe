import { busiestDay, longestStreak } from "./stats";
import type { Day, YearData } from "./types";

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
