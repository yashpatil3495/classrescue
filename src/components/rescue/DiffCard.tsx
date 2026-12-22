"use client";

import React from "react";
import { ArrowRight, RotateCcw } from "lucide-react";
import type { LectureChangeProposal } from "@/types/domain";
import { useAppState } from "@/components/providers/AppStateProvider";
import { formatCompactRange } from "@/lib/time";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface DiffCardProps {
  change: LectureChangeProposal;
}

export function DiffCard({ change }: DiffCardProps) {
  const { getFacultyName, getRoomName } = useAppState();
  const isUnresolved = change.outcome === "unresolved";
  const isChanged = change.outcome === "changed";

  const borderStyle = isUnresolved
    ? "border-rose-200 bg-rose-50/35"
    : isChanged
    ? "border-blue-200 bg-blue-50/25"
    : "border-[#e6e3dd] bg-white";

  const renderField = (
    label: string,
    beforeVal: string,
    afterVal: string,
    changed: boolean
  ) => (
    <div className="min-w-0">
      <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
        {label}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
        {changed && !isUnresolved ? (
          <>
            <span className="text-slate-400 line-through">{beforeVal}</span>
            <ArrowRight className="h-3 w-3 shrink-0 text-blue-600" aria-hidden="true" />
            <span className="font-semibold text-blue-800">{afterVal}</span>
          </>
        ) : isUnresolved ? (
          <span className="text-rose-700 line-through">{beforeVal}</span>
        ) : (
          <span className="font-medium text-slate-800">{beforeVal}</span>
        )}
      </div>
    </div>
  );

  return (
    <article className={`rounded-xl border p-4 ${borderStyle}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-slate-900">
            {change.className} · {change.subject}
          </h3>
          {change.requiresLab && (
            <StatusBadge variant="lab" label="Lab required" showIcon={false} />
          )}
          {change.invalidatedEarlierFix && (
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Earlier fix invalidated
            </span>
          )}
        </div>
        <StatusBadge
          variant={change.outcome}
          label={
            isUnresolved
              ? "Unresolved"
              : isChanged
              ? `Changed (${change.changedFields.join(", ")})`
              : "Unchanged"
          }
        />
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 border-t border-black/5 pt-3 sm:grid-cols-3">
        {renderField(
          "Time",
          formatCompactRange(change.before.startTime, change.before.endTime),
          formatCompactRange(change.after.startTime, change.after.endTime),
          change.changedFields.includes("time")
        )}
        {renderField(
          "Faculty",
          getFacultyName(change.before.facultyId),
          getFacultyName(change.after.facultyId),
          change.changedFields.includes("faculty")
        )}
        {renderField(
          "Room",
          getRoomName(change.before.roomId),
          getRoomName(change.after.roomId),
          change.changedFields.includes("room")
        )}
      </div>

      <p
        className={`mt-3 text-xs leading-relaxed ${
          isUnresolved ? "text-rose-800" : "text-slate-600"
        }`}
      >
        {change.explanation}
      </p>
    </article>
  );
}
