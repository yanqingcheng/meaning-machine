import { Source_Sans_3, Source_Serif_4 } from "next/font/google";

export const sourceSerif = Source_Serif_4({
  subsets: ["latin"],
  style: "normal",
  display: "swap",
  variable: "--font-source-serif",
});

export const sourceSans = Source_Sans_3({
  subsets: ["latin"],
  style: "normal",
  display: "swap",
  variable: "--font-source-sans",
});
