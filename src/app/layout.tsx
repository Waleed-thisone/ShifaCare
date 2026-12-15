import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "ShifaCare Family Clinic — AI Clinic Booking Assistant",
  description:
    "Book, reschedule or cancel your appointment by chat. AI understands, code decides.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-dvh bg-surface text-ink">{children}</body>
    </html>
  );
}
