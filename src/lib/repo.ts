import type {
  ActivityHistory as PrismaHistory,
  AvailabilityWindow as PrismaWindow,
  Disruption as PrismaDisruption,
  Faculty as PrismaFaculty,
  Lecture as PrismaLecture,
  Room as PrismaRoom,
  StudentClass as PrismaClass,
  StudentNotice as PrismaNotice,
  TimetableConfig as PrismaConfig,
} from "@prisma/client";
import type {
  ActivityHistoryEntry,
  Disruption,
  Faculty,
  Lecture,
  Room,
  StudentNotice,
  TimeWindow,
  TimetableConfig,
} from "@/types/domain";
import { prisma } from "@/lib/db";
import { TIMETABLE_CONFIG } from "@/data/seed";

export function mapFaculty(
  row: PrismaFaculty & { availabilityWindows: PrismaWindow[] }
): Faculty {
  return {
    id: row.id,
    name: row.name,
    aliases: row.aliases,
    availabilityWindows: row.availabilityWindows.map((w) => ({
      startTime: w.startTime,
      endTime: w.endTime,
    })),
    qualifiedSubjects:
      row.qualifiedSubjects.length > 0 ? row.qualifiedSubjects : undefined,
    isOriginallyScheduled: row.isOriginallyScheduled,
  };
}

export function mapRoom(
  row: PrismaRoom & { availabilityWindows: PrismaWindow[] }
): Room {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind === "LAB" ? "lab" : "classroom",
    aliases: row.aliases,
    availabilityWindows: row.availabilityWindows.map((w) => ({
      startTime: w.startTime,
      endTime: w.endTime,
    })),
    isOriginallyScheduled: row.isOriginallyScheduled,
  };
}

export function mapLecture(
  row: PrismaLecture & { studentClass: PrismaClass }
): Lecture {
  return {
    id: row.id,
    className: row.studentClass.name,
    subject: row.subject,
    requiresLab: row.requiresLab,
    startTime: row.startTime,
    endTime: row.endTime,
    facultyId: row.facultyId,
    roomId: row.roomId,
    originalStartTime: row.originalStartTime,
    originalEndTime: row.originalEndTime,
    originalFacultyId: row.originalFacultyId,
    originalRoomId: row.originalRoomId,
    status:
      row.status === "CHANGED"
        ? "changed"
        : row.status === "UNRESOLVED"
        ? "unresolved"
        : "unchanged",
    lastModifiedByDisruptionId: row.lastModifiedByDisruptionId ?? undefined,
    lastChangeReason: row.lastChangeReason ?? undefined,
    wasPreviouslyRepaired: row.wasPreviouslyRepaired,
  };
}

export function mapDisruption(row: PrismaDisruption): Disruption {
  return {
    id: row.id,
    rawMessage: row.rawMessage,
    resourceType: row.resourceType === "FACULTY" ? "faculty" : "room",
    resourceId: row.resourceId,
    resourceName: row.resourceName,
    startTime: row.startTime,
    endTime: row.endTime,
    reason: row.reason ?? undefined,
    source: row.source === "AI" ? "ai" : "fallback",
    providerLabel: row.providerLabel,
    createdAt: row.createdAt.toISOString(),
  };
}

export function mapNotice(row: PrismaNotice): StudentNotice {
  const statusMap: Record<PrismaNotice["status"], StudentNotice["status"]> = {
    RESCHEDULED: "rescheduled",
    SUBSTITUTE: "substitute",
    ROOM_CHANGED: "room_changed",
    UPDATED: "updated",
    UNRESOLVED: "unresolved",
  };
  return {
    id: row.id,
    disruptionId: row.disruptionId,
    lectureId: row.lectureId,
    className: row.className,
    subject: row.subject,
    status: statusMap[row.status],
    originalTimeRange: row.originalTimeRange,
    updatedTimeRange: row.updatedTimeRange,
    originalFaculty: row.originalFaculty,
    updatedFaculty: row.updatedFaculty,
    originalRoom: row.originalRoom,
    updatedRoom: row.updatedRoom,
    summaryText: row.summaryText,
    copyText: row.copyText,
    createdAt: row.createdAt.toISOString(),
  };
}

