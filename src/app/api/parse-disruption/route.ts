import { NextResponse } from "next/server";
import {
  getAiProviderStatus,
  parseDisruptionMessage,
} from "@/lib/ai-adapter";

export async function GET() {
  return NextResponse.json(getAiProviderStatus());
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { message?: unknown };
    if (typeof body?.message !== "string") {
      return NextResponse.json(
        {
          ok: false,
          source: "fallback",
          providerLabel: "Input validator",
          error: "Request body must include a string 'message' field.",
          parsed: {
            resourceType: null,
            resourceId: null,
            startTime: null,
            endTime: null,
            needsClarification: true,
            clarificationQuestion:
              "Please describe which faculty member, classroom, or lab is unavailable and when.",
          },
          warnings: [],
        },
        { status: 400 }
      );
    }

    const result = await parseDisruptionMessage(body.message);
    return NextResponse.json(result, { status: 200 });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        source: "fallback",
        providerLabel: "Server API error",
        error: "Unable to parse request payload as JSON.",
        parsed: {
          resourceType: null,
          resourceId: null,
          startTime: null,
          endTime: null,
          needsClarification: false,
          clarificationQuestion: null,
        },
        warnings: [],
      },
      { status: 400 }
    );
  }
}
