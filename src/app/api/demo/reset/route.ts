import { NextResponse } from "next/server";
import {
  HistoryEventType,
  LectureStatus,
  ResourceType,
  RoomKind,
  type Prisma,
} from "@prisma/client";
import {
  FACULTY_ROSTER,
  INITIAL_LECTURES,
  ROOM_INVENTORY,
  TIMETABLE_CONFIG,
} from "@/data/seed";
import { handleApiError, requireWriteAccess } from "@/lib/api-guard";
import { prisma } from "@/lib/db";

function classIdFromName(className: string): string {
  return `class-${className.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

/**
 * Coordinator Demo Reset: atomically restores seed timetable, deactivates active
 * disruptions/notices, increments config version, and logs a DEMO_RESET entry.
 */
export async function POST(request: Request) {
  const auth = await requireWriteAccess(request);
  if (!auth.ok) return auth.response;

  try {
    await prisma.$transaction(
      async (tx) => {
        await tx.timetableConfig.upsert({
          where: { id: "default" },
          update: {
            dayStart: TIMETABLE_CONFIG.dayStart,
            dayEnd: TIMETABLE_CONFIG.dayEnd,
            slotDurationMinutes: TIMETABLE_CONFIG.slotDurationMinutes,
            slotsJson:
              TIMETABLE_CONFIG.slots as unknown as Prisma.InputJsonValue,
            version: { increment: 1 },
            isActive: true,
          },
          create: {
            id: "default",
            name: "default",
            dayStart: TIMETABLE_CONFIG.dayStart,
            dayEnd: TIMETABLE_CONFIG.dayEnd,
            slotDurationMinutes: TIMETABLE_CONFIG.slotDurationMinutes,
            slotsJson:
              TIMETABLE_CONFIG.slots as unknown as Prisma.InputJsonValue,
            version: 1,
            isActive: true,
          },
        });

        await tx.studentNotice.updateMany({
          where: { isActive: true },
          data: { isActive: false },
        });
        await tx.disruption.updateMany({
          where: { isActive: true },
          data: { isActive: false },
        });

        for (const f of FACULTY_ROSTER) {
          await tx.faculty.upsert({
            where: { id: f.id },
            update: {
              slug: f.id,
              name: f.name,
              aliases: [...f.aliases],
              qualifiedSubjects: f.qualifiedSubjects
                ? [...f.qualifiedSubjects]
                : [],
              isOriginallyScheduled: f.isOriginallyScheduled,
            },
            create: {
              id: f.id,
              slug: f.id,
              name: f.name,
              aliases: [...f.aliases],
              qualifiedSubjects: f.qualifiedSubjects
                ? [...f.qualifiedSubjects]
                : [],
              isOriginallyScheduled: f.isOriginallyScheduled,
            },
          });
          await tx.availabilityWindow.deleteMany({
            where: { resourceType: ResourceType.FACULTY, facultyId: f.id },
          });
          if (f.availabilityWindows.length > 0) {
            await tx.availabilityWindow.createMany({
              data: f.availabilityWindows.map((w) => ({
                resourceType: ResourceType.FACULTY,
                facultyId: f.id,
                startTime: w.startTime,
                endTime: w.endTime,
              })),
            });
          }
        }

        for (const r of ROOM_INVENTORY) {
          const kind = r.kind === "lab" ? RoomKind.LAB : RoomKind.CLASSROOM;
          await tx.room.upsert({
            where: { id: r.id },
            update: {
              slug: r.id,
              name: r.name,
              kind,
              aliases: [...r.aliases],
              isOriginallyScheduled: r.isOriginallyScheduled,
            },
            create: {
              id: r.id,
              slug: r.id,
              name: r.name,
              kind,
              aliases: [...r.aliases],
              isOriginallyScheduled: r.isOriginallyScheduled,
            },
          });
          await tx.availabilityWindow.deleteMany({
            where: { resourceType: ResourceType.ROOM, roomId: r.id },
          });
          if (r.availabilityWindows.length > 0) {
            await tx.availabilityWindow.createMany({
              data: r.availabilityWindows.map((w) => ({
                resourceType: ResourceType.ROOM,
                roomId: r.id,
                startTime: w.startTime,
                endTime: w.endTime,
              })),
            });
          }
        }

        const classNames = Array.from(
          new Set(INITIAL_LECTURES.map((l) => l.className))
        ).sort();
        for (const name of classNames) {
          await tx.studentClass.upsert({
            where: { name },
            update: {},
            create: { id: classIdFromName(name), name },
          });
        }

        for (const l of INITIAL_LECTURES) {
          const studentClass = await tx.studentClass.findUniqueOrThrow({
            where: { name: l.className },
          });
          await tx.lecture.upsert({
            where: { id: l.id },
            update: {
              classId: studentClass.id,
              subject: l.subject,
              requiresLab: l.requiresLab,
              startTime: l.startTime,
              endTime: l.endTime,
              facultyId: l.facultyId,
              roomId: l.roomId,
              originalStartTime: l.originalStartTime,
              originalEndTime: l.originalEndTime,
              originalFacultyId: l.originalFacultyId,
              originalRoomId: l.originalRoomId,
              status: LectureStatus.UNCHANGED,
              wasPreviouslyRepaired: false,
              lastModifiedByDisruptionId: null,
              lastChangeReason: null,
            },
            create: {
              id: l.id,
              classId: studentClass.id,
              subject: l.subject,
              requiresLab: l.requiresLab,
              startTime: l.startTime,
              endTime: l.endTime,
              facultyId: l.facultyId,
              roomId: l.roomId,
              originalStartTime: l.originalStartTime,
              originalEndTime: l.originalEndTime,
              originalFacultyId: l.originalFacultyId,
              originalRoomId: l.originalRoomId,
              status: LectureStatus.UNCHANGED,
              wasPreviouslyRepaired: false,
            },
          });
        }

        await tx.activityHistory.create({
          data: {
            type: HistoryEventType.DEMO_RESET,
            actorUserId: auth.session.user.id,
            affectedCount: 0,
            resolvedCount: 0,
            unresolvedCount: 0,
            changesSummary: [
              "Timetable, active disruptions, and notices reset to original seed state.",
            ],
            validationPassed: true,
          },
        });
      },
      { maxWait: 10000, timeout: 30000 }
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
