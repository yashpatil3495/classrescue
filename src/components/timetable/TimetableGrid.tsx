"use client";

import React from "react";
import type { Lecture } from "@/types/domain";
import { useAppState } from "@/components/providers/AppStateProvider";
import { formatCompactRange } from "@/lib/time";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface TimetableGridProps {
  lectures: readonly Lecture[];
  showChangeReason?: boolean;
  compact?: boolean;
}

export function TimetableGrid({
  lectures,
  showChangeReason = true,
  compact = false,
}: TimetableGridProps) {
  const { getFacultyName, getRoomById, getRoomName } = useAppState();
  const sorted = [...lectures].sort((a, b) => {
    if (a.startTime !== b.startTime) return a.startTime - b.startTime;
    return a.className.localeCompare(b.className);
  });

  if (sorted.length === 0) {
    return (
      <div className="rounded-xl border border-[#e6e3dd] bg-white p-8 text-center text-sm text-slate-500">
        No lectures scheduled.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-[#e6e3dd] bg-white">
      {/* Desktop / Tablet Table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[#e6e3dd] bg-[#f4f2ee]/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <th className="px-4 py-3">Time</th>
              <th className="px-4 py-3">Class</th>
              <th className="px-4 py-3">Subject</th>
              <th className="px-4 py-3">Faculty</th>
              <th className="px-4 py-3">Room</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#e6e3dd]">
            {sorted.map((lecture) => {
              const room = getRoomById(lecture.roomId);
              const timeChanged =
                lecture.startTime !== lecture.originalStartTime ||
                lecture.endTime !== lecture.originalEndTime;
              const facultyChanged =
                lecture.facultyId !== lecture.originalFacultyId;
              const roomChanged = lecture.roomId !== lecture.originalRoomId;

              const rowBg =
                lecture.status === "unresolved"
                  ? "bg-rose-50/45"
                  : lecture.status === "changed"
                  ? "bg-blue-50/35"
                  : "bg-white";

              return (
                <tr key={lecture.id} className={`${rowBg} transition-colors`}>
                  <td className="px-4 py-3.5 align-top tabular-nums">
                    <div className="font-semibold text-slate-900">
                      {formatCompactRange(lecture.startTime, lecture.endTime)}
                    </div>
                    {timeChanged && (
                      <div className="mt-0.5 text-xs text-slate-500 line-through">
                        {formatCompactRange(
                          lecture.originalStartTime,
                          lecture.originalEndTime
                        )}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 align-top font-medium text-slate-800">
                    {lecture.className}
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-900">
                        {lecture.subject}
                      </span>
                      {lecture.requiresLab && (
                        <StatusBadge variant="lab" label="Lab" showIcon={false} />
                      )}
                    </div>
                    {showChangeReason && !compact && lecture.lastChangeReason && lecture.status !== "unchanged" && (
                      <p
                        className={`mt-1.5 max-w-md text-xs leading-relaxed ${
                          lecture.status === "unresolved"
                            ? "text-rose-700"
                            : "text-slate-600"
                        }`}
                      >
                        {lecture.lastChangeReason}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <div className="font-medium text-slate-900">
                      {lecture.status === "unresolved"
                        ? "—"
                        : getFacultyName(lecture.facultyId)}
                    </div>
                    {(facultyChanged || lecture.status === "unresolved") && (
                      <div className="mt-0.5 text-xs text-slate-500 line-through">
                        {getFacultyName(lecture.originalFacultyId)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <div className="flex items-center gap-1.5 font-medium text-slate-900">
                      <span>
                        {lecture.status === "unresolved"
                          ? "—"
                          : getRoomName(lecture.roomId)}
                      </span>
                      {lecture.status !== "unresolved" && room?.kind === "lab" && !lecture.requiresLab && (
                        <StatusBadge variant="lab" label="Lab" showIcon={false} />
                      )}
                    </div>
                    {(roomChanged || lecture.status === "unresolved") && (
                      <div className="mt-0.5 text-xs text-slate-500 line-through">
                        {getRoomName(lecture.originalRoomId)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <StatusBadge
                      variant={lecture.status}
                      label={
                        lecture.status === "changed"
                          ? "Changed"
                          : lecture.status === "unresolved"
                          ? "Unresolved"
                          : "Unchanged"
                      }
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="divide-y divide-[#e6e3dd] md:hidden">
        {sorted.map((lecture) => {
          const timeChanged =
            lecture.startTime !== lecture.originalStartTime ||
            lecture.endTime !== lecture.originalEndTime;
          const facultyChanged =
            lecture.facultyId !== lecture.originalFacultyId;
          const roomChanged = lecture.roomId !== lecture.originalRoomId;

          const cardBg =
            lecture.status === "unresolved"
              ? "bg-rose-50/45"
              : lecture.status === "changed"
              ? "bg-blue-50/35"
              : "bg-white";

          return (
            <div key={lecture.id} className={`p-4 ${cardBg}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      {lecture.className} · {lecture.subject}
                    </span>
                    {lecture.requiresLab && (
                      <StatusBadge variant="lab" label="Lab" showIcon={false} />
                    )}
                  </div>
                  <div className="mt-0.5 text-xs font-medium text-slate-600 tabular-nums">
                    {formatCompactRange(lecture.startTime, lecture.endTime)}
                    {timeChanged && (
                      <span className="ml-2 text-slate-400 line-through">
                        {formatCompactRange(
                          lecture.originalStartTime,
                          lecture.originalEndTime
                        )}
                      </span>
                    )}
                  </div>
                </div>
                <StatusBadge
                  variant={lecture.status}
                  label={
                    lecture.status === "changed"
                      ? "Changed"
                      : lecture.status === "unresolved"
                      ? "Unresolved"
                      : "Unchanged"
                  }
                />
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-500">Faculty</span>
                  <div className="mt-0.5 font-medium text-slate-900">
                    {lecture.status === "unresolved"
                      ? "Unassigned"
                      : getFacultyName(lecture.facultyId)}
                    {facultyChanged && lecture.status !== "unresolved" && (
                      <span className="ml-1.5 font-normal text-slate-400 line-through">
                        {getFacultyName(lecture.originalFacultyId)}
                      </span>
                    )}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Room</span>
                  <div className="mt-0.5 font-medium text-slate-900">
                    {lecture.status === "unresolved"
                      ? "Unassigned"
                      : getRoomName(lecture.roomId)}
                    {roomChanged && lecture.status !== "unresolved" && (
                      <span className="ml-1.5 font-normal text-slate-400 line-through">
                        {getRoomName(lecture.originalRoomId)}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {showChangeReason &&
                lecture.lastChangeReason &&
                lecture.status !== "unchanged" && (
                  <p
                    className={`mt-2.5 text-xs leading-relaxed ${
                      lecture.status === "unresolved"
                        ? "text-rose-700"
                        : "text-slate-600"
                    }`}
                  >
                    {lecture.lastChangeReason}
                  </p>
                )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
