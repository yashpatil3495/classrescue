import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-guard";
import { buildPublicTimetablePayload } from "@/lib/public-view";
import { loadCatalogFromDb } from "@/lib/repo";

/**
 * Public read-only student feed (no login required).
 * Exposes ONLY student-facing timetable, changes, and active notices.
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const className = searchParams.get("className");

    const snapshot = await loadCatalogFromDb();
    const payload = buildPublicTimetablePayload(
      {
        config: snapshot.config,
        faculty: snapshot.faculty,
        rooms: snapshot.rooms,
        lectures: snapshot.lectures,
        notices: snapshot.notices,
      },
      className
    );

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
