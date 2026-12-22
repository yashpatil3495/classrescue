import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-guard";
import { loadCatalogFromDb } from "@/lib/repo";
import { validateTimetable } from "@/lib/validator";

export async function GET() {
  try {
    const snapshot = await loadCatalogFromDb();
    const validation = validateTimetable(
      snapshot.lectures,
      snapshot.activeDisruptions,
      {
        faculty: snapshot.faculty,
        rooms: snapshot.rooms,
        config: snapshot.config,
      }
    );

    return NextResponse.json({
      ok: true,
      ...snapshot,
      validation,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
