import type { Metadata } from "next";
import "./globals.css";
import { AppStateProvider } from "@/components/providers/AppStateProvider";
import { AppShell } from "@/components/layout/AppShell";

export const metadata: Metadata = {
  title: "ClassRescue — Timetable Disruption Management",
  description:
    "AI-powered timetable disruption management and deterministic recovery workspace for college timetable coordinators.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#faf9f6] text-[#0f172a]">
        <AppStateProvider>
          <AppShell>{children}</AppShell>
        </AppStateProvider>
      </body>
    </html>
  );
}
