import type {
  Faculty,
  ParseDisruptionResponse,
  ParsedDisruptionPayload,
  ResourceType,
  Room,
  TimetableConfig,
} from "@/types/domain";
import {
  FACULTY_ROSTER,
  ROOM_INVENTORY,
  TIMETABLE_CONFIG,
} from "@/data/seed";
import { formatTimeRange } from "@/lib/time";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeText(text: string): string {
  return text.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
}

/**
 * Converts a parsed hour/minute token with optional am/pm into minutes since midnight.
 * For bare hours without am/pm inside a college morning/midday schedule:
 * 7–11 => AM, 12 => PM, 1–6 => PM.
 */
function toMinutes(hour: number, minute: number, meridiem?: string): number | null {
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  let h = hour;
  const m = meridiem?.toLowerCase();
  if (m === "am") {
    if (h === 12) h = 0;
  } else if (m === "pm") {
    if (h < 12) h += 12;
  } else {
    if (h >= 1 && h <= 6) h += 12;
  }
  return h * 60 + minute;
}

interface MatchedResource {
  type: ResourceType;
  id: string;
  name: string;
}

function findMentionedResources(
  normalizedInput: string,
  facultyList: readonly Faculty[],
  roomList: readonly Room[]
): MatchedResource[] {
  const matches: MatchedResource[] = [];
  const seen = new Set<string>();

  for (const f of facultyList) {
    const matched = f.aliases.some((alias) => {
      const re = new RegExp(`\\b${escapeRegExp(alias)}\\b`, "i");
      return re.test(normalizedInput);
    });
    if (matched && !seen.has(`faculty:${f.id}`)) {
      seen.add(`faculty:${f.id}`);
      matches.push({ type: "faculty", id: f.id, name: f.name });
    }
  }

  for (const r of roomList) {
    const matched = r.aliases.some((alias) => {
      const re = new RegExp(`\\b${escapeRegExp(alias)}\\b`, "i");
      return re.test(normalizedInput);
    });
    if (matched && !seen.has(`room:${r.id}`)) {
      seen.add(`room:${r.id}`);
      matches.push({ type: "room", id: r.id, name: r.name });
    }
  }

  return matches;
}

/**
 * Detects explicit mentions of unknown people or rooms (e.g. "Sharma sir", "Room 404", "Lab 3")
 * so we reject unknown resources instead of treating them as merely ambiguous.
 */
