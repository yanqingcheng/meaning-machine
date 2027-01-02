import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { connection } from "next/server";
import { sourceSans, sourceSerif } from "./ui/fonts";
import "./style.css";

export const metadata: Metadata = {
  title: "Meaning Machine",
  description:
    "A collaborative project inviting you to share with the world what a good life means for you, what you find meaningful, and your hopes for 2027.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
};

export default async function Layout({ children }: { children: ReactNode }) {
  await connection();
  return (
    <html lang="en" className={`${sourceSerif.variable} ${sourceSans.variable}`}>
      <body>{children}</body>
    </html>
  );
}
