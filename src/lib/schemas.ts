import { z } from "zod";

const slugSchema = z
  .string()
  .trim()
  .min(1, "Identifier is required.")
  .max(64, "Identifier must be 64 characters or fewer.")
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/,
    "Identifier may only contain letters, numbers, hyphens, and underscores."
  );

export const timeWindowSchema = z
  .object({
    startTime: z.number().int().min(0).max(1439),
    endTime: z.number().int().min(1).max(1440),
  })
  .refine((w) => w.endTime > w.startTime, {
    message: "endTime must be strictly greater than startTime.",
    path: ["endTime"],
  });

export const facultyCreateSchema = z.object({
  id: slugSchema.optional(),
  slug: slugSchema.optional(),
  name: z.string().trim().min(1, "Faculty name is required.").max(80),
  aliases: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  qualifiedSubjects: z
    .array(z.string().trim().min(1).max(80))
    .max(50)
    .optional(),
  isOriginallyScheduled: z.boolean().optional(),
  availabilityWindows: z.array(timeWindowSchema).max(20).optional(),
});

export const facultyUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    aliases: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
    qualifiedSubjects: z
      .array(z.string().trim().min(1).max(80))
      .max(50)
      .optional(),
    isOriginallyScheduled: z.boolean().optional(),
    availabilityWindows: z.array(timeWindowSchema).max(20).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update.",
  });

export const roomCreateSchema = z.object({
  id: slugSchema.optional(),
  slug: slugSchema.optional(),
  name: z.string().trim().min(1, "Room name is required.").max(60),
  kind: z.enum(["classroom", "lab"]),
  aliases: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  isOriginallyScheduled: z.boolean().optional(),
  availabilityWindows: z.array(timeWindowSchema).max(20).optional(),
});

export const roomUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    kind: z.enum(["classroom", "lab"]).optional(),
    aliases: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
    isOriginallyScheduled: z.boolean().optional(),
    availabilityWindows: z.array(timeWindowSchema).max(20).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update.",
  });

export const classCreateSchema = z.object({
  id: slugSchema.optional(),
  name: z.string().trim().min(1, "Class name is required.").max(40),
});

export const lectureCreateSchema = z
  .object({
    id: slugSchema.optional(),
    className: z.string().trim().min(1, "Class name is required.").max(40),
    subject: z.string().trim().min(1, "Subject is required.").max(100),
    requiresLab: z.boolean().default(false),
    startTime: z.number().int().min(0).max(1439),
    endTime: z.number().int().min(1).max(1440),
    facultyId: z.string().trim().min(1, "facultyId is required.").max(64),
    roomId: z.string().trim().min(1, "roomId is required.").max(64),
    status: z.enum(["unchanged", "changed", "unresolved"]).optional(),
  })
  .refine((l) => l.endTime > l.startTime, {
    message: "endTime must be strictly greater than startTime.",
    path: ["endTime"],
  });

export const lectureUpdateSchema = z
  .object({
    subject: z.string().trim().min(1).max(100).optional(),
    requiresLab: z.boolean().optional(),
    startTime: z.number().int().min(0).max(1439).optional(),
    endTime: z.number().int().min(1).max(1440).optional(),
    facultyId: z.string().trim().min(1).max(64).optional(),
    roomId: z.string().trim().min(1).max(64).optional(),
    status: z.enum(["unchanged", "changed", "unresolved"]).optional(),
    lastChangeReason: z.string().trim().max(500).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update.",
  })
  .refine(
    (data) =>
      data.startTime === undefined ||
      data.endTime === undefined ||
      data.endTime > data.startTime,
    {
      message: "endTime must be strictly greater than startTime.",
      path: ["endTime"],
    }
  );

export const disruptionCreateSchema = z
  .object({
    rawMessage: z.string().trim().min(1).max(500),
    resourceType: z.enum(["faculty", "room"]),
    resourceId: z.string().trim().min(1).max(64),
    startTime: z.number().int().min(0).max(1439),
    endTime: z.number().int().min(1).max(1440),
    reason: z.string().trim().max(500).optional(),
    source: z.enum(["ai", "fallback"]).default("fallback"),
    providerLabel: z.string().trim().min(1).max(120).default("Manual / fallback"),
  })
  .refine((d) => d.endTime > d.startTime, {
    message: "endTime must be strictly greater than startTime.",
    path: ["endTime"],
  });

export const disruptionUpdateSchema = z.object({
  isActive: z.boolean(),
});

export const proposalCreateSchema = z.object({
  disruptionId: z.string().trim().min(1).max(64),
});

export const noticeCreateSchema = z.object({
  disruptionId: z.string().trim().min(1).max(64),
  lectureId: z.string().trim().min(1).max(64),
  className: z.string().trim().min(1).max(40),
  subject: z.string().trim().min(1).max(100),
  status: z.enum([
    "rescheduled",
    "substitute",
    "room_changed",
    "updated",
    "unresolved",
  ]),
  originalTimeRange: z.string().trim().min(1).max(80),
  updatedTimeRange: z.string().trim().max(80).nullable().optional(),
  originalFaculty: z.string().trim().min(1).max(80),
  updatedFaculty: z.string().trim().max(80).nullable().optional(),
  originalRoom: z.string().trim().min(1).max(60),
  updatedRoom: z.string().trim().max(60).nullable().optional(),
  summaryText: z.string().trim().min(1).max(500),
  copyText: z.string().trim().min(1).max(1500),
});

export const historyCreateSchema = z.object({
  type: z.enum([
    "disruption_applied",
    "disruption_undone",
    "timetable_imported",
    "demo_reset",
  ]),
  disruptionId: z.string().trim().min(1).max(64).nullable().optional(),
  proposalOptionId: z.string().trim().min(1).max(64).nullable().optional(),
  rawMessage: z.string().trim().max(500).nullable().optional(),
  resourceSummary: z.string().trim().max(200).nullable().optional(),
  timeRange: z.string().trim().max(80).nullable().optional(),
  parseSource: z.enum(["ai", "fallback"]).nullable().optional(),
  providerLabel: z.string().trim().max(120).nullable().optional(),
  affectedCount: z.number().int().min(0).default(0),
  resolvedCount: z.number().int().min(0).default(0),
  unresolvedCount: z.number().int().min(0).default(0),
  changesSummary: z.array(z.string().trim().max(600)).max(100).default([]),
  validationPassed: z.boolean().default(true),
});

export const parseDisruptionRequestSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Please enter a disruption message.")
    .max(500, "Disruption message must be 500 characters or fewer."),
});

export function toSlug(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || `item-${Date.now().toString(36)}`;
}
