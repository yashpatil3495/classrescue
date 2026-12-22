"use client";

import React from "react";
import { useAppState } from "@/components/providers/AppStateProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { RescueWorkflow } from "@/components/rescue/RescueWorkflow";
import { TimetableGrid } from "@/components/timetable/TimetableGrid";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatTimeRange } from "@/lib/time";

export default function RescuePage() {
  const { state, hydrated } = useAppState();

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Rescue"
        description="Report disruptions in plain language, inspect deterministic repair proposals, verify constraints, and apply updates."
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2 space-y-6">
          <RescueWorkflow />

          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Current Applied Timetable
            </h2>
            <TimetableGrid lectures={state.lectures} showChangeReason={false} compact />
          </section>
        </div>

        {/* Active Disruptions Sidebar */}
        <aside className="space-y-4">
          <section className="rounded-xl border border-[#e6e3dd] bg-white p-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Active Disruption Registry ({hydrated ? state.activeDisruptions.length : 0})
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Every new disruption runs against the latest applied timetable and
              respects every entry below.
            </p>

            {hydrated && state.activeDisruptions.length === 0 ? (
              <div className="mt-4 rounded-lg border border-dashed border-[#e6e3dd] bg-[#faf9f6] p-4 text-center text-xs text-slate-500">
                No active disruptions. Running on the original timetable.
              </div>
            ) : (
              <ul className="mt-4 space-y-2.5">
                {state.activeDisruptions.map((d, idx) => (
                  <li
                    key={d.id}
                    className="rounded-lg border border-[#e6e3dd] bg-[#faf9f6] p-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        #{idx + 1} · {d.resourceName}
                      </span>
                      <StatusBadge
                        variant={d.source === "ai" ? "ai" : "fallback"}
                        label={d.source === "ai" ? "AI" : "Fallback"}
                        showIcon={false}
                      />
                    </div>
                    <div className="mt-1 text-slate-600 tabular-nums">
                      {d.resourceType === "faculty" ? "Faculty" : "Room"} unavailable{" "}
                      {formatTimeRange(d.startTime, d.endTime)}
                    </div>
                    <div className="mt-1 text-slate-500 italic">
                      &ldquo;{d.rawMessage}&rdquo;
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-[#e6e3dd] bg-white p-4 text-xs leading-relaxed text-slate-600">
            <h3 className="font-semibold text-slate-900">
              How AI Rescue Works
            </h3>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4">
              <li>Server parses your message into structured resource + time JSON.</li>
              <li>Output is validated against known faculty, rooms, and 10 AM–1 PM bounds.</li>
              <li>Deterministic backtracking engine finds minimal-change conflict-free repairs.</li>
              <li>Independent validator checks faculty, room, class, and lab constraints.</li>
              <li>Apply revalidates live state, saves to LocalStorage, and generates student notices.</li>
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}
