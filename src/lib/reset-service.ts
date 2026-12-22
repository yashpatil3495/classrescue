import {
  HistoryEventType,
  LectureStatus,
  ResourceType,
  RoomKind,
  type Prisma,
  type PrismaClient,
} from "@prisma/client";
import {
  FACULTY_ROSTER,
  INITIAL_LECTURES,
  ROOM_INVENTORY,
  TIMETABLE_CONFIG,
} from "@/data/seed";

function classIdFromName(className: string): string {
  return `class-${className.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

/**
 * Fully restores the original seed timetable inside ONE transaction,
 * removing any extra rows added via CSV import or API mutations,
 * incrementing TimetableConfig.version, and logging DEMO_RESET.
 */
export async function resetDemoToSeed(
  db: Pick<PrismaClient, "$transaction">,
  options: { actorUserId?: string | null } = {}
): Promise<{ newConfigVersion: number }> {
  return db.$transaction(
    async (tx) => {
      const cfg = await tx.timetableConfig.upsert({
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

      // Clear dependent rows completely so post-import extra records are removed
      await tx.studentNotice.deleteMany({});
      await tx.proposalOption.deleteMany({});
      await tx.proposalBatch.deleteMany({});
      await tx.lecture.deleteMany({});
      await tx.disruption.deleteMany({});
      await tx.availabilityWindow.deleteMany({});
      await tx.studentClass.deleteMany({});
      await tx.room.deleteMany({});
      await tx.faculty.deleteMany({});

      for (const f of FACULTY_ROSTER) {
        await tx.faculty.create({
          data: {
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
        await tx.room.create({
          data: {
            id: r.id,
            slug: r.id,
            name: r.name,
            kind: r.kind === "lab" ? RoomKind.LAB : RoomKind.CLASSROOM,
            aliases: [...r.aliases],
            isOriginallyScheduled: r.isOriginallyScheduled,
          },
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
      const classIdByName = new Map<string, string>();
      for (const name of classNames) {
        const id = classIdFromName(name);
        await tx.studentClass.create({ data: { id, name } });
        classIdByName.set(name, id);
      }

      for (const l of INITIAL_LECTURES) {
        const classId = classIdByName.get(l.className)!;
        await tx.lecture.create({
          data: {
            id: l.id,
            classId,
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
          actorUserId: options.actorUserId ?? null,
          affectedCount: 0,
          resolvedCount: 0,
          unresolvedCount: 0,
          changesSummary: [
            "Timetable, resources, disruptions, and notices fully restored to original seed state.",
          ],
          validationPassed: true,
        },
      });

      return { newConfigVersion: cfg.version };
    },
    { maxWait: 10000, timeout: 30000 }
  );
}
