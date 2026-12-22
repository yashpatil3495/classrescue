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
import { roomUpdateSchema } from "@/lib/schemas";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  try {
    const row = await prisma.room.findUnique({
      where: { id },
      include: { availabilityWindows: { orderBy: { startTime: "asc" } } },
    });
    if (!row) {
      return NextResponse.json(
        { ok: false, error: "Room not found." },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true, data: mapRoom(row) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const blocked = requireWriteAccess();
  if (blocked) return blocked;

  const { id } = await context.params;
  const body = await parseJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = roomUpdateSchema.safeParse(body.data);
  if (!parsed.success) return formatZodError(parsed.error);

  const input = parsed.data;
  try {
    const updated = await prisma.$transaction(async (tx) => {
      if (input.availabilityWindows !== undefined) {
        await tx.availabilityWindow.deleteMany({
          where: { resourceType: ResourceType.ROOM, roomId: id },
        });
        if (input.availabilityWindows.length > 0) {
          await tx.availabilityWindow.createMany({
            data: input.availabilityWindows.map((w) => ({
              resourceType: ResourceType.ROOM,
              roomId: id,
              startTime: w.startTime,
              endTime: w.endTime,
            })),
          });
        }
      }

      return tx.room.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.kind !== undefined
            ? {
                kind: input.kind === "lab" ? RoomKind.LAB : RoomKind.CLASSROOM,
              }
            : {}),
          ...(input.aliases !== undefined ? { aliases: input.aliases } : {}),
          ...(input.isOriginallyScheduled !== undefined
            ? { isOriginallyScheduled: input.isOriginallyScheduled }
            : {}),
        },
        include: { availabilityWindows: { orderBy: { startTime: "asc" } } },
      });
    });

    return NextResponse.json({ ok: true, data: mapRoom(updated) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const blocked = requireWriteAccess();
  if (blocked) return blocked;

  const { id } = await context.params;
  try {
    await prisma.room.delete({ where: { id } });
    return NextResponse.json({ ok: true, deletedId: id });
  } catch (err) {
    return handleApiError(err);
  }
}
