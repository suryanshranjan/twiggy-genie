import type { Metadata, Viewport } from "next";
import { Anek_Latin, Spline_Sans_Mono } from "next/font/google";
import "./globals.css";

const sans = Anek_Latin({ subsets: ["latin"], variable: "--sans" });
const mono = Spline_Sans_Mono({ subsets: ["latin"], variable: "--mono" });

export const metadata: Metadata = {
  title: { default: "Twiggy", template: "%s | Twiggy" },
  description: "Order food by saying what you feel like eating.",
};
export const viewport: Viewport = { themeColor: "#ffffff" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
