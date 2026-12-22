import { NextResponse } from "next/server";
import { ResourceType } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  formatZodError,
  handleApiError,
  parseJsonBody,
  requireWriteAccess,
} from "@/lib/api-guard";
import { mapFaculty } from "@/lib/repo";
import { facultyCreateSchema, toSlug } from "@/lib/schemas";

export async function GET() {
  try {
    const rows = await prisma.faculty.findMany({
      include: { availabilityWindows: { orderBy: { startTime: "asc" } } },
      orderBy: { name: "asc" },
    });
    return NextResponse.json({ ok: true, data: rows.map(mapFaculty) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  const blocked = requireWriteAccess();
  if (blocked) return blocked;

  const body = await parseJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = facultyCreateSchema.safeParse(body.data);
  if (!parsed.success) return formatZodError(parsed.error);

  const input = parsed.data;
  const id = input.id ?? input.slug ?? toSlug(input.name);
  const slug = input.slug ?? id;
  const aliases = input.aliases ?? [input.name.toLowerCase()];

  try {
    const created = await prisma.faculty.create({
      data: {
        id,
        slug,
        name: input.name,
        aliases,
        qualifiedSubjects: input.qualifiedSubjects ?? [],
        isOriginallyScheduled: input.isOriginallyScheduled ?? false,
        availabilityWindows:
          input.availabilityWindows && input.availabilityWindows.length > 0
            ? {
                create: input.availabilityWindows.map((w) => ({
                  resourceType: ResourceType.FACULTY,
                  startTime: w.startTime,
                  endTime: w.endTime,
                })),
              }
            : undefined,
      },
      include: { availabilityWindows: { orderBy: { startTime: "asc" } } },
    });

    return NextResponse.json(
      { ok: true, data: mapFaculty(created) },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
