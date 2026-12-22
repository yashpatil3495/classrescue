import { NextResponse } from "next/server";
import { ResourceType } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  formatZodError,
  handleApiError,
  parseJsonBody,
  requireWriteAccess,
} from "@/lib/api-guard";
import { getAuthSession, isVerifiedCoordinator } from "@/lib/auth";
import { mapFaculty, sanitizeFaculty } from "@/lib/repo";
import { facultyUpdateSchema } from "@/lib/schemas";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const { id } = await context.params;
  try {
    const [session, row] = await Promise.all([
      getAuthSession(request),
      prisma.faculty.findUnique({
        where: { id },
        include: { availabilityWindows: { orderBy: { startTime: "asc" } } },
      }),
    ]);
    if (!row) {
      return NextResponse.json(
        { ok: false, error: "Faculty not found." },
        { status: 404 }
      );
    }
    const mapped = mapFaculty(row);
    const coordinator = isVerifiedCoordinator(session?.user);
    const data = sanitizeFaculty(mapped, coordinator);
    return NextResponse.json(
      { ok: true, data },
      { headers: { "Cache-Control": "no-store" } }
    );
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

  const parsed = facultyUpdateSchema.safeParse(body.data);
  if (!parsed.success) return formatZodError(parsed.error);

  const input = parsed.data;
  try {
    const updated = await prisma.$transaction(async (tx) => {
      if (input.availabilityWindows !== undefined) {
        await tx.availabilityWindow.deleteMany({
          where: { resourceType: ResourceType.FACULTY, facultyId: id },
        });
        if (input.availabilityWindows.length > 0) {
          await tx.availabilityWindow.createMany({
            data: input.availabilityWindows.map((w) => ({
              resourceType: ResourceType.FACULTY,
              facultyId: id,
              startTime: w.startTime,
              endTime: w.endTime,
            })),
          });
        }
      }

      return tx.faculty.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.aliases !== undefined ? { aliases: input.aliases } : {}),
          ...(input.qualifiedSubjects !== undefined
            ? { qualifiedSubjects: input.qualifiedSubjects }
            : {}),
          ...(input.isOriginallyScheduled !== undefined
            ? { isOriginallyScheduled: input.isOriginallyScheduled }
            : {}),
        },
        include: { availabilityWindows: { orderBy: { startTime: "asc" } } },
      });
    });

    return NextResponse.json({ ok: true, data: mapFaculty(updated) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const auth = await requireWriteAccess(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  try {
    await prisma.faculty.delete({ where: { id } });
    return NextResponse.json({ ok: true, deletedId: id });
  } catch (err) {
    return handleApiError(err);
  }
}
