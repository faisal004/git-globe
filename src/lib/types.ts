export type Day = { date: string; count: number };

export type RepoYear = {
  name: string;
  url: string;
  commits: number;
  stars: number;
  language: string | null;
  color: string | null;
  /** Commits per active day, oldest first. Empty when GitHub didn't give us dates. */
  days: Day[];
};

export type Streak = { length: number; start: string; end: string };

export type YearData = {
  login: string;
  name: string | null;
  year: number;
  total: number;
  days: Day[];
  repos: RepoYear[];
  /** GitHub has more commits or repos than we could read. */
  partial?: boolean;
  /** The server ran out of GitHub requests. The browser should load the repos. */
  unfinished?: boolean;
  /** Contributions in private repos. Only a number: never names. */
  privateCount: number;
  pullRequests: number | null;
  reviews: number | null;
  issues: number | null;
  streak: Streak | null;
  busiest: Day | null;
  sample?: boolean;
};
