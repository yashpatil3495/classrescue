import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handleApiError, requireWriteAccess } from "@/lib/api-guard";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  try {
    const row = await prisma.studentClass.findUnique({
      where: { id },
      include: { _count: { select: { lectures: true } } },
    });
    if (!row) {
      return NextResponse.json(
        { ok: false, error: "Class not found." },
        { status: 404 }
      );
    }
    return NextResponse.json({
      ok: true,
      data: { id: row.id, name: row.name, lectureCount: row._count.lectures },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const auth = await requireWriteAccess(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  try {
    await prisma.studentClass.delete({ where: { id } });
    return NextResponse.json({ ok: true, deletedId: id });
  } catch (err) {
    return handleApiError(err);
  }
}
