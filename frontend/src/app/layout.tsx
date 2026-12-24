import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Krikbuzz Live",
  description: "Follow the simulated T20 match with a live scoreboard and ball-by-ball updates.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