export function mapHistory(row: PrismaHistory): ActivityHistoryEntry {
  return {
    id: row.id,
    timestamp: row.createdAt.toISOString(),
    type:
      row.type === "DEMO_RESET"
        ? "demo_reset"
        : "disruption_applied",
    disruptionId: row.disruptionId ?? undefined,
    rawMessage: row.rawMessage ?? undefined,
    resourceSummary: row.resourceSummary ?? undefined,
    timeRange: row.timeRange ?? undefined,
    parseSource:
      row.parseSource === "AI"
        ? "ai"
        : row.parseSource === "FALLBACK"
        ? "fallback"
        : undefined,
    providerLabel: row.providerLabel ?? undefined,
    affectedCount: row.affectedCount,
    resolvedCount: row.resolvedCount,
    unresolvedCount: row.unresolvedCount,
    changesSummary: row.changesSummary,
    validationPassed: row.validationPassed,
  };
}

export function mapConfig(row: PrismaConfig | null): {
  config: TimetableConfig;
  version: number;
} {
  if (!row) {
    return { config: TIMETABLE_CONFIG, version: 1 };
  }
  const slots = Array.isArray(row.slotsJson)
    ? (row.slotsJson as unknown as TimeWindow[]).filter(
        (s) =>
          typeof s?.startTime === "number" &&
          typeof s?.endTime === "number" &&
          s.endTime > s.startTime
      )
    : TIMETABLE_CONFIG.slots;

  return {
    config: {
      dayStart: row.dayStart,
      dayEnd: row.dayEnd,
      slotDurationMinutes: row.slotDurationMinutes,
      slots,
    },
    version: row.version,
  };
}

export interface DbCatalogSnapshot {
  config: TimetableConfig;
  configVersion: number;
  faculty: Faculty[];
  rooms: Room[];
  classes: Array<{ id: string; name: string }>;
  lectures: Lecture[];
  activeDisruptions: Disruption[];
  notices: StudentNotice[];
  history: ActivityHistoryEntry[];
}

export function sanitizeFaculty(faculty: Faculty, isCoordinator: boolean): Faculty {
  if (isCoordinator) return faculty;
  return {
    id: faculty.id,
    name: faculty.name,
    aliases: [],
    availabilityWindows: faculty.availabilityWindows,
    isOriginallyScheduled: faculty.isOriginallyScheduled,
  };
}

export function sanitizeRoom(room: Room, isCoordinator: boolean): Room {
  if (isCoordinator) return room;
  return {
    id: room.id,
    name: room.name,
    kind: room.kind,
    aliases: [],
    availabilityWindows: room.availabilityWindows,
    isOriginallyScheduled: room.isOriginallyScheduled,
  };
}

export async function loadCatalogFromDb(): Promise<DbCatalogSnapshot> {
  const [
    configRow,
    facultyRows,
    roomRows,
    classRows,
    lectureRows,
    disruptionRows,
    noticeRows,
    historyRows,
  ] = await Promise.all([
    prisma.timetableConfig.findFirst({ where: { isActive: true } }),
    prisma.faculty.findMany({
      include: { availabilityWindows: { orderBy: { startTime: "asc" } } },
      orderBy: { name: "asc" },
    }),
    prisma.room.findMany({
      include: { availabilityWindows: { orderBy: { startTime: "asc" } } },
      orderBy: { name: "asc" },
    }),
    prisma.studentClass.findMany({ orderBy: { name: "asc" } }),
    prisma.lecture.findMany({
      include: { studentClass: true },
      orderBy: [{ startTime: "asc" }, { id: "asc" }],
    }),
    prisma.disruption.findMany({
      where: { isActive: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.studentNotice.findMany({
      where: { isActive: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.activityHistory.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);

  const { config, version } = mapConfig(configRow);

  return {
    config,
    configVersion: version,
    faculty: facultyRows.map(mapFaculty),
    rooms: roomRows.map(mapRoom),
    classes: classRows.map((c) => ({ id: c.id, name: c.name })),
    lectures: lectureRows.map(mapLecture),
    activeDisruptions: disruptionRows.map(mapDisruption),
    notices: noticeRows.map(mapNotice),
    history: historyRows.map(mapHistory),
  };
}
