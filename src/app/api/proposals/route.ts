import { NextResponse } from "next/server";
import { ParseSource, ResourceType, type Prisma } from "@prisma/client";
import { parseDisruptionMessage } from "@/lib/ai-adapter";
import {
  formatZodError,
  handleApiError,
  parseJsonBody,
  requireReadAccess,
  requireWriteAccess,
} from "@/lib/api-guard";
import { prisma } from "@/lib/db";
import { loadCatalogFromDb, mapDisruption } from "@/lib/repo";
import { parseDisruptionRequestSchema } from "@/lib/schemas";
import { generateRescueProposal } from "@/lib/scheduler";

export async function GET(request: Request) {
  const auth = await requireReadAccess(request);
  if (!auth.ok) return auth.response;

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

/**
 * Server-side propose workflow:
 *   1. Validates raw message (<= 500 chars)
 *   2. Parses disruption on the server using live DB catalog (AI or transparent fallback)
 *   3. Rejects unknown resources / returns clarification prompt without writing to DB
 *   4. Runs deterministic scheduler + independent validator on the server
 *   5. Persists inactive Disruption + ProposalBatch + ProposalOption in one transaction
 */
export async function POST(request: Request) {
  const auth = await requireWriteAccess(request);
  if (!auth.ok) return auth.response;

  const body = await parseJsonBody(request);
  if (!body.ok) return body.response;

  const parsedInput = parseDisruptionRequestSchema.safeParse(body.data);
  if (!parsedInput.success) return formatZodError(parsedInput.error);

  const message = parsedInput.data.message;

  try {
    const catalog = await loadCatalogFromDb();
    const parseResult = await parseDisruptionMessage(message, {
      faculty: catalog.faculty,
      rooms: catalog.rooms,
      config: catalog.config,
    });

    if (!parseResult.ok || parseResult.parsed.needsClarification) {
      return NextResponse.json(
        {
          ok: parseResult.ok,
          parse: parseResult,
          error: parseResult.error,
          proposal: null,
          optionId: null,
        },
        { status: parseResult.ok ? 200 : 400 }
      );
    }

    const { resourceType, resourceId, startTime, endTime, reason } =
      parseResult.parsed;
    if (
      !resourceType ||
      !resourceId ||
      startTime === null ||
      endTime === null
    ) {
      return NextResponse.json(
        {
          ok: false,
          parse: parseResult,
          error: "Incomplete disruption data returned. Please clarify.",
          proposal: null,
          optionId: null,
        },
        { status: 400 }
      );
    }

    const resourceName =
      resourceType === "faculty"
        ? catalog.faculty.find((f) => f.id === resourceId)?.name ?? resourceId
        : catalog.rooms.find((r) => r.id === resourceId)?.name ?? resourceId;

    // Create inactive Disruption + ProposalBatch + ProposalOption atomically
    const { batch, option, proposal } = await prisma.$transaction(
      async (tx) => {
        const disruptionRow = await tx.disruption.create({
          data: {
            rawMessage: message,
            resourceType:
              resourceType === "faculty"
                ? ResourceType.FACULTY
                : ResourceType.ROOM,
            resourceId,
            resourceName,
            startTime,
            endTime,
            reason: reason ?? message,
            source:
              parseResult.source === "ai"
                ? ParseSource.AI
                : ParseSource.FALLBACK,
            providerLabel: parseResult.providerLabel,
            isActive: false,
            actorUserId: auth.session.user.id,
          },
        });

        const disruption = mapDisruption(disruptionRow);
        const generated = generateRescueProposal(
          catalog.lectures,
          catalog.activeDisruptions,
          disruption,
          {
            faculty: catalog.faculty,
            rooms: catalog.rooms,
            config: catalog.config,
          }
        );

        const changedCount = generated.changes.filter(
          (c) => c.outcome === "changed"
        ).length;
        const reasonSummary =
          generated.unresolvedLectureIds.length > 0
            ? `Best conflict-free plan (${changedCount} updated, ${generated.unresolvedLectureIds.length} unresolved).`
            : changedCount > 0
            ? `Minimal-change plan updating ${changedCount} lecture(s) with 0 conflicts.`
            : "No lectures affected by this disruption.";

        const createdBatch = await tx.proposalBatch.create({
          data: {
            disruptionId: disruption.id,
            baseConfigVersion: catalog.configVersion,
            options: {
              create: {
                rank: 1,
                score:
                  generated.unresolvedLectureIds.length * 100000 +
                  changedCount * 10,
                reasonSummary,
                proposedLecturesJson:
                  generated.proposedLectures as unknown as Prisma.InputJsonValue,
                changesJson:
                  generated.changes as unknown as Prisma.InputJsonValue,
                validationJson:
                  generated.validation as unknown as Prisma.InputJsonValue,
                unresolvedLectureIds: generated.unresolvedLectureIds,
                usedSecondaryDisplacement: generated.usedSecondaryDisplacement,
                secondaryRelocatedLectureIds:
                  generated.secondaryRelocatedLectureIds ?? [],
              },
            },
          },
          include: {
            disruption: true,
            options: { orderBy: { rank: "asc" } },
          },
        });

        const firstOption = createdBatch.options[0]!;
        return {
          batch: createdBatch,
          option: firstOption,
          proposal: {
            ...generated,
            id: firstOption.id,
          },
        };
      },
      { maxWait: 10000, timeout: 30000 }
    );

    return NextResponse.json(
      {
        ok: true,
        parse: parseResult,
        batchId: batch.id,
        optionId: option.id,
        baseConfigVersion: batch.baseConfigVersion,
        proposal,
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
