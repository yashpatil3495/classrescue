import type {
  Faculty,
  RescueProposal,
  Room,
  StudentNotice,
} from "@/types/domain";
import { FACULTY_ROSTER, ROOM_INVENTORY } from "@/data/seed";
import { formatTimeRange } from "@/lib/time";

export interface NoticeOptions {
  faculty?: readonly Faculty[];
  rooms?: readonly Room[];
}

/**
 * Generates concise, ready-to-share student notices for every changed or unresolved
 * lecture in an applied rescue proposal.
 */
export function generateStudentNotices(
  proposal: RescueProposal,
  options: NoticeOptions = {}
): StudentNotice[] {
  const facultyList = options.faculty ?? FACULTY_ROSTER;
  const roomList = options.rooms ?? ROOM_INVENTORY;
  const getFacultyName = (id: string) =>
    facultyList.find((f) => f.id === id)?.name ?? id;
  const getRoomName = (id: string) =>
    roomList.find((r) => r.id === id)?.name ?? id;

  const notices: StudentNotice[] = [];
  const createdAt = new Date().toISOString();

  for (const change of proposal.changes) {
    if (change.outcome === "unchanged") continue;

    const originalTimeRange = formatTimeRange(
      change.before.startTime,
      change.before.endTime
    );
    const originalFaculty = getFacultyName(change.before.facultyId);
    const originalRoom = getRoomName(change.before.roomId);

    if (change.outcome === "unresolved") {
      const summaryText = `Class temporarily unscheduled / pending cancellation (${change.className} ${change.subject}, originally ${originalTimeRange}). No valid replacement is currently available.`;
      const copyText = [
        `NOTICE — ${change.className} | ${change.subject}`,
        `Original Time: ${originalTimeRange}`,
        `Status: UNRESOLVED / PENDING CANCELLATION`,
        `Faculty: ${originalFaculty} (unavailable / conflict unresolved)`,
        `Room: ${originalRoom}`,
        `Note: Coordinator will confirm next steps shortly.`,
      ].join("\n");

      notices.push({
        id: `notice-${proposal.disruption.id}-${change.lectureId}`,
        disruptionId: proposal.disruption.id,
        lectureId: change.lectureId,
        className: change.className,
        subject: change.subject,
        status: "unresolved",
        originalTimeRange,
        updatedTimeRange: null,
        originalFaculty,
        updatedFaculty: null,
        originalRoom,
        updatedRoom: null,
        summaryText,
        copyText,
        createdAt,
      });
      continue;
    }

    const updatedTimeRange = formatTimeRange(
      change.after.startTime,
      change.after.endTime
    );
    const updatedFaculty = getFacultyName(change.after.facultyId);
    const updatedRoom = getRoomName(change.after.roomId);

    const timeChanged = change.changedFields.includes("time");
    const facultyChanged = change.changedFields.includes("faculty");
    const roomChanged = change.changedFields.includes("room");

    let status: StudentNotice["status"] = "updated";
    if (timeChanged && !facultyChanged && !roomChanged) {
      status = "rescheduled";
    } else if (!timeChanged && facultyChanged && !roomChanged) {
      status = "substitute";
    } else if (!timeChanged && !facultyChanged && roomChanged) {
      status = "room_changed";
    }

    const updateBits: string[] = [];
    if (timeChanged) updateBits.push(`moved to ${updatedTimeRange}`);
    if (facultyChanged) updateBits.push(`conducted by Prof. ${updatedFaculty}`);
    if (roomChanged) updateBits.push(`shifted to ${updatedRoom}`);

    const summaryText = `${change.className} ${change.subject} (orig. ${originalTimeRange}) has been ${updateBits.join(", ")}.`;

    const lines = [
      `NOTICE — ${change.className} | ${change.subject}`,
      `Original Time: ${originalTimeRange}`,
    ];
    if (timeChanged) {
      lines.push(`Updated Time: ${updatedTimeRange}`);
    } else {
      lines.push(`Time: Unchanged (${updatedTimeRange})`);
    }
    if (facultyChanged) {
      lines.push(`Substitute Faculty: ${updatedFaculty} (replacing ${originalFaculty})`);
    } else {
      lines.push(`Faculty: ${updatedFaculty}`);
    }
    if (roomChanged) {
      lines.push(`New Venue: ${updatedRoom} (moved from ${originalRoom})`);
    } else {
      lines.push(`Venue: ${updatedRoom}`);
    }

    notices.push({
      id: `notice-${proposal.disruption.id}-${change.lectureId}`,
      disruptionId: proposal.disruption.id,
      lectureId: change.lectureId,
      className: change.className,
      subject: change.subject,
      status,
      originalTimeRange,
      updatedTimeRange: timeChanged ? updatedTimeRange : null,
      originalFaculty,
      updatedFaculty: facultyChanged ? updatedFaculty : null,
      originalRoom,
      updatedRoom: roomChanged ? updatedRoom : null,
      summaryText,
      copyText: lines.join("\n"),
      createdAt,
    });
  }

  return notices;
}
