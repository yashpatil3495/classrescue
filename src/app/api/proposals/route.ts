import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  formatZodError,
  handleApiError,
  parseJsonBody,
  requireWriteAccess,
} from "@/lib/api-guard";
import { loadCatalogFromDb, mapDisruption } from "@/lib/repo";
import { proposalCreateSchema } from "@/lib/schemas";
import { generateRescueProposal } from "@/lib/scheduler";

export async function GET() {
  try {
    const batches = await prisma.proposalBatch.findMany({
      include: {
        disruption: true,
        options: { orderBy: { rank: "asc" } },
      },
      orderBy: { createdAt: "desc" },
      take: 25,
    });
    return NextResponse.json({ ok: true, data: batches });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  const blocked = requireWriteAccess();
  if (blocked) return blocked;

  const body = await parseJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = proposalCreateSchema.safeParse(body.data);
  if (!parsed.success) return formatZodError(parsed.error);

  try {
    const [catalog, disruptionRow] = await Promise.all([
      loadCatalogFromDb(),
      prisma.disruption.findUnique({
        where: { id: parsed.data.disruptionId },
      }),
    ]);

    if (!disruptionRow) {
      return NextResponse.json(
        { ok: false, error: "Disruption not found." },
        { status: 404 }
      );
    }

    const disruption = mapDisruption(disruptionRow);
    const existingDisruptions = catalog.activeDisruptions.filter(
      (d) => d.id !== disruption.id
    );

    const proposal = generateRescueProposal(
      catalog.lectures,
      existingDisruptions,
      disruption,
      {
        faculty: catalog.faculty,
        rooms: catalog.rooms,
        config: catalog.config,
      }
    );

    const changedCount = proposal.changes.filter(
      (c) => c.outcome === "changed"
    ).length;
    const reasonSummary =
      proposal.unresolvedLectureIds.length > 0
        ? `Best conflict-free plan (${changedCount} updated, ${proposal.unresolvedLectureIds.length} unresolved).`
        : changedCount > 0
        ? `Minimal-change plan updating ${changedCount} lecture(s) with 0 conflicts.`
        : "No lectures affected by this disruption.";

    const batch = await prisma.proposalBatch.create({
      data: {
        disruptionId: disruption.id,
        baseConfigVersion: catalog.configVersion,
        options: {
          create: {
            rank: 1,
            score:
              proposal.unresolvedLectureIds.length * 100000 + changedCount * 10,
            reasonSummary,
            proposedLecturesJson:
              proposal.proposedLectures as unknown as Prisma.InputJsonValue,
            changesJson: proposal.changes as unknown as Prisma.InputJsonValue,
            validationJson:
              proposal.validation as unknown as Prisma.InputJsonValue,
            unresolvedLectureIds: proposal.unresolvedLectureIds,
            usedSecondaryDisplacement: proposal.usedSecondaryDisplacement,
            secondaryRelocatedLectureIds:
              proposal.secondaryRelocatedLectureIds ?? [],
          },
        },
      },
      include: {
        disruption: true,
        options: { orderBy: { rank: "asc" } },
      },
    });

    return NextResponse.json(
      { ok: true, data: batch, proposal },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
