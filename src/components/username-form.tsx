"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";

export function UsernameForm({ label, action = "Make a globe" }: { label: string; action?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("username"));
    // Accept a pasted profile link too.
    const login = value.trim().replace(/^(https?:\/\/)?(www\.)?github\.com\//i, "").replace(/^@/, "").split("/")[0];
    if (!/^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i.test(login)) {
      setError(login ? "GitHub usernames only use letters, numbers and hyphens." : "Type a GitHub username first.");
      return;
    }
    setError("");
    start(() => router.push(`/${login}`));
  };

  return (
    <form className="ask" onSubmit={submit} noValidate>
      <label htmlFor="username">{label}</label>
      <div className="row">
        <input id="username" name="username" placeholder="GitHub username" autoComplete="off" autoCapitalize="none" spellCheck={false} />
        <button className="button main" disabled={pending}>{pending ? "Fetching year…" : action}</button>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
