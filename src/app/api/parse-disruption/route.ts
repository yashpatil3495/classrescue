import { NextResponse } from "next/server";
import {
  getAiProviderStatus,
  parseDisruptionMessage,
} from "@/lib/ai-adapter";
import {
  formatZodError,
  parseJsonBody,
  requireWriteAccess,
} from "@/lib/api-guard";
import { loadCatalogFromDb } from "@/lib/repo";
import { parseDisruptionRequestSchema } from "@/lib/schemas";

export async function GET() {
  return NextResponse.json(getAiProviderStatus());
}

export async function POST(request: Request) {
  const auth = await requireWriteAccess(request);
  if (!auth.ok) return auth.response;

  const body = await parseJsonBody(request);
  if (!body.ok) return body.response;

  const parsedInput = parseDisruptionRequestSchema.safeParse(body.data);
  if (!parsedInput.success) {
    return formatZodError(parsedInput.error);
  }

  try {
    const catalog = await loadCatalogFromDb();
    const result = await parseDisruptionMessage(parsedInput.data.message, {
      faculty: catalog.faculty,
      rooms: catalog.rooms,
      config: catalog.config,
    });
    return NextResponse.json(result, { status: 200 });
  } catch {
    // If DB is temporarily unreachable, fall back safely to default parser context
    const result = await parseDisruptionMessage(parsedInput.data.message);
    return NextResponse.json(result, { status: 200 });
  }
}
