import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handleApiError } from "@/lib/api-guard";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  try {
    const batch = await prisma.proposalBatch.findUnique({
      where: { id },
      include: {
        disruption: true,
        options: { orderBy: { rank: "asc" } },
      },
    });
    if (!batch) {
      return NextResponse.json(
        { ok: false, error: "Proposal batch not found." },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true, data: batch });
  } catch (err) {
    return handleApiError(err);
  }
}
