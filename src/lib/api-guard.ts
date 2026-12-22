import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import type { ZodError } from "zod";
import {
  requireCoordinator,
  requireCoordinatorWrite,
  type CoordinatorGuardResult,
} from "@/lib/auth";

/**
 * Guards every write API route (POST / PATCH / DELETE):
 * Requires same-origin request + verified Neon Auth email in COORDINATOR_EMAILS.
 */
export async function requireWriteAccess(
  request: Request
): Promise<CoordinatorGuardResult> {
  return requireCoordinatorWrite(request);
}

/**
 * Guards private coordinator read routes (GET history, proposals, disruptions):
 * Requires verified Neon Auth email in COORDINATOR_EMAILS.
 */
export async function requireReadAccess(
  request: Request
): Promise<CoordinatorGuardResult> {
  return requireCoordinator(request);
}

export async function parseJsonBody(
  request: Request
): Promise<{ ok: true; data: unknown } | { ok: false; response: NextResponse }> {
  try {
    const data: unknown = await request.json();
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Invalid JSON request body." },
        { status: 400 }
      ),
    };
  }
}

export function formatZodError(error: ZodError): NextResponse {
  const issues = error.issues.map((i) => ({
    path: i.path.join(".") || "body",
    message: i.message,
  }));
  return NextResponse.json(
    {
      ok: false,
      error: "Validation failed.",
      issues,
    },
    { status: 400 }
  );
}

/**
 * Maps Prisma errors to clean HTTP responses without leaking SQL,
 * stack traces, or database connection details.
 */
export function handleApiError(err: unknown): NextResponse {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    switch (err.code) {
      case "P2002":
        return NextResponse.json(
          { ok: false, error: "A record with this unique value already exists." },
          { status: 409 }
        );
      case "P2003":
        return NextResponse.json(
          {
            ok: false,
            error:
              "Operation blocked by a related record reference (foreign key constraint).",
          },
          { status: 409 }
        );
      case "P2025":
        return NextResponse.json(
          { ok: false, error: "Requested record was not found." },
          { status: 404 }
        );
      default:
        return NextResponse.json(
          { ok: false, error: `Database request failed (${err.code}).` },
          { status: 400 }
        );
    }
  }

  if (err instanceof Prisma.PrismaClientValidationError) {
    return NextResponse.json(
      { ok: false, error: "Invalid database query parameters." },
      { status: 400 }
    );
  }

  return NextResponse.json(
    { ok: false, error: "Unexpected server error." },
    { status: 500 }
  );
}
