import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handleApiError } from "@/lib/api-guard";
import { mapNotice } from "@/lib/repo";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const className = searchParams.get("className");
    const activeOnly = searchParams.get("active") !== "false";

    const rows = await prisma.studentNotice.findMany({
      where: {
        ...(activeOnly ? { isActive: true } : {}),
        ...(className ? { className } : {}),
      },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ ok: true, data: rows.map(mapNotice) });
  } catch (err) {
    return handleApiError(err);
  }
}
