import { NextResponse } from "next/server";
import { handleApiError, requireWriteAccess } from "@/lib/api-guard";
import { prisma } from "@/lib/db";
import { resetDemoToSeed } from "@/lib/reset-service";

/**
 * Coordinator Demo Reset: fully restores original seed resources & timetable
 * (removing any extra CSV-imported records) inside one transaction.
 */
export async function POST(request: Request) {
  const auth = await requireWriteAccess(request);
  if (!auth.ok) return auth.response;

  try {
    const result = await resetDemoToSeed(prisma, {
      actorUserId: auth.session.user.id,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}
