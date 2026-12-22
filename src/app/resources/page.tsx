"use client";

import React from "react";
import { Info } from "lucide-react";
import {
  anyWindowContains,
  formatCompactRange,
  formatTimeRange,
  intervalsOverlap,
} from "@/lib/time";
import { useAppState } from "@/components/providers/AppStateProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";

type SlotStatus =
  | { kind: "disrupted"; label: string }
  | { kind: "assigned"; label: string; sub: string }
  | { kind: "available"; label: string }
  | { kind: "not_listed"; label: string };

export default function ResourcesPage() {
  const { state, faculty: facultyRoster, rooms: roomInventory, config } =
    useAppState();

  const getFacultySlotStatus = (
    facultyId: string,
    slotStart: number,
    slotEnd: number
  ): SlotStatus => {
    const faculty = facultyRoster.find((f) => f.id === facultyId);
    if (!faculty) {
      return { kind: "not_listed", label: "Not listed" };
    }
    const disrupted = state.activeDisruptions.find(
      (d) =>
        d.resourceType === "faculty" &&
        d.resourceId === facultyId &&
        intervalsOverlap(slotStart, slotEnd, d.startTime, d.endTime)
    );
    if (disrupted) {
      return { kind: "disrupted", label: "Disrupted" };
    }

    const assigned = state.lectures.find(
      (l) =>
        l.status !== "unresolved" &&
        l.facultyId === facultyId &&
        intervalsOverlap(slotStart, slotEnd, l.startTime, l.endTime)
    );
    if (assigned) {
      return {
        kind: "assigned",
        label: `${assigned.className} ${assigned.subject}`,
        sub: assigned.status === "changed" ? "Reassigned" : "Scheduled",
      };
    }

    if (anyWindowContains(faculty.availabilityWindows, slotStart, slotEnd)) {
      return { kind: "available", label: "Available" };
    }

    return { kind: "not_listed", label: "Not listed" };
  };

  const getRoomSlotStatus = (
    roomId: string,
    slotStart: number,
    slotEnd: number
  ): SlotStatus => {
    const room = roomInventory.find((r) => r.id === roomId);
    if (!room) {
      return { kind: "not_listed", label: "Not listed" };
    }
    const disrupted = state.activeDisruptions.find(
      (d) =>
        d.resourceType === "room" &&
        d.resourceId === roomId &&
        intervalsOverlap(slotStart, slotEnd, d.startTime, d.endTime)
    );
    if (disrupted) {
      return { kind: "disrupted", label: "Unavailable" };
    }

    const assigned = state.lectures.find(
      (l) =>
        l.status !== "unresolved" &&
        l.roomId === roomId &&
        intervalsOverlap(slotStart, slotEnd, l.startTime, l.endTime)
    );
    if (assigned) {
      return {
        kind: "assigned",
        label: `${assigned.className} ${assigned.subject}`,
        sub: assigned.status === "changed" ? "Reassigned" : "Scheduled",
      };
    }

    if (anyWindowContains(room.availabilityWindows, slotStart, slotEnd)) {
      return { kind: "available", label: "Available" };
    }

    return { kind: "not_listed", label: "Not listed" };
  };

  const renderCell = (status: SlotStatus) => {
    switch (status.kind) {
      case "disrupted":
        return (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs font-medium text-rose-700">
            {status.label}
          </div>
        );
      case "assigned":
        return (
          <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-2 text-xs">
            <div className="font-semibold text-blue-900">{status.label}</div>
            <div className="text-[11px] text-blue-700">{status.sub}</div>
          </div>
        );
      case "available":
        return (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-medium text-emerald-700">
            {status.label}
          </div>
        );
      case "not_listed":
        return (
          <div className="rounded-lg border border-dashed border-[#e6e3dd] px-2.5 py-2 text-xs text-slate-400">
            {status.label}
          </div>
        );
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Resource Availability"
        description="Explicit availability windows, active bookings, and disrupted slots across all known faculty, classrooms, and labs."
      />

      {/* Documented MVP Assumption */}
      <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50/50 p-4 text-xs leading-relaxed text-slate-700">
        <Info
          className="mt-0.5 h-4 w-4 shrink-0 text-blue-600"
          aria-hidden="true"
        />
        <div>
          <p className="font-semibold text-slate-900">
            Documented MVP Availability &amp; Eligibility Assumption
          </p>
          <p className="mt-1">
            Only the faculty, rooms, labs, and explicit availability windows
            from the problem statement are modeled. No extra resources or free
            periods are invented. Because faculty subject qualifications are not
            specified, any explicitly available faculty member is treated as an
            eligible substitute for the MVP; the{" "}
            <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px]">
              Faculty.qualifiedSubjects
            </code>{" "}
            field keeps the model extensible.
          </p>
        </div>
      </div>

      {/* Faculty Matrix */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">
          Faculty ({facultyRoster.length})
        </h2>
        <div className="overflow-x-auto rounded-xl border border-[#e6e3dd] bg-white">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#e6e3dd] bg-[#f4f2ee]/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3 text-left">Faculty</th>
                <th className="px-4 py-3 text-left">Explicit Extra Window</th>
                {config.slots.map((s) => (
                  <th
                    key={s.startTime}
                    className="px-4 py-3 text-left tabular-nums"
                  >
                    {formatCompactRange(s.startTime, s.endTime)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e6e3dd]">
              {facultyRoster.map((f) => (
                <tr key={f.id}>
                  <td className="px-4 py-3.5 font-semibold text-slate-900">
                    {f.name}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-slate-600 tabular-nums">
                    {f.availabilityWindows.length > 0
                      ? f.availabilityWindows
                          .map((w) => formatTimeRange(w.startTime, w.endTime))
                          .join(", ")
                      : "None listed (original slot only)"}
                  </td>
                  {config.slots.map((s) => (
                    <td key={s.startTime} className="px-4 py-3 align-middle">
                      {renderCell(
                        getFacultySlotStatus(f.id, s.startTime, s.endTime)
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Room & Lab Matrix */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">
          Classrooms &amp; Labs ({roomInventory.length})
        </h2>
        <div className="overflow-x-auto rounded-xl border border-[#e6e3dd] bg-white">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#e6e3dd] bg-[#f4f2ee]/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3 text-left">Room / Lab</th>
                <th className="px-4 py-3 text-left">Explicit Extra Window</th>
                {config.slots.map((s) => (
                  <th
                    key={s.startTime}
                    className="px-4 py-3 text-left tabular-nums"
                  >
                    {formatCompactRange(s.startTime, s.endTime)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e6e3dd]">
              {roomInventory.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">
                        {r.name}
                      </span>
                      <StatusBadge
                        variant={r.kind === "lab" ? "lab" : "classroom"}
                        label={r.kind === "lab" ? "Lab" : "Classroom"}
                        showIcon={false}
                      />
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-xs text-slate-600 tabular-nums">
                    {r.availabilityWindows.length > 0
                      ? r.availabilityWindows
                          .map((w) => formatTimeRange(w.startTime, w.endTime))
                          .join(", ")
                      : "None listed (original slot only)"}
                  </td>
                  {config.slots.map((s) => (
                    <td key={s.startTime} className="px-4 py-3 align-middle">
                      {renderCell(
                        getRoomSlotStatus(r.id, s.startTime, s.endTime)
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
