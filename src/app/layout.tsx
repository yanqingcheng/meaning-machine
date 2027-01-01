import type { ReactNode } from "react";
import { connection } from "next/server";
import "./style.css";
export const metadata = {
  title: "Meaning Machine",
  description: "An atlas of memories, hopes and visions of a good life.",
};
export default async function Layout({ children }: { children: ReactNode }) {
  await connection();
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
