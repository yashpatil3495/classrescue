import { NextResponse } from "next/server";
import { ResourceType, RoomKind } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  formatZodError,
  handleApiError,
  parseJsonBody,
  requireWriteAccess,
} from "@/lib/api-guard";
import { mapRoom } from "@/lib/repo";
import { roomCreateSchema, toSlug } from "@/lib/schemas";

export async function GET() {
  try {
    const rows = await prisma.room.findMany({
      include: { availabilityWindows: { orderBy: { startTime: "asc" } } },
      orderBy: { name: "asc" },
    });
    return NextResponse.json({ ok: true, data: rows.map(mapRoom) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  const blocked = requireWriteAccess();
  if (blocked) return blocked;

  const body = await parseJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = roomCreateSchema.safeParse(body.data);
  if (!parsed.success) return formatZodError(parsed.error);

  const input = parsed.data;
  const id = input.id ?? input.slug ?? toSlug(input.name);
  const slug = input.slug ?? id;
  const aliases = input.aliases ?? [input.name.toLowerCase()];

  try {
    const created = await prisma.room.create({
      data: {
        id,
        slug,
        name: input.name,
        kind: input.kind === "lab" ? RoomKind.LAB : RoomKind.CLASSROOM,
        aliases,
        isOriginallyScheduled: input.isOriginallyScheduled ?? false,
        availabilityWindows:
          input.availabilityWindows && input.availabilityWindows.length > 0
            ? {
                create: input.availabilityWindows.map((w) => ({
                  resourceType: ResourceType.ROOM,
                  startTime: w.startTime,
                  endTime: w.endTime,
                })),
              }
            : undefined,
      },
      include: { availabilityWindows: { orderBy: { startTime: "asc" } } },
    });

    return NextResponse.json(
      { ok: true, data: mapRoom(created) },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
