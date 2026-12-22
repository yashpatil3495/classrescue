import type {
  Faculty,
  Lecture,
  Room,
  StudentNotice,
  TimetableConfig,
} from "@/types/domain";
import { formatCompactRange } from "@/lib/time";

export interface PublicLectureItem {
  id: string;
  className: string;
  subject: string;
  requiresLab: boolean;
  timeRange: string;
  originalTimeRange: string;
  timeChanged: boolean;
  facultyName: string;
  originalFacultyName: string;
  facultyChanged: boolean;
  roomName: string;
  originalRoomName: string;
  roomChanged: boolean;
  status: "unchanged" | "changed" | "unresolved";
}

export interface PublicNoticeItem {
  id: string;
  className: string;
  subject: string;
  status: StudentNotice["status"];
  originalTimeRange: string;
  updatedTimeRange: string | null;
  originalFaculty: string;
  updatedFaculty: string | null;
  originalRoom: string;
  updatedRoom: string | null;
  summaryText: string;
  copyText: string;
  createdAt: string;
}

export interface PublicTimetablePayload {
  ok: true;
  windowLabel: string;
  classes: string[];
  selectedClass: string | null;
  lectures: PublicLectureItem[];
  changesCount: number;
  unresolvedCount: number;
  notices: PublicNoticeItem[];
}

/**
 * Pure projection for the public student page and GET /api/public/timetable.
 * Explicitly allowlists ONLY student-facing display fields so no private data
 * (disruptions, raw messages, history, aliases, qualifications, emails,
 * actorUserId, providerLabel, configVersion, or internal explanations) can leak.
 */
export function buildPublicTimetablePayload(
  input: {
    config: TimetableConfig;
    faculty: readonly Faculty[];
    rooms: readonly Room[];
    lectures: readonly Lecture[];
    notices: readonly StudentNotice[];
  },
  selectedClassRaw?: string | null
): PublicTimetablePayload {
  const facultyNameById = new Map(input.faculty.map((f) => [f.id, f.name]));
  const roomNameById = new Map(input.rooms.map((r) => [r.id, r.name]));

  const classes = Array.from(
    new Set(input.lectures.map((l) => l.className))
  ).sort();

  const selectedClass =
    selectedClassRaw && selectedClassRaw !== "all" && classes.includes(selectedClassRaw)
      ? selectedClassRaw
      : null;

  const visibleLectures = input.lectures
    .filter((l) => (!selectedClass ? true : l.className === selectedClass))
    .sort((a, b) =>
      a.startTime !== b.startTime
        ? a.startTime - b.startTime
        : a.className.localeCompare(b.className)
    )
    .map<PublicLectureItem>((l) => {
      const timeRange = formatCompactRange(l.startTime, l.endTime);
      const originalTimeRange = formatCompactRange(
        l.originalStartTime,
        l.originalEndTime
      );
      const facultyName = facultyNameById.get(l.facultyId) ?? l.facultyId;
      const originalFacultyName =
        facultyNameById.get(l.originalFacultyId) ?? l.originalFacultyId;
      const roomName = roomNameById.get(l.roomId) ?? l.roomId;
      const originalRoomName =
        roomNameById.get(l.originalRoomId) ?? l.originalRoomId;

      return {
        id: l.id,
        className: l.className,
        subject: l.subject,
        requiresLab: l.requiresLab,
        timeRange,
        originalTimeRange,
        timeChanged:
          l.startTime !== l.originalStartTime ||
          l.endTime !== l.originalEndTime,
        facultyName,
        originalFacultyName,
        facultyChanged: l.facultyId !== l.originalFacultyId,
        roomName,
        originalRoomName,
        roomChanged: l.roomId !== l.originalRoomId,
        status: l.status,
      };
    });

  const visibleNotices = input.notices
    .filter((n) => (!selectedClass ? true : n.className === selectedClass))
    .map<PublicNoticeItem>((n) => ({
      id: n.id,
      className: n.className,
      subject: n.subject,
      status: n.status,
      originalTimeRange: n.originalTimeRange,
      updatedTimeRange: n.updatedTimeRange,
      originalFaculty: n.originalFaculty,
      updatedFaculty: n.updatedFaculty,
      originalRoom: n.originalRoom,
      updatedRoom: n.updatedRoom,
      summaryText: n.summaryText,
      copyText: n.copyText,
      createdAt: n.createdAt,
    }));

  return {
    ok: true,
    windowLabel: formatCompactRange(input.config.dayStart, input.config.dayEnd),
    classes,
    selectedClass,
    lectures: visibleLectures,
    changesCount: visibleLectures.filter((l) => l.status === "changed").length,
    unresolvedCount: visibleLectures.filter((l) => l.status === "unresolved")
      .length,
    notices: visibleNotices,
  };
}
