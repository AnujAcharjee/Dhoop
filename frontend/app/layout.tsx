import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dhoop — A little more sunshine",
  description: "Plan your day around the sun, right where you live.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
