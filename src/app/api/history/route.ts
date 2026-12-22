import { NextResponse } from "next/server";
import { HistoryEventType, ParseSource } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  formatZodError,
  handleApiError,
  parseJsonBody,
  requireWriteAccess,
} from "@/lib/api-guard";
import { mapHistory } from "@/lib/repo";
import { historyCreateSchema } from "@/lib/schemas";

const TYPE_MAP: Record<string, HistoryEventType> = {
  disruption_applied: HistoryEventType.DISRUPTION_APPLIED,
  disruption_undone: HistoryEventType.DISRUPTION_UNDONE,
  timetable_imported: HistoryEventType.TIMETABLE_IMPORTED,
  demo_reset: HistoryEventType.DEMO_RESET,
};

export async function GET(request: Request) {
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

export async function POST(request: Request) {
  const blocked = requireWriteAccess();
  if (blocked) return blocked;

  const body = await parseJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = historyCreateSchema.safeParse(body.data);
  if (!parsed.success) return formatZodError(parsed.error);

  const input = parsed.data;
  try {
    const created = await prisma.activityHistory.create({
      data: {
        type: TYPE_MAP[input.type] ?? HistoryEventType.DISRUPTION_APPLIED,
        disruptionId: input.disruptionId ?? null,
        proposalOptionId: input.proposalOptionId ?? null,
        rawMessage: input.rawMessage ?? null,
        resourceSummary: input.resourceSummary ?? null,
        timeRange: input.timeRange ?? null,
        parseSource:
          input.parseSource === "ai"
            ? ParseSource.AI
            : input.parseSource === "fallback"
            ? ParseSource.FALLBACK
            : null,
        providerLabel: input.providerLabel ?? null,
        affectedCount: input.affectedCount,
        resolvedCount: input.resolvedCount,
        unresolvedCount: input.unresolvedCount,
        changesSummary: input.changesSummary,
        validationPassed: input.validationPassed,
      },
    });
    return NextResponse.json(
      { ok: true, data: mapHistory(created) },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
