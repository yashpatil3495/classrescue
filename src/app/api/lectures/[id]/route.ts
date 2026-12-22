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
import { lectureUpdateSchema } from "@/lib/schemas";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  try {
    const row = await prisma.lecture.findUnique({
      where: { id },
      include: { studentClass: true },
    });
    if (!row) {
      return NextResponse.json(
        { ok: false, error: "Lecture not found." },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true, data: mapLecture(row) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const auth = await requireWriteAccess(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const body = await parseJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = lectureUpdateSchema.safeParse(body.data);
  if (!parsed.success) return formatZodError(parsed.error);

  const input = parsed.data;
  try {
    const existing = await prisma.lecture.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { ok: false, error: "Lecture not found." },
        { status: 404 }
      );
    }

    const nextStart = input.startTime ?? existing.startTime;
    const nextEnd = input.endTime ?? existing.endTime;
    if (nextEnd <= nextStart) {
      return NextResponse.json(
        { ok: false, error: "endTime must be strictly greater than startTime." },
        { status: 400 }
      );
    }

    const nextRoomId = input.roomId ?? existing.roomId;
    const nextRequiresLab = input.requiresLab ?? existing.requiresLab;
    if (nextRequiresLab) {
      const room = await prisma.room.findUnique({ where: { id: nextRoomId } });
      if (!room || room.kind !== "LAB") {
        return NextResponse.json(
          { ok: false, error: "Lab sessions must be assigned to a lab room." },
          { status: 400 }
        );
      }
    }

    const updated = await prisma.lecture.update({
      where: { id },
      data: {
        ...(input.subject !== undefined ? { subject: input.subject } : {}),
        ...(input.requiresLab !== undefined
          ? { requiresLab: input.requiresLab }
          : {}),
        ...(input.startTime !== undefined ? { startTime: input.startTime } : {}),
        ...(input.endTime !== undefined ? { endTime: input.endTime } : {}),
        ...(input.facultyId !== undefined ? { facultyId: input.facultyId } : {}),
        ...(input.roomId !== undefined ? { roomId: input.roomId } : {}),
        ...(input.status !== undefined
          ? {
              status:
                input.status === "changed"
                  ? LectureStatus.CHANGED
                  : input.status === "unresolved"
                  ? LectureStatus.UNRESOLVED
                  : LectureStatus.UNCHANGED,
            }
          : {}),
        ...(input.lastChangeReason !== undefined
          ? { lastChangeReason: input.lastChangeReason }
          : {}),
      },
      include: { studentClass: true },
    });

    return NextResponse.json({ ok: true, data: mapLecture(updated) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const auth = await requireWriteAccess(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  try {
    await prisma.lecture.delete({ where: { id } });
    return NextResponse.json({ ok: true, deletedId: id });
  } catch (err) {
    return handleApiError(err);
  }
}
