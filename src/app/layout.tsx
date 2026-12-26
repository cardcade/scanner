import type { Metadata, Viewport } from "next";
import { Bungee, Rubik } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const display = Bungee({ weight: "400", subsets: ["latin"], variable: "--font-display" });
const body = Rubik({ subsets: ["latin"], variable: "--font-body" });

export const metadata: Metadata = { title: "Cardcade inventory", robots: { index: false } };
export const viewport: Viewport = { themeColor: "#0b45d9" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" className={`${display.variable} ${body.variable}`}><body>{children}</body></html>;
}
