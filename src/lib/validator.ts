import type {
  Disruption,
  Faculty,
  Lecture,
  Room,
  TimetableConfig,
  ValidationIssue,
  ValidationResult,
} from "@/types/domain";
import {
  FACULTY_ROSTER,
  ROOM_INVENTORY,
  TIMETABLE_CONFIG,
} from "@/data/seed";
import {
  anyWindowContains,
  formatTimeRange,
  intervalsOverlap,
} from "@/lib/time";

export interface ValidatorContext {
  faculty?: readonly Faculty[];
  rooms?: readonly Room[];
  config?: TimetableConfig;
}

/**
 * Checks whether a faculty member is eligible to be assigned to a lecture at [startTime, endTime)
 * based on explicit availability windows, original timetable assignment, and active disruptions.
 */
export function isFacultyAvailableForLecture(
  faculty: Faculty,
  lecture: Lecture,
  startTime: number,
  endTime: number,
  activeDisruptions: readonly Disruption[]
): { available: boolean; reason?: string } {
  // Check active disruptions
  for (const d of activeDisruptions) {
    if (
      d.resourceType === "faculty" &&
      d.resourceId === faculty.id &&
      intervalsOverlap(startTime, endTime, d.startTime, d.endTime)
    ) {
      return {
        available: false,
        reason: `${faculty.name} is disrupted (${formatTimeRange(d.startTime, d.endTime)})`,
      };
    }
  }

  // Check subject qualification extensibility hook
  if (
    faculty.qualifiedSubjects &&
    faculty.qualifiedSubjects.length > 0 &&
    !faculty.qualifiedSubjects.includes(lecture.subject)
  ) {
    return {
      available: false,
      reason: `${faculty.name} is not qualified for ${lecture.subject}`,
    };
  }

  const keepsOriginalAssignment =
    faculty.id === lecture.originalFacultyId &&
    startTime === lecture.originalStartTime &&
    endTime === lecture.originalEndTime;

  if (keepsOriginalAssignment) {
    return { available: true };
  }

  if (anyWindowContains(faculty.availabilityWindows, startTime, endTime)) {
    return { available: true };
  }

  return {
    available: false,
    reason: `${faculty.name} has no explicit availability during ${formatTimeRange(startTime, endTime)}`,
  };
}

/**
 * Checks whether a room is eligible to host a lecture at [startTime, endTime)
 * based on room kind (lab constraint), explicit availability windows, original assignment,
 * and active disruptions.
 */
export function isRoomAvailableForLecture(
  room: Room,
  lecture: Lecture,
  startTime: number,
  endTime: number,
  activeDisruptions: readonly Disruption[]
): { available: boolean; reason?: string } {
  if (lecture.requiresLab && room.kind !== "lab") {
    return {
      available: false,
      reason: `${lecture.subject} requires a lab, but ${room.name} is a classroom`,
    };
  }

  if (!lecture.requiresLab && room.kind === "lab") {
    return {
      available: false,
      reason: `${lecture.subject} is a classroom lecture and cannot occupy ${room.name}`,
    };
  }

  for (const d of activeDisruptions) {
    if (
      d.resourceType === "room" &&
      d.resourceId === room.id &&
      intervalsOverlap(startTime, endTime, d.startTime, d.endTime)
    ) {
      return {
        available: false,
        reason: `Room ${room.name} is disrupted (${formatTimeRange(d.startTime, d.endTime)})`,
      };
    }
  }

  const keepsOriginalAssignment =
    room.id === lecture.originalRoomId &&
    startTime === lecture.originalStartTime &&
    endTime === lecture.originalEndTime;

  if (keepsOriginalAssignment) {
    return { available: true };
  }

  if (anyWindowContains(room.availabilityWindows, startTime, endTime)) {
    return { available: true };
  }

  return {
    available: false,
    reason: `${room.name} has no explicit availability during ${formatTimeRange(startTime, endTime)}`,
  };
}

/**
 * Independent timetable conflict and constraint validator.
 * Never relies on the AI or the scheduling engine to claim validity.
 */
