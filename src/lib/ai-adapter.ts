import type {
  Faculty,
  ParseDisruptionResponse,
  ParsedDisruptionPayload,
  Room,
  TimetableConfig,
} from "@/types/domain";
import {
  FACULTY_ROSTER,
  ROOM_INVENTORY,
  TIMETABLE_CONFIG,
} from "@/data/seed";
import {
  parseDisruptionRuleBased,
  validateParsedDisruption,
} from "@/lib/disruption-parser";

export interface ParseContext {
  faculty?: readonly Faculty[];
  rooms?: readonly Room[];
  config?: TimetableConfig;
}

type SupportedProvider = "openai-compatible" | "anthropic" | "gemini";

interface AiConfig {
  provider: SupportedProvider;
  apiKey: string;
  apiUrl: string;
  model: string;
  timeoutMs: number;
}

function readAiConfig(): AiConfig | null {
  const rawProvider = process.env.AI_PROVIDER?.trim().toLowerCase();
  const apiKey = process.env.AI_API_KEY?.trim();
  const apiUrl = process.env.AI_API_URL?.trim();
  const model = process.env.AI_MODEL?.trim();
  const timeoutMs = Number(process.env.AI_TIMEOUT_MS ?? "10000") || 10000;

  if (!rawProvider || !apiKey || !apiUrl || !model) {
    return null;
  }

  if (
    rawProvider !== "openai-compatible" &&
    rawProvider !== "anthropic" &&
    rawProvider !== "gemini"
  ) {
    return null;
  }

  return {
    provider: rawProvider,
    apiKey,
    apiUrl,
    model,
    timeoutMs,
  };
}

function buildSystemPrompt(context: ParseContext = {}): string {
  const faculty = context.faculty ?? FACULTY_ROSTER;
  const rooms = context.rooms ?? ROOM_INVENTORY;
  const config = context.config ?? TIMETABLE_CONFIG;

  const facultyList = faculty.map((f) => `${f.id} (${f.name})`).join(", ");
  const roomList = rooms.map((r) => `${r.id} (${r.name}, ${r.kind})`).join(", ");

  return [
    "You convert a college timetable coordinator's natural-language disruption note into STRICT JSON.",
    "Do NOT solve or validate the timetable. Only extract the disruption.",
    `Supported timetable window: ${config.dayStart} to ${config.dayEnd} in minutes since midnight.`,
    `Known faculty: ${facultyList}.`,
    `Known rooms/labs: ${roomList}.`,
    "Return ONLY valid JSON matching this schema:",
    JSON.stringify({
      resourceType: '"faculty" | "room" | null',
      resourceId: "string matching known id/name, or unknown raw string if user named an unknown resource, or null if omitted",
      startTime: "integer minutes since midnight (e.g. 600 for 10 AM, 660 for 11 AM, 720 for 12 PM, 780 for 1 PM) or null",
      endTime: "integer minutes since midnight or null",
      needsClarification: "boolean",
      clarificationQuestion: "string or null",
      reason: "short summary string or null",
    }),
    "Rules:",
    `- "after 11" / "post 11" / "from 11" => startTime: 660, endTime: ${config.dayEnd}.`,
    `- "today" / "all day" / "absent" / "down today" => startTime: ${config.dayStart}, endTime: ${config.dayEnd}.`,
    "- If the message is ambiguous about which resource or what time window, set needsClarification: true and write a concise clarificationQuestion.",
    "- If the user explicitly names an unknown teacher or room not in the list above, put that exact name in resourceId and set needsClarification: false so our server validator can reject it.",
  ].join("\n");
}

function extractJsonObject(text: string): unknown {
  const cleaned = text.trim();
  // Strip optional markdown code fences
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch?.[1]?.trim() ?? cleaned;
  return JSON.parse(candidate);
}

