import { NextResponse } from "next/server";
import { z } from "zod";
import {
  formatZodError,
  handleApiError,
  parseJsonBody,
  requireWriteAccess,
} from "@/lib/api-guard";
import { prisma } from "@/lib/db";
import {
  MAX_CSV_FILE_BYTES,
  replaceTimetableFromImport,
  validateCsvImportFiles,
} from "@/lib/csv-import";

const csvImportRequestSchema = z.object({
  faculty: z.string(),
  rooms: z.string(),
  classes: z.string(),
  availability: z.string().default(""),
  lectures: z.string(),
});

export async function POST(request: Request) {
  const auth = await requireWriteAccess(request);
  if (!auth.ok) return auth.response;

  const body = await parseJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = csvImportRequestSchema.safeParse(body.data);
  if (!parsed.success) return formatZodError(parsed.error);

  for (const [key, content] of Object.entries(parsed.data)) {
    if (Buffer.byteLength(content, "utf8") > MAX_CSV_FILE_BYTES) {
      return NextResponse.json(
        {
          ok: false,
          errors: [
            {
              file: `${key}.csv`,
              row: 0,
              column: "file",
              message: `File exceeds the ${Math.round(MAX_CSV_FILE_BYTES / 1024)} KB size limit.`,
            },
          ],
        },
        { status: 413 }
      );
    }
  }

  // Always re-validate completely on the server before touching the database
  const result = validateCsvImportFiles(parsed.data);
  if (!result.valid || !result.bundle) {
    return NextResponse.json(
      {
        ok: false,
        error: "CSV validation failed. No database changes were made.",
        errors: result.errors,
        counts: result.counts,
      },
      { status: 400 }
    );
  }

  try {
    const applied = await replaceTimetableFromImport(prisma, result.bundle, {
      actorUserId: auth.session.user.id,
    });
    return NextResponse.json({
      ok: true,
      newConfigVersion: applied.newConfigVersion,
      counts: result.counts,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