export function validateTimetable(
  lectures: readonly Lecture[],
  activeDisruptions: readonly Disruption[],
  context: ValidatorContext = {}
): ValidationResult {
  const facultyList = context.faculty ?? FACULTY_ROSTER;
  const roomList = context.rooms ?? ROOM_INVENTORY;
  const config = context.config ?? TIMETABLE_CONFIG;

  const facultyMap = new Map(facultyList.map((f) => [f.id, f]));
  const roomMap = new Map(roomList.map((r) => [r.id, r]));

  const issues: ValidationIssue[] = [];
  let issueSeq = 1;
  const nextId = () => `val-${issueSeq++}`;

  const scheduled = lectures.filter((l) => l.status !== "unresolved");

  // 1. Report unresolved lectures distinctly
  for (const lecture of lectures) {
    if (lecture.status === "unresolved") {
      issues.push({
        id: nextId(),
        type: "unresolved_lecture",
        severity: "warning",
        message: `${lecture.className} ${lecture.subject} has no valid replacement assignment.`,
        lectureIds: [lecture.id],
      });
    }
  }

  // 2. Per-lecture constraint checks
  for (const lecture of scheduled) {
    // Window bounds
    if (
      lecture.startTime < config.dayStart ||
      lecture.endTime > config.dayEnd ||
      lecture.startTime >= lecture.endTime
    ) {
      issues.push({
        id: nextId(),
        type: "outside_window",
        severity: "error",
        message: `${lecture.className} ${lecture.subject} is scheduled outside the supported timetable window (${formatTimeRange(lecture.startTime, lecture.endTime)}).`,
        lectureIds: [lecture.id],
        timeWindow: { startTime: lecture.startTime, endTime: lecture.endTime },
      });
    }

    const faculty = facultyMap.get(lecture.facultyId);
    if (!faculty) {
      issues.push({
        id: nextId(),
        type: "unknown_resource",
        severity: "error",
        message: `Unknown faculty "${lecture.facultyId}" assigned to ${lecture.className} ${lecture.subject}.`,
        lectureIds: [lecture.id],
        resourceId: lecture.facultyId,
      });
    } else {
      // Disruption check first for clear reporting
      const disrupted = activeDisruptions.find(
        (d) =>
          d.resourceType === "faculty" &&
          d.resourceId === faculty.id &&
          intervalsOverlap(
            lecture.startTime,
            lecture.endTime,
            d.startTime,
            d.endTime
          )
      );
      if (disrupted) {
        issues.push({
          id: nextId(),
          type: "disruption_violation",
          severity: "error",
          message: `${faculty.name} is unavailable during ${formatTimeRange(disrupted.startTime, disrupted.endTime)} but assigned to ${lecture.className} ${lecture.subject}.`,
          lectureIds: [lecture.id],
          resourceId: faculty.id,
          timeWindow: { startTime: lecture.startTime, endTime: lecture.endTime },
        });
      } else {
        const availability = isFacultyAvailableForLecture(
          faculty,
          lecture,
          lecture.startTime,
          lecture.endTime,
          []
        );
        if (!availability.available) {
          issues.push({
            id: nextId(),
            type: "resource_unavailable",
            severity: "error",
            message:
              availability.reason ??
              `${faculty.name} is not available for ${lecture.className} ${lecture.subject}.`,
            lectureIds: [lecture.id],
            resourceId: faculty.id,
            timeWindow: {
              startTime: lecture.startTime,
              endTime: lecture.endTime,
            },
          });
        }
      }
    }

    const room = roomMap.get(lecture.roomId);
    if (!room) {
      issues.push({
        id: nextId(),
        type: "unknown_resource",
        severity: "error",
        message: `Unknown room "${lecture.roomId}" assigned to ${lecture.className} ${lecture.subject}.`,
        lectureIds: [lecture.id],
        resourceId: lecture.roomId,
      });
    } else {
      if (lecture.requiresLab && room.kind !== "lab") {
        issues.push({
          id: nextId(),
          type: "lab_room_mismatch",
          severity: "error",
          message: `${lecture.className} ${lecture.subject} requires a lab, but is assigned to classroom ${room.name}.`,
          lectureIds: [lecture.id],
          resourceId: room.id,
        });
      }

      const disrupted = activeDisruptions.find(
        (d) =>
          d.resourceType === "room" &&
          d.resourceId === room.id &&
          intervalsOverlap(
            lecture.startTime,
            lecture.endTime,
            d.startTime,
            d.endTime
          )
      );
      if (disrupted) {
        issues.push({
          id: nextId(),
          type: "disruption_violation",
          severity: "error",
          message: `Room ${room.name} is unavailable during ${formatTimeRange(disrupted.startTime, disrupted.endTime)} but assigned to ${lecture.className} ${lecture.subject}.`,
          lectureIds: [lecture.id],
          resourceId: room.id,
          timeWindow: { startTime: lecture.startTime, endTime: lecture.endTime },
        });
      } else {
        const availability = isRoomAvailableForLecture(
          room,
          lecture,
          lecture.startTime,
          lecture.endTime,
          []
        );
        if (!availability.available && availability.reason) {
          issues.push({
            id: nextId(),
            type:
              lecture.requiresLab && room.kind !== "lab"
                ? "lab_room_mismatch"
                : "resource_unavailable",
            severity: "error",
            message: availability.reason,
            lectureIds: [lecture.id],
            resourceId: room.id,
            timeWindow: {
              startTime: lecture.startTime,
              endTime: lecture.endTime,
            },
          });
        }
      }
    }
  }

  // 3. Pairwise overlap checks: faculty, room, and student class
  for (let i = 0; i < scheduled.length; i++) {
    const a = scheduled[i];
    if (!a) continue;
    for (let j = i + 1; j < scheduled.length; j++) {
      const b = scheduled[j];
      if (!b) continue;

      if (!intervalsOverlap(a.startTime, a.endTime, b.startTime, b.endTime)) {
        continue;
      }

      const overlapStart = Math.max(a.startTime, b.startTime);
      const overlapEnd = Math.min(a.endTime, b.endTime);
      const rangeStr = formatTimeRange(overlapStart, overlapEnd);

      if (a.facultyId === b.facultyId) {
        const facultyName = facultyMap.get(a.facultyId)?.name ?? a.facultyId;
        issues.push({
          id: nextId(),
          type: "faculty_overlap",
          severity: "error",
          message: `Faculty overlap: ${facultyName} is double-booked (${a.className} ${a.subject} & ${b.className} ${b.subject}) during ${rangeStr}.`,
          lectureIds: [a.id, b.id],
          resourceId: a.facultyId,
          timeWindow: { startTime: overlapStart, endTime: overlapEnd },
        });
      }

      if (a.roomId === b.roomId) {
        const roomName = roomMap.get(a.roomId)?.name ?? a.roomId;
        issues.push({
          id: nextId(),
          type: "room_overlap",
          severity: "error",
          message: `Room overlap: ${roomName} hosts both ${a.className} ${a.subject} and ${b.className} ${b.subject} during ${rangeStr}.`,
          lectureIds: [a.id, b.id],
          resourceId: a.roomId,
          timeWindow: { startTime: overlapStart, endTime: overlapEnd },
        });
      }

      if (a.className === b.className) {
        issues.push({
          id: nextId(),
          type: "class_overlap",
          severity: "error",
          message: `Class overlap: ${a.className} is scheduled for both ${a.subject} and ${b.subject} during ${rangeStr}.`,
          lectureIds: [a.id, b.id],
          timeWindow: { startTime: overlapStart, endTime: overlapEnd },
        });
      }
    }
  }

  const hardConflicts = issues.filter((i) => i.severity === "error");
  const unresolvedIssues = issues.filter(
    (i) => i.type === "unresolved_lecture"
  );

  return {
    isValid: hardConflicts.length === 0 && unresolvedIssues.length === 0,
    hasHardConflicts: hardConflicts.length > 0,
    issues,
    hardConflicts,
    unresolvedIssues,
    checkedLectureCount: lectures.length,
  };
}
