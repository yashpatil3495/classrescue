"use client";

import React from "react";
import Link from "next/link";
import {
  CheckCircle2,
  History,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { useAppState } from "@/components/providers/AppStateProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatTimeRange } from "@/lib/time";

export default function HistoryPage() {
  const { state, hydrated } = useAppState();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Activity History"
        description="Chronological audit log of applied disruptions, validation outcomes, and timetable updates."
      />

      {/* Active Disruptions Registry */}
      <section className="rounded-xl border border-[#e6e3dd] bg-white p-4 sm:p-5">
        <h2 className="text-sm font-semibold text-slate-900">
          Active Disruptions ({hydrated ? state.activeDisruptions.length : 0})
        </h2>
        {hydrated && state.activeDisruptions.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">
            No active disruptions are currently registered.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-[#e6e3dd]">
            {state.activeDisruptions.map((d) => (
              <li
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-slate-900">
                    {d.resourceName}
                  </span>{" "}
                  <span className="text-xs text-slate-500 tabular-nums">
                    ({d.resourceType}) ·{" "}
                    {formatTimeRange(d.startTime, d.endTime)}
                  </span>
                  <p className="mt-0.5 text-xs text-slate-600">
                    &ldquo;{d.rawMessage}&rdquo;
                  </p>
                </div>
                <StatusBadge
                  variant={d.source === "ai" ? "ai" : "fallback"}
                  label={d.source === "ai" ? d.providerLabel : "Fallback parser"}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Chronological Timeline */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">
          Change Timeline ({hydrated ? state.history.length : 0})
        </h2>

        {hydrated && state.history.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#d4d0c8] bg-white px-6 py-12 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-stone-100 text-slate-500">
              <History className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-4 text-sm font-semibold text-slate-900">
              No activity recorded yet
            </h3>
            <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
              Applied disruptions and demo resets will appear here in
              chronological order and persist across page refreshes.
            </p>
            <Link
              href="/rescue"
              className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Run AI Rescue
            </Link>
          </div>
        ) : (
          <ol className="space-y-3">
            {state.history.map((entry) => (
              <li
                key={entry.id}
                className="rounded-xl border border-[#e6e3dd] bg-white p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <div
                      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${
                        entry.type === "demo_reset"
                          ? "border-slate-200 bg-slate-100 text-slate-600"
                          : entry.unresolvedCount > 0
                          ? "border-amber-200 bg-amber-50 text-amber-700"
                          : "border-emerald-200 bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      {entry.type === "demo_reset" ? (
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <CheckCircle2
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        {entry.type === "demo_reset"
                          ? "Demo reset to initial timetable"
                          : entry.rawMessage ?? "Disruption applied"}
                      </h3>
                      {entry.type === "disruption_applied" && (
                        <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                          {entry.resourceSummary} · {entry.timeRange} ·{" "}
                          {entry.affectedCount} affected, {entry.resolvedCount}{" "}
                          updated, {entry.unresolvedCount} unresolved
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {entry.parseSource && (
                      <StatusBadge
                        variant={entry.parseSource === "ai" ? "ai" : "fallback"}
                        label={
                          entry.parseSource === "ai" ? "AI" : "Fallback parser"
                        }
                        showIcon={false}
                      />
                    )}
                    <time
                      dateTime={entry.timestamp}
                      className="text-xs text-slate-500 tabular-nums"
                    >
                      {new Date(entry.timestamp).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </time>
                  </div>
                </div>

                {entry.changesSummary.length > 0 && (
                  <ul className="mt-3 space-y-1 border-t border-[#e6e3dd] pt-3 text-xs text-slate-600">
                    {entry.changesSummary.map((line, idx) => (
                      <li key={idx} className="leading-relaxed">
                        • {line}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
