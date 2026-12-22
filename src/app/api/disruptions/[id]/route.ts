import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handleApiError, requireReadAccess } from "@/lib/api-guard";
import { mapDisruption } from "@/lib/repo";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const auth = await requireReadAccess(request);
  if (!auth.ok) return auth.response;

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
