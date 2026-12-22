"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  Loader2,
  Megaphone,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import type { PublicTimetablePayload } from "@/lib/public-view";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { CopyButton } from "@/components/ui/CopyButton";

export default function PublicStudentPage() {
  const [selectedClass, setSelectedClass] = useState<string>("all");
  const [data, setData] = useState<PublicTimetablePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadTimetable = useCallback(async (cls: string) => {
    setLoading(true);
    setError(null);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const query =
        cls && cls !== "all" ? `?className=${encodeURIComponent(cls)}` : "";
      const res = await fetch(`/api/public/timetable${query}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const json = (await res.json()) as PublicTimetablePayload & {
        error?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? `Unable to load schedule (HTTP ${res.status}).`);
      }
      setData(json);
    } catch (err) {
      setError(
        err instanceof DOMException && err.name === "AbortError"
          ? "Request timed out. Please tap retry."
          : err instanceof Error
          ? err.message
          : "Unable to load today's timetable."
      );
    } finally {
      clearTimeout(timeout);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTimetable(selectedClass);
  }, [selectedClass, loadTimetable]);

  const changedLectures =
    data?.lectures.filter((l) => l.status !== "unchanged") ?? [];

  return (
    <div className="min-h-screen bg-[#faf9f6] text-[#0f172a]">
      {/* Compact Mobile-First Header */}
      <header className="sticky top-0 z-20 border-b border-[#e6e3dd] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0b192c] text-white">
              <ShieldCheck className="h-4.5 w-4.5 text-blue-400" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold text-slate-900">
                ClassRescue Updates
              </h1>
              <p className="truncate text-[11px] text-slate-500">
                Live student timetable{data ? ` · ${data.windowLabel}` : ""}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void loadTimetable(selectedClass)}
              disabled={loading}
              className="inline-flex items-center gap-1 rounded-lg border border-[#d4d0c8] bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-stone-50 disabled:opacity-50 cursor-pointer"
              aria-label="Refresh timetable"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <Link
              href="/login"
              className="rounded-lg bg-[#0b192c] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#13253e]"
            >
              Sign In
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-5 px-4 py-5 pb-12">
        {/* Class Filter Pills */}
        {data && data.classes.length > 0 && (
          <section aria-label="Filter by class" className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSelectedClass("all")}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                selectedClass === "all"
                  ? "border-[#0b192c] bg-[#0b192c] text-white"
                  : "border-[#d4d0c8] bg-white text-slate-700 hover:bg-stone-50"
              }`}
            >
              All classes
            </button>
            {data.classes.map((cls) => (
              <button
                key={cls}
                type="button"
                onClick={() => setSelectedClass(cls)}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  selectedClass === cls
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-[#d4d0c8] bg-white text-slate-700 hover:bg-stone-50"
                }`}
              >
                {cls}
              </button>
            ))}
          </section>
        )}

        {/* Error State */}
        {error && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
                aria-hidden="true"
              />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadTimetable(selectedClass)}
              className="shrink-0 rounded-md border border-rose-300 bg-white px-2.5 py-1 text-xs font-medium text-rose-800 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* Loading State */}
        {loading && !data && (
          <div
            role="status"
            className="flex flex-col items-center justify-center gap-2 rounded-xl border border-[#e6e3dd] bg-white p-10 text-center text-sm text-slate-600"
          >
            <Loader2 className="h-5 w-5 animate-spin text-blue-600" aria-hidden="true" />
            <span>Loading today&apos;s schedule…</span>
          </div>
        )}

        {data && (
          <>
            {/* Status Summary Strip */}
            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="rounded-xl border border-[#e6e3dd] bg-white p-3">
                <div className="text-xl font-semibold text-slate-900 tabular-nums">
                  {data.lectures.length}
                </div>
                <div className="text-[11px] text-slate-500">Lectures</div>
              </div>
              <div className="rounded-xl border border-[#e6e3dd] bg-white p-3">
                <div
                  className={`text-xl font-semibold tabular-nums ${
                    data.changesCount > 0 ? "text-blue-700" : "text-slate-900"
                  }`}
                >
                  {data.changesCount}
                </div>
                <div className="text-[11px] text-slate-500">Updated</div>
              </div>
              <div className="rounded-xl border border-[#e6e3dd] bg-white p-3">
                <div
                  className={`text-xl font-semibold tabular-nums ${
                    data.unresolvedCount > 0 ? "text-rose-700" : "text-slate-900"
                  }`}
                >
                  {data.unresolvedCount}
                </div>
                <div className="text-[11px] text-slate-500">Pending</div>
              </div>
            </div>

            {/* Changes Highlight */}
            {changedLectures.length > 0 && (
              <section aria-label="Today's changes" className="space-y-2.5">
                <h2 className="text-sm font-semibold text-slate-900">
                  Changes Today ({changedLectures.length})
                </h2>
                <div className="space-y-2">
                  {changedLectures.map((l) => (
                    <article
                      key={`chg-${l.id}`}
                      className={`rounded-xl border p-3.5 text-xs ${
                        l.status === "unresolved"
                          ? "border-rose-200 bg-rose-50/50"
                          : "border-blue-200 bg-blue-50/40"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          {l.className} · {l.subject}
                        </span>
                        <StatusBadge
                          variant={l.status}
                          label={
                            l.status === "unresolved"
                              ? "Pending / Unscheduled"
                              : "Updated"
                          }
                        />
                      </div>
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-slate-700">
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <span className="text-slate-500">Time:</span>
                          {l.timeChanged ? (
                            <>
                              <span className="line-through text-slate-400">
                                {l.originalTimeRange}
                              </span>
                              <ArrowRight className="h-3 w-3 text-blue-600" aria-hidden="true" />
                              <strong className="text-blue-800">{l.timeRange}</strong>
                            </>
                          ) : (
                            <span>{l.timeRange}</span>
                          )}
                        </span>
                        {l.status !== "unresolved" && (
                          <>
                            <span className="inline-flex items-center gap-1">
                              <span className="text-slate-500">Faculty:</span>
                              {l.facultyChanged ? (
                                <>
                                  <span className="line-through text-slate-400">
                                    {l.originalFacultyName}
                                  </span>
                                  <ArrowRight className="h-3 w-3 text-blue-600" aria-hidden="true" />
                                  <strong className="text-blue-800">
                                    {l.facultyName}
                                  </strong>
                                </>
                              ) : (
                                <span>{l.facultyName}</span>
                              )}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <span className="text-slate-500">Room:</span>
                              {l.roomChanged ? (
                                <>
                                  <span className="line-through text-slate-400">
                                    {l.originalRoomName}
                                  </span>
                                  <ArrowRight className="h-3 w-3 text-blue-600" aria-hidden="true" />
                                  <strong className="text-blue-800">
                                    {l.roomName}
                                  </strong>
                                </>
                              ) : (
                                <span>{l.roomName}</span>
                              )}
                            </span>
                          </>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {/* Full Timetable Cards */}
            <section aria-label="Timetable" className="space-y-2.5">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-slate-600" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-900">
                  {selectedClass ? `${selectedClass} Timetable` : "Today's Timetable"}
                </h2>
              </div>

              {data.lectures.length === 0 ? (
                <div className="rounded-xl border border-[#e6e3dd] bg-white p-6 text-center text-xs text-slate-500">
                  No lectures scheduled for this selection.
                </div>
              ) : (
                <div className="space-y-2">
                  {data.lectures.map((l) => (
                    <article
                      key={l.id}
                      className={`rounded-xl border p-4 ${
                        l.status === "unresolved"
                          ? "border-rose-200 bg-rose-50/40"
                          : l.status === "changed"
                          ? "border-blue-200 bg-blue-50/30"
                          : "border-[#e6e3dd] bg-white"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900">
                              {l.subject}
                            </span>
                            {l.requiresLab && (
                              <StatusBadge variant="lab" label="Lab" showIcon={false} />
                            )}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-600 tabular-nums">
                            {l.className} · {l.timeRange}
                            {l.timeChanged && (
                              <span className="ml-1.5 text-slate-400 line-through">
                                {l.originalTimeRange}
                              </span>
                            )}
                          </div>
                        </div>
                        <StatusBadge
                          variant={l.status}
                          label={
                            l.status === "changed"
                              ? "Updated"
                              : l.status === "unresolved"
                              ? "Pending"
                              : "On time"
                          }
                        />
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-3 border-t border-black/5 pt-2.5 text-xs">
                        <div>
                          <span className="text-slate-500">Faculty</span>
                          <div className="mt-0.5 font-medium text-slate-900">
                            {l.status === "unresolved" ? "TBD" : l.facultyName}
                          </div>
                        </div>
                        <div>
                          <span className="text-slate-500">Room</span>
                          <div className="mt-0.5 font-medium text-slate-900">
                            {l.status === "unresolved" ? "TBD" : l.roomName}
                          </div>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            {/* Student Notices */}
            <section aria-label="Student notices" className="space-y-2.5">
              <div className="flex items-center gap-2">
                <Megaphone className="h-4 w-4 text-slate-600" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Notices ({data.notices.length})
                </h2>
              </div>

              {data.notices.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#d4d0c8] bg-white p-6 text-center text-xs text-slate-500">
                  No changes or announcements right now.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {data.notices.map((n) => (
                    <article
                      key={n.id}
                      className={`rounded-xl border p-4 ${
                        n.status === "unresolved"
                          ? "border-rose-200 bg-rose-50/40"
                          : "border-[#e6e3dd] bg-white"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900">
                              {n.className} · {n.subject}
                            </span>
                            <StatusBadge
                              variant={
                                n.status === "unresolved" ? "unresolved" : "changed"
                              }
                              label={
                                n.status === "unresolved"
                                  ? "Pending"
                                  : n.status === "rescheduled"
                                  ? "Rescheduled"
                                  : n.status === "substitute"
                                  ? "Substitute"
                                  : n.status === "room_changed"
                                  ? "Room Changed"
                                  : "Updated"
                              }
                            />
                          </div>
                          <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                            {n.summaryText}
                          </p>
                        </div>
                        <CopyButton text={n.copyText} label="Copy" />
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
