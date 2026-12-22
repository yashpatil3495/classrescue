import React from "react";
import type { StudentNotice } from "@/types/domain";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { CopyButton } from "@/components/ui/CopyButton";

interface NoticeCardProps {
  notice: StudentNotice;
}

export function NoticeCard({ notice }: NoticeCardProps) {
  const isUnresolved = notice.status === "unresolved";

  return (
    <article
      className={`rounded-xl border p-4 ${
        isUnresolved
          ? "border-rose-200 bg-rose-50/35"
          : "border-[#e6e3dd] bg-white"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              {notice.className} · {notice.subject}
            </h3>
            <StatusBadge
              variant={isUnresolved ? "unresolved" : "changed"}
              label={
                isUnresolved
                  ? "Unresolved / Pending"
                  : notice.status === "rescheduled"
                  ? "Rescheduled"
                  : notice.status === "substitute"
                  ? "Substitute"
                  : notice.status === "room_changed"
                  ? "Room Changed"
                  : "Updated"
              }
            />
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
            {notice.summaryText}
          </p>
        </div>

        <CopyButton text={notice.copyText} label="Copy Notice" />
      </div>

      <pre className="mt-3 overflow-x-auto rounded-lg border border-[#e6e3dd] bg-[#f4f2ee]/60 p-3 font-mono text-xs leading-relaxed text-slate-700">
        {notice.copyText}
      </pre>

      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
        <span>Original slot: {notice.originalTimeRange}</span>
        <span>
          Generated {new Date(notice.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </span>
      </div>
    </article>
  );
}
