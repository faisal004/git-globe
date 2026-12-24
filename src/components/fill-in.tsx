"use client";

import { useEffect, useState } from "react";
import Loading from "@/app/[username]/loading";
import { loadRepos, type PublicRepos } from "@/lib/public-github";
import type { YearData } from "@/lib/types";
import { Globe } from "./globe";

const asked = new Map<string, Promise<PublicRepos>>();

/** The server had no GitHub requests left, so load the repos from here with the visitor's own. */
export function FillIn({ data }: { data: YearData }) {
  const [full, setFull] = useState<YearData | null>(null);
  useEffect(() => {
    let gone = false;
    const key = `${data.login}/${data.year}`;
    const answer = asked.get(key) ?? loadRepos(data.login, data.year, true);
    asked.set(key, answer);
    answer
      .then(({ login, unfinished, ...found }) => {
        if (unfinished) asked.delete(key);
        const better = found.repos.length >= data.repos.length;
        return better
          ? { ...data, ...found, login: login ?? data.login, pullRequests: found.pullRequests ?? data.pullRequests }
          : data;
      })
      .catch(() => data)
      .then((next) => { if (!gone) setFull(next); });
    return () => { gone = true; };
  }, [data]);
  return full ? <Globe data={full} /> : <Loading />;
}
