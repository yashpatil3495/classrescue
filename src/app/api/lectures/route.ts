import { NextResponse } from "next/server";
import { LectureStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  formatZodError,
  handleApiError,
  parseJsonBody,
  requireWriteAccess,
} from "@/lib/api-guard";
import { mapLecture } from "@/lib/repo";
import { lectureCreateSchema, toSlug } from "@/lib/schemas";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const className = searchParams.get("className");
    const statusParam = searchParams.get("status")?.toUpperCase();

    const status =
      statusParam === "UNCHANGED" ||
      statusParam === "CHANGED" ||
      statusParam === "UNRESOLVED"
        ? (statusParam as LectureStatus)
        : undefined;

    const rows = await prisma.lecture.findMany({
      where: {
        ...(className ? { studentClass: { name: className } } : {}),
        ...(status ? { status } : {}),
      },
      include: { studentClass: true },
      orderBy: [{ startTime: "asc" }, { id: "asc" }],
    });

    return NextResponse.json({ ok: true, data: rows.map(mapLecture) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  const auth = await requireWriteAccess(request);
  if (!auth.ok) return auth.response;

  const body = await parseJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = lectureCreateSchema.safeParse(body.data);
  if (!parsed.success) return formatZodError(parsed.error);

  const input = parsed.data;
  const id =
    input.id ??
    `lec-${toSlug(input.className)}-${toSlug(input.subject)}-${Date.now().toString(36)}`;

  try {
    const [faculty, room] = await Promise.all([
      prisma.faculty.findUnique({ where: { id: input.facultyId } }),
      prisma.room.findUnique({ where: { id: input.roomId } }),
    ]);
    if (!faculty) {
      return NextResponse.json(
        { ok: false, error: `Unknown facultyId "${input.facultyId}".` },
        { status: 400 }
      );
    }
    if (!room) {
      return NextResponse.json(
        { ok: false, error: `Unknown roomId "${input.roomId}".` },
        { status: 400 }
      );
    }
    if (input.requiresLab && room.kind !== "LAB") {
      return NextResponse.json(
        {
          ok: false,
          error: `Lab session "${input.subject}" must be assigned to a lab room.`,
        },
        { status: 400 }
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const studentClass = await tx.studentClass.upsert({
        where: { name: input.className },
        update: {},
        create: {
          id: `class-${toSlug(input.className)}`,
          name: input.className,
        },
      });

      const status =
        input.status === "changed"
          ? LectureStatus.CHANGED
          : input.status === "unresolved"
          ? LectureStatus.UNRESOLVED
          : LectureStatus.UNCHANGED;

      return tx.lecture.create({
        data: {
          id,
          classId: studentClass.id,
          subject: input.subject,
          requiresLab: input.requiresLab,
          startTime: input.startTime,
          endTime: input.endTime,
          facultyId: input.facultyId,
          roomId: input.roomId,
          originalStartTime: input.startTime,
          originalEndTime: input.endTime,
          originalFacultyId: input.facultyId,
          originalRoomId: input.roomId,
          status,
        },
        include: { studentClass: true },
      });
    });

    return NextResponse.json(
      { ok: true, data: mapLecture(created) },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
