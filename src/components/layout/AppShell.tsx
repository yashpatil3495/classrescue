"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  CalendarDays,
  History,
  LayoutDashboard,
  Loader2,
  LogIn,
  LogOut,
  Megaphone,
  Menu,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
  X,
} from "lucide-react";
import { useAppState } from "@/components/providers/AppStateProvider";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/timetable", label: "Timetable", icon: CalendarDays },
  { href: "/rescue", label: "AI Rescue", icon: Sparkles },
  { href: "/resources", label: "Resources", icon: Users },
  { href: "/notices", label: "Student Notices", icon: Megaphone },
  { href: "/student", label: "Public Student View", icon: CalendarDays },
  { href: "/import", label: "CSV Import", icon: Upload },
  { href: "/history", label: "Activity History", icon: History },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    metrics,
    state,
    auth,
    aiStatus,
    resetDemo,
    refreshState,
    signOut,
    hydrated,
    loading,
    error,
    configVersion,
  } = useAppState();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  // Public student page renders its own compact mobile-first layout without coordinator chrome
  if (pathname.startsWith("/student")) {
    return <>{children}</>;
  }

  const renderBadgeCount = (href: string): number | null => {
    if (!hydrated) return null;
    if (href === "/rescue" && metrics.unresolvedLectures > 0) {
      return metrics.unresolvedLectures;
    }
    if (href === "/notices" && state.notices.length > 0) {
      return state.notices.length;
    }
    if (href === "/history" && state.activeDisruptions.length > 0) {
      return state.activeDisruptions.length;
    }
    return null;
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0b192c] text-slate-200">
      {/* Brand header */}
      <div className="flex h-16 items-center gap-3 border-b border-white/10 px-5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
          <ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold tracking-tight text-white">
            ClassRescue
          </div>
          <div className="truncate text-[11px] text-slate-400">
            Coordinator Console
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="ml-auto rounded-md p-1.5 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden cursor-pointer"
          aria-label="Close navigation menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const isActive =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);
          const Icon = item.icon;
          const badge = renderBadgeCount(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                isActive
                  ? "bg-blue-600/20 text-white ring-1 ring-inset ring-blue-500/40"
                  : "text-slate-300 hover:bg-white/5 hover:text-white"
              }`}
              aria-current={isActive ? "page" : undefined}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  isActive
                    ? "text-blue-400"
                    : "text-slate-400 group-hover:text-slate-200"
                }`}
              />
              <span className="truncate">{item.label}</span>
              {badge !== null && (
                <span
                  className={`ml-auto rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums leading-none ${
                    item.href === "/rescue"
                      ? "bg-rose-500/20 text-rose-200"
                      : "bg-white/10 text-slate-200"
                  }`}
                >
                  {badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Bottom status / reset */}
      <div className="border-t border-white/10 p-4 space-y-3">
        <div className="rounded-lg bg-[#13253e] px-3 py-2.5 text-xs">
          <div className="flex items-center gap-2 font-medium text-slate-200">
            <span
              className={`h-2 w-2 rounded-full ${
                aiStatus?.configured ? "bg-emerald-400" : "bg-amber-400"
              }`}
              aria-hidden="true"
            />
            <span>{aiStatus?.configured ? "AI Connected" : "Fallback Parser"}</span>
          </div>
          <p className="mt-1 truncate text-[11px] text-slate-400">
            {aiStatus?.providerLabel ?? "Checking server config…"}
          </p>
        </div>

        {auth.authenticated && auth.user ? (
          <div className="rounded-lg bg-[#13253e] px-3 py-2.5 text-xs">
            <div className="truncate font-medium text-white">
              {auth.user.name ?? auth.user.email}
            </div>
            <div className="truncate text-[11px] text-slate-400">
              {auth.isCoordinator
                ? "Verified coordinator"
                : !auth.emailVerified
                ? "Viewer · email unverified"
                : "Viewer (read-only)"}
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300 hover:text-white cursor-pointer"
            >
              <LogOut className="h-3 w-3" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        ) : (
          <Link
            href="/login"
            onClick={() => setMobileOpen(false)}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            Sign In / Sign Up
          </Link>
        )}

        {auth.isCoordinator && (
          <button
            type="button"
            onClick={() => setResetOpen(true)}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset Demo
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#faf9f6]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 lg:block sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="absolute inset-0 bg-[#081220]/60"
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              initial={{ x: -260 }}
              animate={{ x: 0 }}
              exit={{ x: -260 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
              className="relative z-10 h-full w-64 shadow-2xl"
            >
              {sidebarContent}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center gap-4 border-b border-[#e6e3dd] bg-white/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="rounded-lg border border-[#e6e3dd] p-2 text-slate-600 hover:bg-stone-50 hover:text-slate-900 lg:hidden cursor-pointer"
            aria-label="Open navigation menu"
          >
            <Menu className="h-4.5 w-4.5" />
          </button>

          <div className="flex min-w-0 items-center gap-3">
            <span className="truncate text-sm font-medium text-slate-900">
              Schedule Window
            </span>
            <span className="hidden rounded-md border border-[#e6e3dd] bg-[#f4f2ee] px-2 py-0.5 text-xs font-medium text-slate-700 tabular-nums sm:inline-flex">
              10:00 AM–1:00 PM
            </span>
          </div>

          <div className="ml-auto flex items-center gap-2.5 sm:gap-3">
            {hydrated && (
              <div
                className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium sm:flex ${
                  metrics.detectedConflicts > 0
                    ? "border-rose-200 bg-rose-50 text-rose-700"
                    : metrics.unresolvedLectures > 0
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-emerald-200 bg-emerald-50 text-emerald-700"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    metrics.detectedConflicts > 0
                      ? "bg-rose-500"
                      : metrics.unresolvedLectures > 0
                      ? "bg-amber-500"
                      : "bg-emerald-500"
                  }`}
                  aria-hidden="true"
                />
                <span className="tabular-nums">
                  {metrics.detectedConflicts > 0
                    ? `${metrics.detectedConflicts} conflict${metrics.detectedConflicts === 1 ? "" : "s"}`
                    : metrics.unresolvedLectures > 0
                    ? `${metrics.unresolvedLectures} unresolved`
                    : "Timetable valid"}
                </span>
              </div>
            )}

            {auth.isCoordinator ? (
              <button
                type="button"
                onClick={() => setResetOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d4d0c8] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-stone-50 hover:text-slate-900 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Reset Demo</span>
              </button>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d4d0c8] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-stone-50 hover:text-slate-900"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign In</span>
              </Link>
            )}
          </div>
        </header>

        {/* Page Container */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {error && (
            <div
              role="alert"
              className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold">Unable to load live database state</p>
                  <p className="mt-0.5 text-xs text-rose-700">{error}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void refreshState()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-800 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                Retry
              </button>
            </div>
          )}

          {loading && !hydrated ? (
            <div
              role="status"
              className="flex min-h-[40vh] flex-col items-center justify-center gap-3 rounded-xl border border-[#e6e3dd] bg-white p-8 text-center"
            >
              <Loader2
                className="h-6 w-6 animate-spin text-blue-600"
                aria-hidden="true"
              />
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Loading timetable from database…
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Connecting to Neon Postgres (first cold start may take a few seconds).
                </p>
              </div>
            </div>
          ) : (
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: "easeOut" }}
            >
              {children}
            </motion.div>
          )}
        </main>
      </div>

      <ConfirmDialog
        open={resetOpen}
        title="Reset demo data?"
        description={`This will restore the original 4-lecture timetable (SY-A & SY-B), clear all active disruptions, deactivate generated student notices, increment schedule version (currently v${configVersion}), and log a reset entry in Activity History.`}
        confirmLabel={resetting ? "Resetting…" : "Reset Demo"}
        destructive
        onConfirm={async () => {
          setResetting(true);
          await resetDemo();
          setResetting(false);
          setResetOpen(false);
        }}
        onCancel={() => {
          if (!resetting) setResetOpen(false);
        }}
      />
    </div>
  );
}
