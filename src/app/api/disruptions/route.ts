import { NextResponse } from "next/server";
import { ParseSource, ResourceType } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  formatZodError,
  handleApiError,
  parseJsonBody,
  requireWriteAccess,
} from "@/lib/api-guard";
import { mapDisruption } from "@/lib/repo";
import { disruptionCreateSchema } from "@/lib/schemas";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const activeOnly = searchParams.get("active") !== "false";

    const rows = await prisma.disruption.findMany({
      where: activeOnly ? { isActive: true } : undefined,
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ ok: true, data: rows.map(mapDisruption) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  const blocked = requireWriteAccess();
  if (blocked) return blocked;

  const body = await parseJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = disruptionCreateSchema.safeParse(body.data);
  if (!parsed.success) return formatZodError(parsed.error);

  const input = parsed.data;
  try {
    // Verify resource exists in DB (never accept unknown resources)
    let resourceName: string;
    if (input.resourceType === "faculty") {
      const f = await prisma.faculty.findUnique({
        where: { id: input.resourceId },
      });
      if (!f) {
        return NextResponse.json(
          { ok: false, error: `Unknown faculty "${input.resourceId}".` },
          { status: 400 }
        );
      }
      resourceName = f.name;
    } else {
      const r = await prisma.room.findUnique({
        where: { id: input.resourceId },
      });
      if (!r) {
        return NextResponse.json(
          { ok: false, error: `Unknown room "${input.resourceId}".` },
          { status: 400 }
        );
      }
      resourceName = r.name;
    }

    const created = await prisma.disruption.create({
      data: {
        rawMessage: input.rawMessage,
        resourceType:
          input.resourceType === "faculty"
            ? ResourceType.FACULTY
            : ResourceType.ROOM,
        resourceId: input.resourceId,
        resourceName,
        startTime: input.startTime,
        endTime: input.endTime,
        reason: input.reason ?? input.rawMessage,
        source: input.source === "ai" ? ParseSource.AI : ParseSource.FALLBACK,
        providerLabel: input.providerLabel,
        isActive: false, // Becomes active only when a validated proposal is applied (Step 3)
      },
    });

    return NextResponse.json(
      { ok: true, data: mapDisruption(created) },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
