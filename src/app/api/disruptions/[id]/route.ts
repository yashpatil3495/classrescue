import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  formatZodError,
  handleApiError,
  parseJsonBody,
  requireWriteAccess,
} from "@/lib/api-guard";
import { mapDisruption } from "@/lib/repo";
import { disruptionUpdateSchema } from "@/lib/schemas";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  try {
    const row = await prisma.disruption.findUnique({ where: { id } });
    if (!row) {
      return NextResponse.json(
        { ok: false, error: "Disruption not found." },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true, data: mapDisruption(row) });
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

  const parsed = disruptionUpdateSchema.safeParse(body.data);
  if (!parsed.success) return formatZodError(parsed.error);

  try {
    const updated = await prisma.disruption.update({
      where: { id },
      data: { isActive: parsed.data.isActive },
    });
    return NextResponse.json({ ok: true, data: mapDisruption(updated) });
  } catch (err) {
    return handleApiError(err);
  }
}
