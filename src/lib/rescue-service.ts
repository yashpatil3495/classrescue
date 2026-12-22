import type {
  ActivityHistoryEntry,
  AppState,
  Faculty,
  RescueProposal,
  Room,
  TimetableConfig,
} from "@/types/domain";
import { generateStudentNotices } from "@/lib/notices";
import { formatTimeRange } from "@/lib/time";
import { validateTimetable } from "@/lib/validator";

export interface ApplyProposalOptions {
  faculty?: readonly Faculty[];
  rooms?: readonly Room[];
  config?: TimetableConfig;
}

export interface ApplyProposalResult {
  ok: boolean;
  error?: string;
  nextState?: AppState;
}

/**
 * Revalidates a proposed rescue plan against the CURRENT state immediately before applying.
 * Rejects any proposal that contains hard scheduling conflicts.
 * Allows proposals with explicitly marked unresolved lectures (0 hard conflicts) so
 * coordinators can record cancellations and issue notices truthfully.
 */
export function applyRescueProposal(
  currentState: AppState,
  proposal: RescueProposal,
  options: ApplyProposalOptions = {}
): ApplyProposalResult {
  const nextDisruptions = [
    ...currentState.activeDisruptions,
    proposal.disruption,
  ];

  // Independent apply-time revalidation against current state + all active disruptions
  // using the supplied faculty, rooms, and config context (never hardcoded seed arrays when provided).
  const revalidation = validateTimetable(
    proposal.proposedLectures,
    nextDisruptions,
    {
      faculty: options.faculty,
      rooms: options.rooms,
      config: options.config,
    }
  );

  if (revalidation.hasHardConflicts) {
    return {
      ok: false,
      error: `Cannot apply proposal: ${revalidation.hardConflicts.length} hard conflict(s) detected during revalidation (${revalidation.hardConflicts[0]?.message ?? "unknown conflict"}).`,
    };
  }

  // Ensure proposal matches current lecture IDs so stale state cannot silently overwrite
  const currentIds = new Set(currentState.lectures.map((l) => l.id));
  const proposedIds = new Set(proposal.proposedLectures.map((l) => l.id));
  if (
    currentIds.size !== proposedIds.size ||
    Array.from(currentIds).some((id) => !proposedIds.has(id))
  ) {
    return {
      ok: false,
      error: "Proposal lecture set no longer matches the current timetable. Please re-run AI Rescue.",
    };
  }

  const newNotices = generateStudentNotices(proposal, {
    faculty: options.faculty,
    rooms: options.rooms,
  });
  const changedCount = proposal.changes.filter(
    (c) => c.outcome === "changed"
  ).length;
  const unresolvedCount = proposal.changes.filter(
    (c) => c.outcome === "unresolved"
  ).length;

  const historyEntry: ActivityHistoryEntry = {
    id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    type: "disruption_applied",
    disruptionId: proposal.disruption.id,
    rawMessage: proposal.disruption.rawMessage,
    resourceSummary: `${proposal.disruption.resourceType === "faculty" ? "Faculty" : "Room"}: ${proposal.disruption.resourceName}`,
    timeRange: formatTimeRange(
      proposal.disruption.startTime,
      proposal.disruption.endTime
    ),
    parseSource: proposal.disruption.source,
    providerLabel: proposal.disruption.providerLabel,
    affectedCount: proposal.impact.directlyAffectedLectureIds.length,
    resolvedCount: changedCount,
    unresolvedCount,
    changesSummary: proposal.changes
      .filter((c) => c.outcome !== "unchanged")
      .map((c) => `${c.className} ${c.subject}: ${c.explanation}`),
    validationPassed: !revalidation.hasHardConflicts,
  };

  return {
    ok: true,
    nextState: {
      ...currentState,
      lectures: proposal.proposedLectures.map((l) => ({ ...l })),
      activeDisruptions: nextDisruptions,
      notices: [...newNotices, ...currentState.notices],
      history: [historyEntry, ...currentState.history],
      lastUpdatedAt: new Date().toISOString(),
    },
  };
}
