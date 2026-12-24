import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { buildCity } from "@/lib/city";
import { getYear } from "@/lib/github";
import { postcard } from "@/lib/postcard";
import { sampleYear } from "@/lib/sample";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "A snow globe with a tiny city built from a year of GitHub activity";

const font = (file: string) => readFile(join(process.cwd(), "src/assets", file));

export default async function Image({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const year = new Date().getUTCFullYear();
  const [result, display, text] = await Promise.all([
    getYear(username, year),
    font("caprasimo-400.woff"),
    font("figtree-500.woff"),
  ]);
  const data = result.ok ? result.data : null;
  const art = Buffer.from(postcard(buildCity(data ?? sampleYear(year)))).toString("base64");
  const title = data ? data.login : "Git Globe";

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", background: "linear-gradient(180deg, #071b3d, #1b5580)", color: "#fff", padding: "0 56px 0 72px", justifyContent: "space-between" }}>
        <div style={{ display: "flex", flexDirection: "column", width: 540 }}>
          <div style={{ fontFamily: "Caprasimo", fontSize: Math.min(84, Math.floor(880 / title.length)), lineHeight: 1.05, letterSpacing: "-0.01em" }}>{title}</div>
          <div style={{ fontFamily: "Figtree", fontSize: 38, marginTop: 24, color: "#ffc857" }}>
            {data ? `${data.total.toLocaleString("en-US")} contributions in ${year}` : "Your GitHub year in a snow globe"}
          </div>
          {data?.streak && <div style={{ fontFamily: "Figtree", fontSize: 30, marginTop: 10, color: "#dbe6f2" }}>{`${data.streak.length}-day streak`}</div>}
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`data:image/svg+xml;base64,${art}`} width={520} height={580} alt="" />
      </div>
    ),
    { ...size, fonts: [{ name: "Caprasimo", data: display, weight: 400 }, { name: "Figtree", data: text, weight: 500 }] },
  );
}
