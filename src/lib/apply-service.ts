import {
  HistoryEventType,
  LectureStatus,
  NoticeStatus,
  ParseSource,
  Prisma,
  type PrismaClient,
} from "@prisma/client";
import type {
  Lecture,
  LectureChangeProposal,
  RescueProposal,
  ValidationResult,
} from "@/types/domain";
import { generateStudentNotices } from "@/lib/notices";
import {
  mapConfig,
  mapDisruption,
  mapFaculty,
  mapLecture,
  mapRoom,
} from "@/lib/repo";
import { formatTimeRange } from "@/lib/time";
import { validateTimetable } from "@/lib/validator";

export class ApplyHttpError extends Error {
  status: number;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = "ApplyHttpError";
    this.status = status;
    this.details = details;
  }
}

export interface ApplyOptionResult {
  optionId: string;
  disruptionId: string;
  newConfigVersion: number;
  changedCount: number;
  unresolvedCount: number;
  noticeCount: number;
  historyEntryId: string;
  validation: ValidationResult;
}

const NOTICE_STATUS_MAP: Record<string, NoticeStatus> = {
  rescheduled: NoticeStatus.RESCHEDULED,
  substitute: NoticeStatus.SUBSTITUTE,
  room_changed: NoticeStatus.ROOM_CHANGED,
  updated: NoticeStatus.UPDATED,
  unresolved: NoticeStatus.UNRESOLVED,
};

function toLectureStatusEnum(status: Lecture["status"]): LectureStatus {
  if (status === "changed") return LectureStatus.CHANGED;
  if (status === "unresolved") return LectureStatus.UNRESOLVED;
  return LectureStatus.UNCHANGED;
}

/**
 * Applies a persisted ProposalOption inside a SINGLE Postgres transaction:
 *   1. Atomically checks & increments TimetableConfig.version (updateMany with WHERE version = baseConfigVersion)
 *   2. Reloads live catalog/lectures/active disruptions inside the transaction
 *   3. Independently revalidates the proposed timetable (throws & rolls back on any hard conflict)
 *   4. Activates the disruption, updates lectures, creates notices, marks option applied,
 *      and logs ActivityHistory with before/after snapshots for Undo (Step 8).
 */