function detectUnknownResourceMention(normalizedInput: string): string | null {
  const labMatch = normalizedInput.match(/\b(?:computer\s+)?lab\s*(\d+)\b/i);
  if (labMatch?.[1]) {
    return `Lab ${labMatch[1]}`;
  }

  const roomMatch = normalizedInput.match(/\b(?:room|classroom|rm)\s*(\d+[a-z]?)\b/i);
  if (roomMatch?.[1]) {
    return `Room ${roomMatch[1].toUpperCase()}`;
  }

  const profBefore = normalizedInput.match(/\bprof(?:essor)?\.?\s+([a-z]{2,20})\b/i);
  if (profBefore?.[1]) {
    const name = profBefore[1];
    return `Prof. ${name.charAt(0).toUpperCase()}${name.slice(1)}`;
  }

  const honorificAfter = normalizedInput.match(/\b([a-z]{2,20})\s+(?:sir|ma'am|madam|mam)\b/i);
  if (honorificAfter?.[1]) {
    const name = honorificAfter[1];
    if (!["the", "my", "our", "one", "a", "this", "that"].includes(name.toLowerCase())) {
      return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
    }
  }

  return null;
}

interface ParsedTimeResult {
  startTime: number | null;
  endTime: number | null;
  ambiguous: boolean;
  reason?: string;
}

function parseTimeWindow(
  normalizedInput: string,
  config: TimetableConfig
): ParsedTimeResult {
  const timeToken = `(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?`;

  // 1. Range:
  //    - "between 11 and 1" (requires explicit "between" before using "and")
  //    - "from 11 to 12", "11-12", "11–1", "11:00 am - 12:00 pm" (with word boundaries
  //      so tail digits of room numbers like "Room 302-1" never match as "02-1")
  const betweenRangeRe = new RegExp(
    `\\bbetween\\s+${timeToken}\\s+and\\s+${timeToken}\\b`,
    "i"
  );
  const dashOrToRangeRe = new RegExp(
    `(?:\\bfrom\\s+)?\\b${timeToken}\\s*(?:to|until|till|-|–|—)\\s*${timeToken}\\b`,
    "i"
  );
  const rangeMatch =
    normalizedInput.match(betweenRangeRe) ??
    normalizedInput.match(dashOrToRangeRe);
  if (rangeMatch) {
    const start = toMinutes(
      Number(rangeMatch[1]),
      Number(rangeMatch[2] ?? "0"),
      rangeMatch[3]
    );
    const end = toMinutes(
      Number(rangeMatch[4]),
      Number(rangeMatch[5] ?? "0"),
      rangeMatch[6]
    );
    if (start !== null && end !== null) {
      return { startTime: start, endTime: end, ambiguous: false };
    }
  }

  // 2. "after 11", "post 11", "from 11", "starting 11", "onwards from 11", "at 11 onwards", "leaves at 11"
  const afterRe = new RegExp(
    `\\b(?:after|post|from|starting(?:\\s+at)?|since|leave(?:s|ing)?\\s+at)\\s+${timeToken}\\b|\\b${timeToken}\\s+onwards\\b`,
    "i"
  );
  const afterMatch = normalizedInput.match(afterRe);
  if (afterMatch) {
    const hStr = afterMatch[1] ?? afterMatch[4];
    const mStr = afterMatch[2] ?? afterMatch[5] ?? "0";
    const mer = afterMatch[3] ?? afterMatch[6];
    const start = toMinutes(Number(hStr), Number(mStr), mer);
    if (start !== null) {
      return {
        startTime: start,
        endTime: config.dayEnd,
        ambiguous: false,
      };
    }
  }

  // 3. "before 12", "until 11", "till 11", "up to 12", "upto 12"
  const beforeRe = new RegExp(
    `\\b(?:before|until|till|up\\s*to|upto)\\s+${timeToken}\\b`,
    "i"
  );
  const beforeMatch = normalizedInput.match(beforeRe);
  if (beforeMatch) {
    const end = toMinutes(
      Number(beforeMatch[1]),
      Number(beforeMatch[2] ?? "0"),
      beforeMatch[3]
    );
    if (end !== null) {
      return {
        startTime: config.dayStart,
        endTime: end,
        ambiguous: false,
      };
    }
  }

  // 4. Vague time modifiers MUST trigger clarification
  const vaguePhrases = [
    "later",
    "for a bit",
    "for some time",
    "shortly",
    "sometime",
    "soon",
    "half day",
    "morning",
    "afternoon",
    "maybe",
    "might be late",
    "running late",
    "is late",
    "be late",
    "delayed",
  ];
  if (vaguePhrases.some((p) => normalizedInput.includes(p))) {
    return {
      startTime: null,
      endTime: null,
      ambiguous: true,
      reason: "The time window is ambiguous.",
    };
  }

  // 5. Explicit full-day unavailability phrases
  const fullDayPhrases = [
    "today",
    "all day",
    "full day",
    "whole day",
    "entire day",
    "absent",
    "on leave",
    "down",
    "broken",
    "out of order",
    "under maintenance",
    "maintenance",
    "not available",
    "unavailable",
    "won't be there",
    "will not be there",
    "won't be available",
    "will not be available",
    "won't come",
    "will not come",
    "not coming",
    "not working",
    "closed",
    "cancelled",
    "canceled",
  ];
  if (fullDayPhrases.some((p) => normalizedInput.includes(p))) {
    return {
      startTime: config.dayStart,
      endTime: config.dayEnd,
      ambiguous: false,
    };
  }

  return {
    startTime: null,
    endTime: null,
    ambiguous: true,
    reason: "Could not determine the unavailability time window.",
  };
}

/**
 * Validates any structured disruption payload (from AI API or fallback parser)
 * against known faculty, known rooms, and valid timetable window bounds.
 */
export function validateParsedDisruption(
  payload: ParsedDisruptionPayload,
  context: {
    faculty?: readonly Faculty[];
    rooms?: readonly Room[];
    config?: TimetableConfig;
  } = {}
): {
  ok: boolean;
  error?: string;
  warnings: string[];
  normalized: ParsedDisruptionPayload;
} {
  const facultyList = context.faculty ?? FACULTY_ROSTER;
  const roomList = context.rooms ?? ROOM_INVENTORY;
  const config = context.config ?? TIMETABLE_CONFIG;
  const warnings: string[] = [];

  if (payload.needsClarification) {
    return {
      ok: true,
      warnings,
      normalized: {
        ...payload,
        clarificationQuestion:
          payload.clarificationQuestion?.trim() ||
          "Please specify which faculty member or room is affected and the exact time window (between 10:00 AM and 1:00 PM).",
      },
    };
  }

  if (!payload.resourceType || !payload.resourceId) {
    return {
      ok: true,
      warnings,
      normalized: {
        resourceType: null,
        resourceId: null,
        startTime: payload.startTime,
        endTime: payload.endTime,
        needsClarification: true,
        clarificationQuestion:
          "Which faculty member, classroom, or lab is unavailable?",
        reason: payload.reason ?? null,
      },
    };
  }

  // Validate against known resources (never accept unknown IDs)
  let resolvedId: string | null = null;
  if (payload.resourceType === "faculty") {
    const rawId = payload.resourceId.trim().toLowerCase();
    const match = facultyList.find(
      (f) =>
        f.id.toLowerCase() === rawId ||
        f.name.toLowerCase() === rawId ||
        f.aliases.some((a) => a.toLowerCase() === rawId)
    );
    if (!match) {
      return {
        ok: false,
        error: `Unknown faculty "${payload.resourceId}". Known faculty: ${facultyList.map((f) => f.name).join(", ")}.`,
        warnings,
        normalized: payload,
      };
    }
    resolvedId = match.id;
  } else if (payload.resourceType === "room") {
    const rawId = payload.resourceId.trim().toLowerCase();
    const match = roomList.find(
      (r) =>
        r.id.toLowerCase() === rawId ||
        r.name.toLowerCase() === rawId ||
        r.aliases.some((a) => a.toLowerCase() === rawId)
    );
    if (!match) {
      return {
        ok: false,
        error: `Unknown room or lab "${payload.resourceId}". Known rooms/labs: ${roomList.map((r) => r.name).join(", ")}.`,
        warnings,
        normalized: payload,
      };
    }
    resolvedId = match.id;
  } else {
    return {
      ok: false,
      error: `Invalid resource type "${String(payload.resourceType)}". Expected "faculty" or "room".`,
      warnings,
      normalized: payload,
    };
  }

  if (
    payload.startTime === null ||
    payload.endTime === null ||
    !Number.isFinite(payload.startTime) ||
    !Number.isFinite(payload.endTime)
  ) {
    return {
      ok: true,
      warnings,
      normalized: {
        resourceType: payload.resourceType,
        resourceId: resolvedId,
        startTime: null,
        endTime: null,
        needsClarification: true,
        clarificationQuestion:
          "During what time window is this resource unavailable? (Supported window: 10:00 AM–1:00 PM.)",
        reason: payload.reason ?? null,
      },
    };
  }

  if (payload.startTime >= payload.endTime) {
    return {
      ok: false,
      error: `Invalid time range: end time must be after start time (${formatTimeRange(payload.startTime, payload.endTime)}).`,
      warnings,
      normalized: payload,
    };
  }

  // Clamp to supported timetable window if partially overlapping, or reject if completely outside
  if (
    payload.endTime <= config.dayStart ||
    payload.startTime >= config.dayEnd
  ) {
    return {
      ok: false,
      error: `Time range ${formatTimeRange(payload.startTime, payload.endTime)} is outside the supported timetable window (${formatTimeRange(config.dayStart, config.dayEnd)}).`,
      warnings,
      normalized: payload,
    };
  }

  let startTime = payload.startTime;
  let endTime = payload.endTime;
  if (startTime < config.dayStart) {
    warnings.push(
      `Start time clamped to timetable start (${formatTimeRange(config.dayStart, endTime)}).`
    );
    startTime = config.dayStart;
  }
  if (endTime > config.dayEnd) {
    warnings.push(
      `End time clamped to timetable end (${formatTimeRange(startTime, config.dayEnd)}).`
    );
    endTime = config.dayEnd;
  }

  return {
    ok: true,
    warnings,
    normalized: {
      resourceType: payload.resourceType,
      resourceId: resolvedId,
      startTime,
      endTime,
      needsClarification: false,
      clarificationQuestion: null,
      reason: payload.reason ?? null,
    },
  };
}

/**
 * Deterministic rule-based fallback parser for natural language disruptions.
 * Always transparently identified as source: "fallback".
 */
export function parseDisruptionRuleBased(
  message: string,
  fallbackReason?: string,
  context: {
    faculty?: readonly Faculty[];
    rooms?: readonly Room[];
    config?: TimetableConfig;
  } = {}
): ParseDisruptionResponse {
  const facultyList = context.faculty ?? FACULTY_ROSTER;
  const roomList = context.rooms ?? ROOM_INVENTORY;
  const config = context.config ?? TIMETABLE_CONFIG;

  const trimmed = message.trim();
  const baseMeta = {
    source: "fallback" as const,
    providerLabel: "Rule-based fallback parser",
    fallbackReason:
      fallbackReason ??
      "No external AI provider is configured on the server; using the transparent rule-based fallback parser.",
  };

  if (!trimmed) {
    return {
      ok: false,
      ...baseMeta,
      error: "Please enter a disruption message.",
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
    };
  }

  const normalized = normalizeText(trimmed);
  const matchedResources = findMentionedResources(
    normalized,
    facultyList,
    roomList
  );

  // Ambiguous: multiple distinct known resources mentioned in a single message
  if (matchedResources.length > 1) {
    return {
      ok: true,
      ...baseMeta,
      parsed: {
        resourceType: null,
        resourceId: null,
        startTime: null,
        endTime: null,
        needsClarification: true,
        clarificationQuestion: `Multiple resources were mentioned (${matchedResources.map((m) => m.name).join(", ")}). Please report one resource disruption at a time so each fix is tracked cleanly.`,
      },
      warnings: [],
    };
  }

  // Zero known resources matched: distinguish unknown resource vs ambiguous phrasing
  if (matchedResources.length === 0) {
    const unknownMention = detectUnknownResourceMention(normalized);
    if (unknownMention) {
      const knownFaculty = facultyList.map((f) => f.name).join(", ");
      const knownRooms = roomList.map((r) => r.name).join(", ");
      return {
        ok: false,
        ...baseMeta,
        error: `Unknown resource "${unknownMention}". Known faculty: ${knownFaculty}. Known rooms/labs: ${knownRooms}.`,
        parsed: {
          resourceType: null,
          resourceId: null,
          startTime: null,
          endTime: null,
          needsClarification: false,
          clarificationQuestion: null,
        },
        warnings: [],
      };
    }

    // Generic lab / room / faculty reference without identifier
    if (/\blab\b/i.test(normalized)) {
      return {
        ok: true,
        ...baseMeta,
        parsed: {
          resourceType: "room",
          resourceId: null,
          startTime: null,
          endTime: null,
          needsClarification: true,
          clarificationQuestion:
            "Which lab is affected (Lab 1 or Lab 2), and during what time window?",
        },
        warnings: [],
      };
    }
    if (/\b(room|classroom)\b/i.test(normalized)) {
      return {
        ok: true,
        ...baseMeta,
        parsed: {
          resourceType: "room",
          resourceId: null,
          startTime: null,
          endTime: null,
          needsClarification: true,
          clarificationQuestion:
            "Which classroom is affected (301, 302, or 303), and during what time window?",
        },
        warnings: [],
      };
    }

    return {
      ok: true,
      ...baseMeta,
      parsed: {
        resourceType: null,
        resourceId: null,
        startTime: null,
        endTime: null,
        needsClarification: true,
        clarificationQuestion: `Which faculty member (${facultyList.map((f) => f.name).join(", ")}) or room/lab (${roomList.map((r) => r.name).join(", ")}) is affected, and during what time window?`,
      },
      warnings: [],
    };
  }

  const target = matchedResources[0]!;
  const timeRes = parseTimeWindow(normalized, config);

  if (timeRes.ambiguous) {
    return {
      ok: true,
      ...baseMeta,
      parsed: {
        resourceType: target.type,
        resourceId: target.id,
        startTime: null,
        endTime: null,
        needsClarification: true,
        clarificationQuestion: `Please specify the exact time window when ${target.name} is unavailable (e.g., "after 11", "from 11 to 12", or "all day").`,
      },
      warnings: [],
    };
  }

  // Validate normalized output using the exact same validator used for AI responses
  const validated = validateParsedDisruption(
    {
      resourceType: target.type,
      resourceId: target.id,
      startTime: timeRes.startTime,
      endTime: timeRes.endTime,
      needsClarification: false,
      clarificationQuestion: null,
      reason: trimmed,
    },
    { faculty: facultyList, rooms: roomList, config }
  );

  return {
    ok: validated.ok,
    ...baseMeta,
    error: validated.error,
    parsed: validated.normalized,
    warnings: validated.warnings,
  };
}
