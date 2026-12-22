import { NextResponse } from "next/server";
import { z } from "zod";
import {
  formatZodError,
  parseJsonBody,
  requireWriteAccess,
} from "@/lib/api-guard";
import {
  MAX_CSV_FILE_BYTES,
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

  // Quick pre-check for HTTP 413 on oversized payloads
  for (const [key, content] of Object.entries(parsed.data)) {
    if (Buffer.byteLength(content, "utf8") > MAX_CSV_FILE_BYTES) {
      return NextResponse.json(
        {
          ok: false,
          valid: false,
          errors: [
            {
              file: `${key}.csv`,
              row: 0,
              column: "file",
              message: `File exceeds the ${Math.round(MAX_CSV_FILE_BYTES / 1024)} KB size limit.`,
            },
          ],
          preview: null,
          counts: null,
        },
        { status: 413 }
      );
    }
  }

  const result = validateCsvImportFiles(parsed.data);
  return NextResponse.json(
    {
      ok: result.valid,
      valid: result.valid,
      errors: result.errors,
      counts: result.counts,
      validation: result.validation,
      preview: result.bundle,
    },
    { status: result.valid ? 200 : 400 }
  );
}
