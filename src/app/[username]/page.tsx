import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FillIn } from "@/components/fill-in";
import { Globe } from "@/components/globe";
import { UsernameForm } from "@/components/username-form";
import { getYear, isUsername } from "@/lib/github";
import { PREVIEW } from "@/lib/preview";

type Props = { params: Promise<{ username: string }> };
const thisYear = () => new Date().getUTCFullYear();

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  const result = await getYear(username, thisYear());
  if (!result.ok) return { title: "Git Globe", robots: { index: false } };
  const { login, year, total } = result.data;
  const title = `${login}’s ${year} in a snow globe`;
  const description = `${total.toLocaleString("en-US")} GitHub contributions, built into a tiny city. Give it a shake.`;
  return {
    title,
    description,
    openGraph: { title, description, images: [PREVIEW] },
    twitter: { card: "summary_large_image", title, description, images: [PREVIEW] },
  };
}

const PROBLEMS = {
  "not-found": ["Nobody by that name", "GitHub has no user called"],
  "rate-limited": ["GitHub needs a breather", "Too many globes were made this hour. Try again in a little while for"],
  unavailable: ["GitHub didn’t answer", "Try again in a minute for"],
} as const;

export default async function UserGlobe({ params }: Props) {
  const { username } = await params;
  if (!isUsername(username)) notFound();
  const result = await getYear(username, thisYear());
  if (result.ok) {
    const View = result.data.unfinished ? FillIn : Globe;
    return <View key={result.data.login} data={result.data} />;
  }
  const [title, text] = PROBLEMS[result.reason];
  return (
    <main className="plain">
      <h1>{title}</h1>
      <p className="lead">{text} {username}.</p>
      <UsernameForm label="Try a username" />
      <Link className="note" href="/">Back to the start</Link>
    </main>
  );
}
