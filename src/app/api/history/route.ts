import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handleApiError, requireReadAccess } from "@/lib/api-guard";
import { mapHistory } from "@/lib/repo";

export async function GET(request: Request) {
  const auth = await requireReadAccess(request);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const rawLimit = Number(searchParams.get("limit") ?? "100");
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(Math.floor(rawLimit), 200)
        : 100;

    const rows = await prisma.activityHistory.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    return NextResponse.json({ ok: true, data: rows.map(mapHistory) });
  } catch (err) {
    return handleApiError(err);
  }
}
