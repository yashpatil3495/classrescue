"use client";

import React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useAppState } from "@/components/providers/AppStateProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { RescueWorkflow } from "@/components/rescue/RescueWorkflow";
import { TimetableGrid } from "@/components/timetable/TimetableGrid";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatTimeRange } from "@/lib/time";

export default function OverviewPage() {
  const { state, metrics, hydrated } = useAppState();

  const kpis = [
    {
      label: "Scheduled Lectures",
      value: hydrated ? metrics.totalLectures : "—",
      hint: "SY-A & SY-B today",
      icon: CalendarDays,
      tone: "text-slate-900",
      iconTone: "bg-slate-100 text-slate-600",
    },
    {
      label: "Active Disruptions",
      value: hydrated ? metrics.activeDisruptions : "—",
      hint:
        metrics.activeDisruptions === 0
          ? "Operating on baseline"
          : "Applied to current plan",
      icon: AlertTriangle,
      tone:
        hydrated && metrics.activeDisruptions > 0
          ? "text-amber-700"
          : "text-slate-900",
      iconTone:
        hydrated && metrics.activeDisruptions > 0
          ? "bg-amber-50 text-amber-600"
          : "bg-slate-100 text-slate-600",
    },
    {
      label: "Resolved Changes",
      value: hydrated ? metrics.resolvedLectures : "—",
      hint: "Lectures repaired validly",
      icon: CheckCircle2,
      tone:
        hydrated && metrics.resolvedLectures > 0
          ? "text-blue-700"
          : "text-slate-900",
      iconTone:
        hydrated && metrics.resolvedLectures > 0
          ? "bg-blue-50 text-blue-600"
          : "bg-slate-100 text-slate-600",
    },
    {
      label: "Unresolved Lectures",
      value: hydrated ? metrics.unresolvedLectures : "—",
      hint: "Awaiting manual action",
      icon: ShieldAlert,
      tone:
        hydrated && metrics.unresolvedLectures > 0
          ? "text-rose-700"
          : "text-slate-900",
      iconTone:
        hydrated && metrics.unresolvedLectures > 0
          ? "bg-rose-50 text-rose-600"
          : "bg-slate-100 text-slate-600",
    },
    {
      label: "Detected Conflicts",
      value: hydrated ? metrics.detectedConflicts : "—",
      hint:
        hydrated && metrics.detectedConflicts === 0
          ? "Verified conflict-free"
          : "Requires immediate fix",
      icon: ShieldCheck,
      tone:
        hydrated && metrics.detectedConflicts > 0
          ? "text-rose-700"
          : "text-emerald-700",
      iconTone:
        hydrated && metrics.detectedConflicts > 0
          ? "bg-rose-50 text-rose-600"
          : "bg-emerald-50 text-emerald-600",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description="Live disruption status, conflict verification, and rapid timetable recovery for 10:00 AM–1:00 PM."
        action={
          <Link
            href="/rescue"
            className="inline-flex items-center gap-2 rounded-lg bg-[#0b192c] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#13253e]"
          >
            <Sparkles className="h-4 w-4 text-blue-400" aria-hidden="true" />
            Open AI Rescue
          </Link>
        }
      />

      {/* Dynamic KPI Strip */}
      <section
        aria-label="Live timetable metrics"
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
      >
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-xl border border-[#e6e3dd] bg-white p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">
                  {kpi.label}
                </span>
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${kpi.iconTone}`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </div>
              <div
                className={`mt-2 text-2xl font-semibold tracking-tight tabular-nums ${kpi.tone}`}
              >
                {kpi.value}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">{kpi.hint}</div>
            </div>
          );
        })}
      </section>

      {/* Prominent AI Rescue Panel */}
      <RescueWorkflow compact />

      {/* Current Timetable Section */}
      <section aria-label="Today's timetable" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Today&apos;s Timetable
            </h2>
            <p className="text-xs text-slate-500">
              Reflects all currently applied disruptions and repairs.
            </p>
          </div>
          <Link
            href="/timetable"
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 hover:underline"
          >
            Full schedule view
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
        <TimetableGrid lectures={state.lectures} showChangeReason />
      </section>

      {/* Active Disruptions Summary */}
      {hydrated && state.activeDisruptions.length > 0 && (
        <section
          aria-label="Active disruptions"
          className="rounded-xl border border-[#e6e3dd] bg-white p-4 sm:p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Active Disruptions ({state.activeDisruptions.length})
            </h2>
            <Link
              href="/history"
              className="text-xs font-medium text-blue-600 hover:underline"
            >
              View activity history
            </Link>
          </div>
          <ul className="mt-3 divide-y divide-[#e6e3dd]">
            {state.activeDisruptions.map((d) => (
              <li
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
              >
                <div className="min-w-0">
                  <span className="font-medium text-slate-900">
                    {d.resourceName}
                  </span>{" "}
                  <span className="text-slate-500">
                    ({d.resourceType}) ·{" "}
                    <span className="tabular-nums">
                      {formatTimeRange(d.startTime, d.endTime)}
                    </span>
                  </span>
                  <p className="truncate text-xs text-slate-500">
                    &ldquo;{d.rawMessage}&rdquo;
                  </p>
                </div>
                <StatusBadge
                  variant={d.source === "ai" ? "ai" : "fallback"}
                  label={d.source === "ai" ? "AI parsed" : "Fallback parser"}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
