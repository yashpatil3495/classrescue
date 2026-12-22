import { NextResponse } from "next/server";
import { handleApiError, requireWriteAccess } from "@/lib/api-guard";
import { ApplyHttpError, applyProposalOption } from "@/lib/apply-service";
import { prisma } from "@/lib/db";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Atomically applies a persisted ProposalOption (where [id] is the ProposalOption.id).
 * Refused with 403 in production until coordinator login is wired in Step 4.
 */
export async function POST(request: Request, context: RouteContext) {
  const auth = await requireWriteAccess(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!id || id.length > 64) {
    return NextResponse.json(
      { ok: false, error: "Invalid proposal option ID." },
      { status: 400 }
    );
  }

  try {
    const result = await applyProposalOption(prisma, id, {
      actorUserId: auth.session.user.id,
    });
    return NextResponse.json({ ok: true, data: result }, { status: 200 });
  } catch (err) {
    if (err instanceof ApplyHttpError) {
      return NextResponse.json(
        { ok: false, error: err.message, details: err.details },
        { status: err.status }
      );
    }
    return handleApiError(err);
  }
}
