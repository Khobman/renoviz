import type { Metadata } from "next";
import { Instrument_Sans, Instrument_Serif } from "next/font/google";
import "./globals.css";

const ui = Instrument_Sans({ subsets: ["latin"], variable: "--font-ui" });
const display = Instrument_Serif({ subsets: ["latin"], weight: "400", variable: "--font-display-face" });

export const metadata: Metadata = {
  title: "Renoviz — Renovation visualization studio",
  description: "Turn renovation blueprints into interactive 3D experiences your clients can explore.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${ui.variable} ${display.variable}`}>
      <body>{children}</body>
    </html>
  );
}
