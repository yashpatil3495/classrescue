"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Megaphone, Sparkles } from "lucide-react";
import { useAppState } from "@/components/providers/AppStateProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { NoticeCard } from "@/components/notices/NoticeCard";
import { CopyButton } from "@/components/ui/CopyButton";

export default function NoticesPage() {
  const { state, classNames: classes, hydrated } = useAppState();
  const [classFilter, setClassFilter] = useState("all");

  const filteredNotices = useMemo(() => {
    if (classFilter === "all") return state.notices;
    return state.notices.filter((n) => n.className === classFilter);
  }, [state.notices, classFilter]);

  const allCopyText = useMemo(
    () => filteredNotices.map((n) => n.copyText).join("\n\n---\n\n"),
    [filteredNotices]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Student Notices"
        description="Ready-to-share announcements generated whenever a validated disruption plan is applied."
        action={
          filteredNotices.length > 0 ? (
            <CopyButton
              text={allCopyText}
              label={`Copy All (${filteredNotices.length})`}
              copiedLabel="Copied All"
              variant="primary"
            />
          ) : undefined
        }
      />

      {hydrated && state.notices.length > 0 && (
        <div className="flex items-center gap-2">
          <label
            htmlFor="notice-class-filter"
            className="text-xs font-medium text-slate-600"
          >
            Filter by class
          </label>
          <select
            id="notice-class-filter"
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="rounded-lg border border-[#d4d0c8] bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none"
          >
            <option value="all">All classes ({state.notices.length})</option>
            {classes.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      )}

      {hydrated && filteredNotices.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#d4d0c8] bg-white px-6 py-12 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-stone-100 text-slate-500">
            <Megaphone className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-sm font-semibold text-slate-900">
            No student notices yet
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
            Apply a rescue plan in AI Rescue to automatically generate concise,
            copy-ready announcements for affected classes.
          </p>
          <Link
            href="/rescue"
            className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Go to AI Rescue
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredNotices.map((notice) => (
            <NoticeCard key={notice.id} notice={notice} />
          ))}
        </div>
      )}
    </div>
  );
}
