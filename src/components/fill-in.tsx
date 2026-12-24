"use client";

import { useEffect, useState } from "react";
import Loading from "@/app/[username]/loading";
import { loadRepos, type PublicRepos } from "@/lib/public-github";
import type { YearData } from "@/lib/types";
import { Globe } from "./globe";

const KEEP = 6 * 60 * 60 * 1000;
const asked = new Map<string, Promise<PublicRepos>>();

/** Repos for a year, kept in this browser for six hours once they have all loaded. */
async function reposFor(login: string, year: number): Promise<PublicRepos> {
  const key = `globe-v1/${login}/${year}`;
  try {
    const kept = JSON.parse(localStorage.getItem(key) ?? "null") as { at: number; found: PublicRepos } | null;
    if (kept && Date.now() - kept.at < KEEP) return kept.found;
  } catch {
    // Storage can be blocked or full. The globe works without it.
  }
  const found = await loadRepos(login, year);
  if (!found.unfinished) {
    try {
      localStorage.setItem(key, JSON.stringify({ at: Date.now(), found }));
    } catch {}
  }
  return found;
}

/** The server only reads the calendar. This loads the repos from the visitor's browser, then shows the globe. */
export function FillIn({ data }: { data: YearData }) {
  const [full, setFull] = useState<YearData | null>(null);
  useEffect(() => {
    let gone = false;
    const key = `${data.login}/${data.year}`;
    const answer = asked.get(key) ?? reposFor(data.login, data.year);
    asked.set(key, answer);
    answer
      .then(({ login, unfinished, ...found }) => {
        if (unfinished) asked.delete(key);
        return { ...data, ...found, login: login ?? data.login };
      })
      .catch(() => data)
      .then((next) => { if (!gone) setFull(next); });
    return () => { gone = true; };
  }, [data]);
  return full ? <Globe data={full} /> : <Loading />;
}
