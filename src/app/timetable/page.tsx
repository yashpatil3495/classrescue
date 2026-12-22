"use client";

import React, { useMemo, useState } from "react";
import { CheckCircle2, LayoutGrid, List, ShieldAlert } from "lucide-react";
import { formatCompactRange, intervalsOverlap } from "@/lib/time";
import { useAppState } from "@/components/providers/AppStateProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { TimetableGrid } from "@/components/timetable/TimetableGrid";
import { StatusBadge } from "@/components/ui/StatusBadge";

export default function TimetablePage() {
  const {
    state,
    config,
    classNames: classes,
    getFacultyName,
    getRoomName,
    liveValidation,
  } = useAppState();
  const [viewMode, setViewMode] = useState<"table" | "matrix">("table");
  const [classFilter, setClassFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const filteredLectures = useMemo(() => {
    return state.lectures.filter((l) => {
      if (classFilter !== "all" && l.className !== classFilter) return false;
      if (statusFilter !== "all" && l.status !== statusFilter) return false;
      return true;
    });
  }, [state.lectures, classFilter, statusFilter]);

  const visibleClasses = useMemo(
    () => (classFilter === "all" ? classes : classes.filter((c) => c === classFilter)),
    [classes, classFilter]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Timetable"
        description="Current active schedule reflecting all validated disruption repairs."
        action={
          <div className="inline-flex rounded-lg border border-[#d4d0c8] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                viewMode === "table"
                  ? "bg-[#0b192c] text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <List className="h-3.5 w-3.5" aria-hidden="true" />
              Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode("matrix")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                viewMode === "matrix"
                  ? "bg-[#0b192c] text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              Matrix
            </button>
          </div>
        }
      />

      {/* Live Independent Validation Summary */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs ${
          liveValidation.hasHardConflicts
            ? "border-rose-200 bg-rose-50 text-rose-800"
            : liveValidation.unresolvedIssues.length > 0
            ? "border-amber-200 bg-amber-50 text-amber-900"
            : "border-emerald-200 bg-emerald-50 text-emerald-800"
        }`}
      >
        <div className="flex items-center gap-2 font-medium">
          {liveValidation.hasHardConflicts ? (
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>
            Independent validator:{" "}
            {liveValidation.hardConflicts.length} hard conflict(s),{" "}
            {liveValidation.unresolvedIssues.length} unresolved lecture(s)
          </span>
        </div>
        <span className="tabular-nums opacity-80">
          {liveValidation.checkedLectureCount} lecture(s) verified
        </span>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <label
            htmlFor="class-filter"
            className="text-xs font-medium text-slate-600"
          >
            Class
          </label>
          <select
            id="class-filter"
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="rounded-lg border border-[#d4d0c8] bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none"
          >
            <option value="all">All classes</option>
            {classes.map((cls) => (
              <option key={cls} value={cls}>
                {cls}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor="status-filter"
            className="text-xs font-medium text-slate-600"
          >
            Status
          </label>
          <select
            id="status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-[#d4d0c8] bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none"
          >
            <option value="all">All statuses</option>
            <option value="unchanged">Unchanged</option>
            <option value="changed">Changed</option>
            <option value="unresolved">Unresolved</option>
          </select>
        </div>
      </div>

      {viewMode === "table" ? (
        <TimetableGrid lectures={filteredLectures} showChangeReason />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#e6e3dd] bg-white">
          <table className="w-full min-w-[600px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#e6e3dd] bg-[#f4f2ee]/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="w-28 px-4 py-3 text-left">Slot</th>
                {visibleClasses.map((cls) => (
                  <th key={cls} className="px-4 py-3 text-left">
                    {cls}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e6e3dd]">
              {config.slots.map((slot) => (
                <tr key={slot.startTime}>
                  <td className="px-4 py-4 align-top text-xs font-semibold text-slate-700 tabular-nums">
                    {formatCompactRange(slot.startTime, slot.endTime)}
                  </td>
                  {visibleClasses.map((cls) => {
                    const cellLectures = filteredLectures.filter(
                      (l) =>
                        l.className === cls &&
                        intervalsOverlap(
                          l.startTime,
                          l.endTime,
                          slot.startTime,
                          slot.endTime
                        )
                    );
                    return (
                      <td key={cls} className="px-4 py-3 align-top">
                        {cellLectures.length === 0 ? (
                          <div className="rounded-lg border border-dashed border-[#e6e3dd] px-3 py-4 text-center text-xs text-slate-400">
                            Free
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {cellLectures.map((l) => (
                              <div
                                key={l.id}
                                className={`rounded-lg border p-3 ${
                                  l.status === "unresolved"
                                    ? "border-rose-200 bg-rose-50/50"
                                    : l.status === "changed"
                                    ? "border-blue-200 bg-blue-50/40"
                                    : "border-[#e6e3dd] bg-[#faf9f6]"
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <span className="font-semibold text-slate-900">
                                    {l.subject}
                                  </span>
                                  <StatusBadge
                                    variant={l.status}
                                    label={
                                      l.status === "changed"
                                        ? "Changed"
                                        : l.status === "unresolved"
                                        ? "Unresolved"
                                        : "Unchanged"
                                    }
                                    showIcon={false}
                                  />
                                </div>
                                <div className="mt-1.5 text-xs text-slate-600">
                                  {l.status === "unresolved"
                                    ? "No valid assignment"
                                    : `${getFacultyName(l.facultyId)} · ${getRoomName(l.roomId)}`}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
