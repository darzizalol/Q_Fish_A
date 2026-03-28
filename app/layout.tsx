import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  description:
    "Autonomous frontend QA agent that stress-tests URLs, captures evidence, and builds visual reports.",
  title: "Q Fish A"
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