export async function applyProposalOption(
  db: Pick<PrismaClient, "$transaction">,
  optionId: string,
  options: { actorUserId?: string | null } = {}
): Promise<ApplyOptionResult> {
  return db.$transaction(
    async (tx) => {
      const option = await tx.proposalOption.findUnique({
        where: { id: optionId },
        include: {
          batch: {
            include: { disruption: true },
          },
        },
      });

      if (!option) {
        throw new ApplyHttpError(404, "Proposal option not found.");
      }
      if (option.isApplied) {
        throw new ApplyHttpError(
          409,
          "This proposal option has already been applied."
        );
      }

      const baseVersion = option.batch.baseConfigVersion;

      // Single atomic conditional version increment inside the transaction.
      // Two concurrent apply requests referencing the same baseVersion cannot both match count === 1.
      const versionBump = await tx.timetableConfig.updateMany({
        where: {
          id: "default",
          isActive: true,
          version: baseVersion,
        },
        data: {
          version: { increment: 1 },
        },
      });

      if (versionBump.count !== 1) {
        throw new ApplyHttpError(
          409,
          "The timetable changed since this proposal was generated. Please re-run AI Rescue."
        );
      }

      // Reload live DB state inside the transaction after acquiring the config row lock
      const [
        configRow,
        facultyRows,
        roomRows,
        lectureRows,
        activeDisruptionRows,
      ] = await Promise.all([
        tx.timetableConfig.findUniqueOrThrow({ where: { id: "default" } }),
        tx.faculty.findMany({
          include: { availabilityWindows: { orderBy: { startTime: "asc" } } },
          orderBy: { name: "asc" },
        }),
        tx.room.findMany({
          include: { availabilityWindows: { orderBy: { startTime: "asc" } } },
          orderBy: { name: "asc" },
        }),
        tx.lecture.findMany({
          include: { studentClass: true },
          orderBy: [{ startTime: "asc" }, { id: "asc" }],
        }),
        tx.disruption.findMany({
          where: { isActive: true },
          orderBy: { createdAt: "asc" },
        }),
      ]);

      const { config, version: newConfigVersion } = mapConfig(configRow);
      const faculty = facultyRows.map(mapFaculty);
      const rooms = roomRows.map(mapRoom);
      const currentLectures = lectureRows.map(mapLecture);
      const existingDisruptions = activeDisruptionRows
        .filter((d) => d.id !== option.batch.disruptionId)
        .map(mapDisruption);
      const disruption = mapDisruption(option.batch.disruption);

      const proposedLectures = option.proposedLecturesJson as unknown as Lecture[];
      const changes = option.changesJson as unknown as LectureChangeProposal[];

      if (!Array.isArray(proposedLectures) || !Array.isArray(changes)) {
        throw new ApplyHttpError(422, "Stored proposal data is corrupted.");
      }

      // Ensure proposal matches current DB lecture IDs so stale state cannot overwrite
      const currentIds = new Set(currentLectures.map((l) => l.id));
      const proposedIds = new Set(proposedLectures.map((l) => l.id));
      if (
        currentIds.size !== proposedIds.size ||
        Array.from(currentIds).some((id) => !proposedIds.has(id))
      ) {
        throw new ApplyHttpError(
          409,
          "Proposal lecture set no longer matches the current timetable. Please re-run AI Rescue."
        );
      }

      const allDisruptions = [...existingDisruptions, disruption];

      // Independent apply-time revalidation inside the same transaction
      const revalidation = validateTimetable(proposedLectures, allDisruptions, {
        faculty,
        rooms,
        config,
      });

      if (revalidation.hasHardConflicts) {
        throw new ApplyHttpError(
          409,
          `Cannot apply proposal: ${revalidation.hardConflicts.length} hard conflict(s) detected during revalidation (${revalidation.hardConflicts[0]?.message ?? "unknown conflict"}).`,
          { hardConflicts: revalidation.hardConflicts }
        );
      }

      // 1. Activate the disruption
      await tx.disruption.update({
        where: { id: disruption.id },
        data: {
          isActive: true,
          actorUserId: options.actorUserId ?? option.batch.disruption.actorUserId,
        },
      });

      // 2. Apply updated lecture rows
      for (const nextLec of proposedLectures) {
        await tx.lecture.update({
          where: { id: nextLec.id },
          data: {
            startTime: nextLec.startTime,
            endTime: nextLec.endTime,
            facultyId: nextLec.facultyId,
            roomId: nextLec.roomId,
            status: toLectureStatusEnum(nextLec.status),
            wasPreviouslyRepaired: Boolean(nextLec.wasPreviouslyRepaired),
            lastModifiedByDisruptionId:
              nextLec.lastModifiedByDisruptionId ?? null,
            lastChangeReason: nextLec.lastChangeReason ?? null,
          },
        });
      }

      // 3. Mark option applied
      await tx.proposalOption.update({
        where: { id: option.id },
        data: {
          isApplied: true,
          appliedAt: new Date(),
        },
      });

      // 4. Generate & insert server-side student notices using live DB resource names
      const syntheticProposal: RescueProposal = {
        id: option.id,
        disruption,
        impact: {
          disruption,
          directlyAffectedLectureIds: changes
            .filter((c) => c.outcome !== "unchanged")
            .map((c) => c.lectureId),
          invalidatedPriorFixLectureIds: changes
            .filter((c) => c.invalidatedEarlierFix)
            .map((c) => c.lectureId),
          unaffectedLectureIds: changes
            .filter((c) => c.outcome === "unchanged")
            .map((c) => c.lectureId),
          summary: option.reasonSummary,
        },
        proposedLectures,
        changes,
        unresolvedLectureIds: option.unresolvedLectureIds,
        validation: revalidation,
        createdAt: option.createdAt.toISOString(),
        searchNodesExplored: 0,
        usedSecondaryDisplacement: option.usedSecondaryDisplacement,
        secondaryRelocatedLectureIds: option.secondaryRelocatedLectureIds,
      };

      const notices = generateStudentNotices(syntheticProposal, {
        faculty,
        rooms,
      });

      if (notices.length > 0) {
        await tx.studentNotice.createMany({
          data: notices.map((n) => ({
            disruptionId: disruption.id,
            lectureId: n.lectureId,
            className: n.className,
            subject: n.subject,
            status: NOTICE_STATUS_MAP[n.status] ?? NoticeStatus.UPDATED,
            originalTimeRange: n.originalTimeRange,
            updatedTimeRange: n.updatedTimeRange,
            originalFaculty: n.originalFaculty,
            updatedFaculty: n.updatedFaculty,
            originalRoom: n.originalRoom,
            updatedRoom: n.updatedRoom,
            summaryText: n.summaryText,
            copyText: n.copyText,
            isActive: true,
          })),
        });
      }

      const changedCount = changes.filter((c) => c.outcome === "changed").length;
      const unresolvedCount = changes.filter(
        (c) => c.outcome === "unresolved"
      ).length;

      // 5. Log ActivityHistory with before/after snapshots (for Step 8 Undo)
      const historyRow = await tx.activityHistory.create({
        data: {
          type: HistoryEventType.DISRUPTION_APPLIED,
          disruptionId: disruption.id,
          proposalOptionId: option.id,
          actorUserId: options.actorUserId ?? null,
          rawMessage: disruption.rawMessage,
          resourceSummary: `${disruption.resourceType === "faculty" ? "Faculty" : "Room"}: ${disruption.resourceName}`,
          timeRange: formatTimeRange(disruption.startTime, disruption.endTime),
          parseSource:
            disruption.source === "ai" ? ParseSource.AI : ParseSource.FALLBACK,
          providerLabel: disruption.providerLabel,
          affectedCount: changes.filter((c) => c.outcome !== "unchanged").length,
          resolvedCount: changedCount,
          unresolvedCount,
          changesSummary: changes
            .filter((c) => c.outcome !== "unchanged")
            .map((c) => `${c.className} ${c.subject}: ${c.explanation}`),
          validationPassed: !revalidation.hasHardConflicts,
          snapshotBeforeJson:
            currentLectures as unknown as Prisma.InputJsonValue,
          snapshotAfterJson:
            proposedLectures as unknown as Prisma.InputJsonValue,
        },
      });

      return {
        optionId: option.id,
        disruptionId: disruption.id,
        newConfigVersion,
        changedCount,
        unresolvedCount,
        noticeCount: notices.length,
        historyEntryId: historyRow.id,
        validation: revalidation,
      };
    },
    { maxWait: 10000, timeout: 30000 }
  );
}
