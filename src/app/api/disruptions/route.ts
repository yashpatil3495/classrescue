import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handleApiError } from "@/lib/api-guard";
import { mapDisruption } from "@/lib/repo";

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
