import type { Metadata, Viewport } from "next";
import "@fontsource-variable/geist";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: "Git Globe: your GitHub year in a snow globe",
  description: "Type a GitHub username and walk around their year as a tiny city inside a snow globe.",
};

export const viewport: Viewport = { themeColor: "#141a45" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
