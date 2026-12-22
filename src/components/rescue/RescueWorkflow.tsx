"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  HelpCircle,
  Loader2,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type {
  Disruption,
  ParseDisruptionResponse,
  RescueProposal,
} from "@/types/domain";
import { EXAMPLE_DISRUPTION_MESSAGES } from "@/data/seed";
import { formatTimeRange } from "@/lib/time";
import { generateRescueProposal } from "@/lib/scheduler";
import { useAppState } from "@/components/providers/AppStateProvider";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DiffCard } from "@/components/rescue/DiffCard";

interface RescueWorkflowProps {
  compact?: boolean;
  onApplied?: () => void;
}

export function RescueWorkflow({
  compact = false,
  onApplied,
}: RescueWorkflowProps) {
  const {
    state,
    faculty,
    rooms,
    config,
    getFacultyName,
    getRoomName,
    applyProposal,
  } = useAppState();
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [parseResult, setParseResult] =
    useState<ParseDisruptionResponse | null>(null);
  const [proposal, setProposal] = useState<RescueProposal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [appliedSuccess, setAppliedSuccess] = useState<string | null>(null);

  const runRescue = async (messageText: string) => {
    const trimmed = messageText.trim();
    if (!trimmed) {
      setError("Enter a disruption message before running AI Rescue.");
      return;
    }

    setLoading(true);
    setError(null);
    setAppliedSuccess(null);
    setParseResult(null);
    setProposal(null);

    try {
      const response = await fetch("/api/parse-disruption", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed }),
      });

      const data = (await response.json()) as ParseDisruptionResponse;
      setParseResult(data);

      if (!data.ok) {
        setError(
          data.error ?? "Unable to understand disruption message. Please revise."
        );
        return;
      }

      if (data.parsed.needsClarification) {
        return;
      }

      if (
        !data.parsed.resourceType ||
        !data.parsed.resourceId ||
        data.parsed.startTime === null ||
        data.parsed.endTime === null
      ) {
        setError("Incomplete disruption data returned. Please clarify.");
        return;
      }

      const resourceName =
        data.parsed.resourceType === "faculty"
          ? getFacultyName(data.parsed.resourceId)
          : getRoomName(data.parsed.resourceId);

      const newDisruption: Disruption = {
        id: `dis-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        rawMessage: trimmed,
        resourceType: data.parsed.resourceType,
        resourceId: data.parsed.resourceId,
        resourceName,
        startTime: data.parsed.startTime,
        endTime: data.parsed.endTime,
        reason: data.parsed.reason ?? trimmed,
        source: data.source,
        providerLabel: data.providerLabel,
        createdAt: new Date().toISOString(),
      };

      const nextProposal = generateRescueProposal(
        state.lectures,
        state.activeDisruptions,
        newDisruption,
        { faculty, rooms, config }
      );
      setProposal(nextProposal);
    } catch {
      setError(
        "Failed to reach the parsing API route. Please check the server and retry."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runRescue(input);
  };

  const handleExampleClick = (example: string) => {
    setInput(example);
    void runRescue(example);
  };

  const handleApply = () => {
    if (!proposal) return;
    setError(null);
    const result = applyProposal(proposal);
    if (!result.ok) {
      setError(result.error ?? "Failed to apply proposal.");
      return;
    }

    const changedCount = proposal.changes.filter(
      (c) => c.outcome === "changed"
    ).length;
    const unresolvedCount = proposal.unresolvedLectureIds.length;
    setAppliedSuccess(
      `Applied disruption "${proposal.disruption.rawMessage}". ${changedCount} lecture(s) updated${
        unresolvedCount > 0 ? `, ${unresolvedCount} marked unresolved` : ""
      }. Student notices generated.`
    );
    setProposal(null);
    setParseResult(null);
    setInput("");
    onApplied?.();
  };

  const handleDiscard = () => {
    setProposal(null);
    setParseResult(null);
    setError(null);
  };

  const changedOrUnresolved = proposal
    ? proposal.changes.filter((c) => c.outcome !== "unchanged")
    : [];
  const unchanged = proposal
    ? proposal.changes.filter((c) => c.outcome === "unchanged")
    : [];

  return (
    <div className="space-y-4">
      {/* Input Card */}
      <section className="rounded-xl border border-[#e6e3dd] bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-blue-50 text-blue-600">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Report a Disruption
              </h2>
              {!compact && (
                <p className="text-xs text-slate-500">
                  Describe faculty absence, room outage, or lab unavailability in plain language.
                </p>
              )}
            </div>
          </div>
          {parseResult && (
            <StatusBadge
              variant={parseResult.source === "ai" ? "ai" : "fallback"}
              label={
                parseResult.source === "ai"
                  ? `AI · ${parseResult.providerLabel}`
                  : "Fallback Parser"
              }
            />
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-4">
          <label htmlFor="disruption-input" className="sr-only">
            Disruption message
          </label>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <input
              id="disruption-input"
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='e.g. "Patil sir is on leave after 11" or "Lab 2 PCs are down today"'
              className="flex-1 rounded-lg border border-[#d4d0c8] bg-[#faf9f6] px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
              disabled={loading}
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Analyzing…</span>
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>Run AI Rescue</span>
                </>
              )}
            </button>
          </div>
        </form>

        {/* Example Prompts */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-slate-500">Try:</span>
          {EXAMPLE_DISRUPTION_MESSAGES.slice(0, compact ? 4 : 5).map(
            (example) => (
              <button
                key={example}
                type="button"
                disabled={loading}
                onClick={() => handleExampleClick(example)}
                className="rounded-md border border-[#e6e3dd] bg-[#f4f2ee]/70 px-2.5 py-1 text-xs text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-50 cursor-pointer"
              >
                {example}
              </button>
            )
          )}
        </div>
      </section>

      {/* Success Toast Banner */}
      {appliedSuccess && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
              aria-hidden="true"
            />
            <span>{appliedSuccess}</span>
          </div>
          <Link
            href="/notices"
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:underline"
          >
            View Student Notices
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
            aria-hidden="true"
          />
          <div>
            <p className="font-medium">Could not process disruption</p>
            <p className="mt-0.5 text-xs text-rose-700">{error}</p>
          </div>
        </div>
      )}

      {/* Clarification Required Card */}
      {parseResult && parseResult.ok && parseResult.parsed.needsClarification && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 p-4"
        >
          <div className="flex items-start gap-2.5">
            <HelpCircle
              className="mt-0.5 h-4.5 w-4.5 shrink-0 text-amber-700"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-amber-950">
                  Clarification needed
                </h3>
                <StatusBadge
                  variant={parseResult.source === "ai" ? "ai" : "fallback"}
                  label={
                    parseResult.source === "ai"
                      ? parseResult.providerLabel
                      : "Rule-based fallback"
                  }
                />
              </div>
              <p className="mt-1 text-sm text-amber-900">
                {parseResult.parsed.clarificationQuestion}
              </p>
              {parseResult.source === "fallback" && parseResult.fallbackReason && (
                <p className="mt-1.5 text-xs text-amber-800/80">
                  {parseResult.fallbackReason}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Proposal Review Panel */}
      {proposal && (
        <section
          className="space-y-4 rounded-xl border border-[#d4d0c8] bg-white p-4 sm:p-5"
          aria-label="Proposed timetable recovery plan"
        >
          {/* Parsed Disruption Summary */}
          <div className="flex flex-col gap-3 border-b border-[#e6e3dd] pb-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold text-slate-900">
                  Proposed Rescue Plan
                </h3>
                <StatusBadge
                  variant={proposal.disruption.source === "ai" ? "ai" : "fallback"}
                  label={
                    proposal.disruption.source === "ai"
                      ? `AI: ${proposal.disruption.providerLabel}`
                      : "Rule-based fallback (not AI API)"
                  }
                />
              </div>
              <p className="text-sm text-slate-700">
                <span className="font-medium">
                  {proposal.disruption.resourceType === "faculty"
                    ? "Faculty"
                    : "Room"}
                  :
                </span>{" "}
                {proposal.disruption.resourceName} unavailable{" "}
                <span className="font-medium tabular-nums">
                  {formatTimeRange(
                    proposal.disruption.startTime,
                    proposal.disruption.endTime
                  )}
                </span>
              </p>
              <p className="text-xs text-slate-500">{proposal.impact.summary}</p>
              {proposal.disruption.source === "fallback" &&
                parseResult?.fallbackReason && (
                  <p className="text-[11px] text-amber-700">
                    {parseResult.fallbackReason}
                  </p>
                )}
              {parseResult?.warnings && parseResult.warnings.length > 0 && (
                <p className="text-[11px] text-amber-700">
                  Note: {parseResult.warnings.join(" ")}
                </p>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={handleDiscard}
                className="rounded-lg border border-[#d4d0c8] bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-stone-50 cursor-pointer"
              >
                Discard
              </button>
              <button
                type="button"
                disabled={proposal.validation.hasHardConflicts}
                onClick={handleApply}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Apply Changes
              </button>
            </div>
          </div>

          {/* Independent Validation Banner */}
          <div
            className={`rounded-lg border p-3.5 text-xs ${
              proposal.validation.hasHardConflicts
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : proposal.unresolvedLectureIds.length > 0
                ? "border-amber-200 bg-amber-50 text-amber-900"
                : "border-emerald-200 bg-emerald-50 text-emerald-800"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                {proposal.validation.hasHardConflicts ? (
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : proposal.unresolvedLectureIds.length > 0 ? (
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  Independent validator:{" "}
                  {proposal.validation.hardConflicts.length} hard conflict(s),{" "}
                  {proposal.unresolvedLectureIds.length} unresolved lecture(s)
                </span>
              </div>
              <span className="tabular-nums opacity-75">
                {proposal.searchNodesExplored} search node(s) explored
              </span>
            </div>
            {proposal.validation.hardConflicts.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {proposal.validation.hardConflicts.map((issue) => (
                  <li key={issue.id}>{issue.message}</li>
                ))}
              </ul>
            )}
            {proposal.unresolvedLectureIds.length > 0 && (
              <p className="mt-1.5">
                Applying this plan records the disruption truthfully, leaves
                unresolved lectures unscheduled without conflicts, and generates
                pending-cancellation student notices.
              </p>
            )}
          </div>

          {/* Changed & Unresolved Lectures */}
          {changedOrUnresolved.length > 0 ? (
            <div className="space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Proposed Changes ({changedOrUnresolved.length})
              </h4>
              <div className="space-y-2.5">
                {changedOrUnresolved.map((c) => (
                  <DiffCard key={c.lectureId} change={c} />
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3.5 text-sm text-emerald-800">
              No scheduled lectures overlap with this disruption. Applying will
              add it to the active disruption registry so future rescues respect
              it.
            </div>
          )}

          {/* Preserved / Unchanged Lectures */}
          {unchanged.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Preserved Unchanged ({unchanged.length})
              </h4>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {unchanged.map((c) => (
                  <div
                    key={c.lectureId}
                    className="flex items-center justify-between rounded-lg border border-[#e6e3dd] bg-[#faf9f6] px-3 py-2 text-xs"
                  >
                    <span className="font-medium text-slate-800">
                      {c.className} · {c.subject}
                    </span>
                    <span className="text-slate-500 tabular-nums">
                      {formatTimeRange(c.after.startTime, c.after.endTime)} ·{" "}
                      {getFacultyName(c.after.facultyId)} ·{" "}
                      {getRoomName(c.after.roomId)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