function coerceParsedPayload(raw: unknown): ParsedDisruptionPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;

  const resourceType =
    obj.resourceType === "faculty" || obj.resourceType === "room"
      ? obj.resourceType
      : null;
  const resourceId =
    typeof obj.resourceId === "string" && obj.resourceId.trim().length > 0
      ? obj.resourceId.trim()
      : null;
  const startTime =
    typeof obj.startTime === "number" && Number.isFinite(obj.startTime)
      ? Math.round(obj.startTime)
      : null;
  const endTime =
    typeof obj.endTime === "number" && Number.isFinite(obj.endTime)
      ? Math.round(obj.endTime)
      : null;
  const needsClarification = Boolean(obj.needsClarification);
  const clarificationQuestion =
    typeof obj.clarificationQuestion === "string" &&
    obj.clarificationQuestion.trim().length > 0
      ? obj.clarificationQuestion.trim()
      : null;
  const reason =
    typeof obj.reason === "string" && obj.reason.trim().length > 0
      ? obj.reason.trim()
      : null;

  return {
    resourceType,
    resourceId,
    startTime,
    endTime,
    needsClarification,
    clarificationQuestion,
    reason,
  };
}

async function callConfiguredAiProvider(
  config: AiConfig,
  message: string,
  context: ParseContext = {}
): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
  const systemPrompt = buildSystemPrompt(context);

  try {
    if (config.provider === "openai-compatible") {
      const res = await fetch(config.apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: message },
          ],
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`AI endpoint returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error("Empty response content from AI endpoint");
      return content;
    }

    if (config.provider === "anthropic") {
      const res = await fetch(config.apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": config.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: 400,
          temperature: 0,
          system: systemPrompt,
          messages: [{ role: "user", content: message }],
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`Anthropic endpoint returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      const text = data.content?.find((b) => b.type === "text")?.text;
      if (!text) throw new Error("Empty text content from Anthropic endpoint");
      return text;
    }

    // Gemini generateContent API — send API key via header instead of URL query string
    const res = await fetch(config.apiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": config.apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: message }] }],
        generationConfig: {
          temperature: 0,
          responseMimeType: "application/json",
        },
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`Gemini endpoint returned HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error("Empty text content from Gemini endpoint");
    return text;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Parses a natural language disruption message via the configured server-side AI provider,
 * falling back transparently to the deterministic rule-based parser if unconfigured or failing.
 * Never exposes credentials and never disguises fallback output as an AI response.
 */
export async function parseDisruptionMessage(
  message: string,
  context: ParseContext = {}
): Promise<ParseDisruptionResponse> {
  const aiConfig = readAiConfig();

  if (!aiConfig) {
    return parseDisruptionRuleBased(
      message,
      "External AI provider is not configured (missing AI_PROVIDER, AI_API_KEY, AI_API_URL, or AI_MODEL). Used deterministic rule-based fallback parser.",
      context
    );
  }

  try {
    const rawContent = await callConfiguredAiProvider(
      aiConfig,
      message,
      context
    );
    const json = extractJsonObject(rawContent);
    const payload = coerceParsedPayload(json);

    if (!payload) {
      return parseDisruptionRuleBased(
        message,
        "Configured AI provider returned an invalid JSON structure. Fell back to rule-based parser.",
        context
      );
    }

    const validated = validateParsedDisruption(payload, context);
    return {
      ok: validated.ok,
      source: "ai",
      providerLabel: `${aiConfig.provider} (${aiConfig.model})`,
      error: validated.error,
      parsed: validated.normalized,
      warnings: validated.warnings,
    };
  } catch (err) {
    const reason =
      err instanceof Error ? err.message : "Unknown AI provider error";
    return parseDisruptionRuleBased(
      message,
      `AI provider request failed (${reason}). Fell back to rule-based parser.`,
      context
    );
  }
}

export function getAiProviderStatus(): {
  configured: boolean;
  mode: "ai" | "fallback";
  providerLabel: string;
} {
  const aiConfig = readAiConfig();
  if (!aiConfig) {
    return {
      configured: false,
      mode: "fallback",
      providerLabel: "Rule-based fallback parser",
    };
  }
  return {
    configured: true,
    mode: "ai",
    providerLabel: "Configured AI provider",
  };
}
