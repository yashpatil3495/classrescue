import path from "node:path";
import dotenv from "dotenv";

// Load .env.local explicitly for standalone seed runs without printing values.
dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

import {
  LectureStatus,
  Prisma,
  PrismaClient,
  ResourceType,
  RoomKind,
} from "@prisma/client";
import {
  FACULTY_ROSTER,
  INITIAL_LECTURES,
  ROOM_INVENTORY,
  TIMETABLE_CONFIG,
} from "../src/data/seed";

const prisma = new PrismaClient({
  datasourceUrl: process.env.DIRECT_URL || process.env.DATABASE_URL,
});

function classIdFromName(className: string): string {
  return `class-${className.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

async function main() {
  await prisma.$transaction(async (tx) => {
    // 1. Timetable configuration (preserves version if already seeded)
    await tx.timetableConfig.upsert({
      where: { id: "default" },
      update: {
        dayStart: TIMETABLE_CONFIG.dayStart,
        dayEnd: TIMETABLE_CONFIG.dayEnd,
        slotDurationMinutes: TIMETABLE_CONFIG.slotDurationMinutes,
        slotsJson: TIMETABLE_CONFIG.slots as unknown as Prisma.InputJsonValue,
        isActive: true,
      },
      create: {
        id: "default",
        name: "default",
        dayStart: TIMETABLE_CONFIG.dayStart,
        dayEnd: TIMETABLE_CONFIG.dayEnd,
        slotDurationMinutes: TIMETABLE_CONFIG.slotDurationMinutes,
        slotsJson: TIMETABLE_CONFIG.slots as unknown as Prisma.InputJsonValue,
        version: 1,
        isActive: true,
      },
    });

    // 2. Faculty roster & explicit availability windows (idempotent)
    for (const f of FACULTY_ROSTER) {
      await tx.faculty.upsert({
        where: { id: f.id },
        update: {
          slug: f.id,
          name: f.name,
          aliases: [...f.aliases],
          qualifiedSubjects: f.qualifiedSubjects ? [...f.qualifiedSubjects] : [],
          isOriginallyScheduled: f.isOriginallyScheduled,
        },
        create: {
          id: f.id,
          slug: f.id,
          name: f.name,
          aliases: [...f.aliases],
          qualifiedSubjects: f.qualifiedSubjects ? [...f.qualifiedSubjects] : [],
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

    // 3. Rooms & labs + explicit availability windows (idempotent)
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

    // 4. Student classes
    const classNames = Array.from(
      new Set(INITIAL_LECTURES.map((l) => l.className))
    ).sort();
    for (const name of classNames) {
      const id = classIdFromName(name);
      await tx.studentClass.upsert({
        where: { name },
        update: {},
        create: { id, name },
      });
    }

    // 5. Initial lectures (do not overwrite existing modified lectures on re-seed)
    for (const l of INITIAL_LECTURES) {
      const studentClass = await tx.studentClass.findUniqueOrThrow({
        where: { name: l.className },
      });
      await tx.lecture.upsert({
        where: { id: l.id },
        update: {},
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
  }, { maxWait: 10000, timeout: 30000 });

  const [configs, faculty, rooms, windows, classes, lectures] =
    await Promise.all([
      prisma.timetableConfig.count(),
      prisma.faculty.count(),
      prisma.room.count(),
      prisma.availabilityWindow.count(),
      prisma.studentClass.count(),
      prisma.lecture.count(),
    ]);

  console.log(
    JSON.stringify({
      seeded: true,
      counts: {
        timetableConfigs: configs,
        faculty,
        rooms,
        availabilityWindows: windows,
        studentClasses: classes,
        lectures,
      },
    })
  );
}

main()
  .catch((err) => {
    // Print error message only — avoid dumping environment or connection details
    console.error("Seed failed:", err instanceof Error ? err.message : "Unknown error");
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
