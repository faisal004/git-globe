import type { Metadata, Viewport } from "next";
import { PREVIEW } from "@/lib/preview";
import "@fontsource/caprasimo";
import "@fontsource/figtree/400.css";
import "@fontsource/figtree/500.css";
import "@fontsource/figtree/600.css";
import "@fontsource/figtree/700.css";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: "Git Globe: your GitHub year in a snow globe",
  description: "Type a GitHub username and walk around their year as a tiny city inside a snow globe.",
  openGraph: { images: [PREVIEW] },
  twitter: { card: "summary_large_image", images: [PREVIEW] },
};

export const viewport: Viewport = { themeColor: "#0b2447" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
