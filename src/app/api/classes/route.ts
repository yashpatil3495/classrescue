import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  formatZodError,
  handleApiError,
  parseJsonBody,
  requireWriteAccess,
} from "@/lib/api-guard";
import { classCreateSchema, toSlug } from "@/lib/schemas";

export async function GET() {
  try {
    const rows = await prisma.studentClass.findMany({
      include: { _count: { select: { lectures: true } } },
      orderBy: { name: "asc" },
    });
    return NextResponse.json({
      ok: true,
      data: rows.map((r) => ({
        id: r.id,
        name: r.name,
        lectureCount: r._count.lectures,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  const auth = await requireWriteAccess(request);
  if (!auth.ok) return auth.response;

  const body = await parseJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = classCreateSchema.safeParse(body.data);
  if (!parsed.success) return formatZodError(parsed.error);

  const id = parsed.data.id ?? `class-${toSlug(parsed.data.name)}`;
  try {
    const created = await prisma.studentClass.create({
      data: { id, name: parsed.data.name },
    });
    return NextResponse.json(
      { ok: true, data: { id: created.id, name: created.name } },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
