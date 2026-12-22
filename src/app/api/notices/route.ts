import { NextResponse } from "next/server";
import { NoticeStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  formatZodError,
  handleApiError,
  parseJsonBody,
  requireWriteAccess,
} from "@/lib/api-guard";
import { mapNotice } from "@/lib/repo";
import { noticeCreateSchema } from "@/lib/schemas";

const STATUS_MAP: Record<string, NoticeStatus> = {
  rescheduled: NoticeStatus.RESCHEDULED,
  substitute: NoticeStatus.SUBSTITUTE,
  room_changed: NoticeStatus.ROOM_CHANGED,
  updated: NoticeStatus.UPDATED,
  unresolved: NoticeStatus.UNRESOLVED,
};

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const className = searchParams.get("className");
    const activeOnly = searchParams.get("active") !== "false";

    const rows = await prisma.studentNotice.findMany({
      where: {
        ...(activeOnly ? { isActive: true } : {}),
        ...(className ? { className } : {}),
      },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ ok: true, data: rows.map(mapNotice) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  const blocked = requireWriteAccess();
  if (blocked) return blocked;

  const body = await parseJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = noticeCreateSchema.safeParse(body.data);
  if (!parsed.success) return formatZodError(parsed.error);

  const input = parsed.data;
  try {
    const created = await prisma.studentNotice.create({
      data: {
        disruptionId: input.disruptionId,
        lectureId: input.lectureId,
        className: input.className,
        subject: input.subject,
        status: STATUS_MAP[input.status] ?? NoticeStatus.UPDATED,
        originalTimeRange: input.originalTimeRange,
        updatedTimeRange: input.updatedTimeRange ?? null,
        originalFaculty: input.originalFaculty,
        updatedFaculty: input.updatedFaculty ?? null,
        originalRoom: input.originalRoom,
        updatedRoom: input.updatedRoom ?? null,
        summaryText: input.summaryText,
        copyText: input.copyText,
      },
    });
    return NextResponse.json(
      { ok: true, data: mapNotice(created) },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
