import { parse } from "csv-parse/sync";
import {
  HistoryEventType,
  LectureStatus,
  Prisma,
  ResourceType,
  RoomKind,
  type PrismaClient,
} from "@prisma/client";
import type {
  Faculty,
  Lecture,
  Room,
  TimeWindow,
  TimetableConfig,
  ValidationResult,
} from "@/types/domain";
import { validateTimetable } from "@/lib/validator";
import { toSlug } from "@/lib/schemas";

export const MAX_CSV_FILE_BYTES = 512 * 1024; // 512 KB per CSV file
export const MAX_CSV_ROWS_PER_FILE = 500; // 500 data rows per CSV file

export type CsvFileKey =
  | "faculty"
  | "rooms"
  | "classes"
  | "availability"
  | "lectures";

export const CSV_FILE_NAMES: Record<CsvFileKey, string> = {
  faculty: "faculty.csv",
  rooms: "rooms.csv",
  classes: "classes.csv",
  availability: "availability.csv",
  lectures: "lectures.csv",
};

export interface CsvFilesPayload {
  faculty: string;
  rooms: string;
  classes: string;
  availability: string;
  lectures: string;
}

export interface CsvImportError {
  file: string;
  row: number;
  column: string;
  message: string;
}

export interface ParsedStudentClass {
  id: string;
  name: string;
}

export interface ParsedImportBundle {
  config: TimetableConfig;
  faculty: Faculty[];
  rooms: Room[];
  classes: ParsedStudentClass[];
  availabilityCount: number;
  lectures: Lecture[];
}

export interface CsvImportValidationResult {
  valid: boolean;
  errors: CsvImportError[];
  bundle: ParsedImportBundle | null;
  validation: ValidationResult | null;
  counts: {
    faculty: number;
    rooms: number;
    classes: number;
    availability: number;
    lectures: number;
  };
}

const SLUG_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

const REQUIRED_HEADERS: Record<CsvFileKey, readonly string[]> = {
  faculty: ["id", "name"],
  rooms: ["id", "name", "kind"],
  classes: ["id", "name"],
  availability: ["resource_type", "resource_id", "start_time", "end_time"],
  lectures: [
    "id",
    "class_name",
    "subject",
    "requires_lab",
    "start_time",
    "end_time",
    "faculty_id",
    "room_id",
  ],
};

function parsePipeList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split("|")
    .map((v) => v.trim())
    .filter(Boolean);
}

function parseBool(raw: string | undefined): boolean | null {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "") return false;
  if (v === "true" || v === "yes" || v === "1") return true;
  if (v === "false" || v === "no" || v === "0") return false;
  return null;
}

/**
 * Parses "10:00", "13:30", "10:00 AM", "1:30 PM", or integer minutes since midnight ("600").
 */
export function parseCsvTime(raw: string | undefined): number | null {
  const s = (raw ?? "").trim();
  if (!s) return null;

  // Integer minutes since midnight
  if (/^\d{1,4}$/.test(s)) {
    const mins = Number(s);
    return mins >= 0 && mins <= 1440 ? mins : null;
  }

  // HH:MM or H:MM AM/PM
  const match = s.match(/^(\d{1,2}):(\d{2})(?:\s*(am|pm))?$/i);
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const mer = match[3]?.toLowerCase();

  if (minute < 0 || minute > 59) return null;
  if (mer === "am") {
    if (hour < 1 || hour > 12) return null;
    if (hour === 12) hour = 0;
  } else if (mer === "pm") {
    if (hour < 1 || hour > 12) return null;
    if (hour < 12) hour += 12;
  } else {
    if (hour < 0 || hour > 24) return null;
    if (hour === 24 && minute !== 0) return null;
  }

  const total = hour * 60 + minute;
  return total >= 0 && total <= 1440 ? total : null;
}

function parseSingleCsv(
  key: CsvFileKey,
  content: string,
  errors: CsvImportError[]
): Array<Record<string, string>> | null {
  const file = CSV_FILE_NAMES[key];
  const bytes = Buffer.byteLength(content, "utf8");
  if (bytes > MAX_CSV_FILE_BYTES) {
    errors.push({
      file,
      row: 0,
      column: "file",
      message: `File exceeds the ${Math.round(MAX_CSV_FILE_BYTES / 1024)} KB limit (${Math.round(bytes / 1024)} KB uploaded).`,
    });
    return null;
  }

  const stripped = content.replace(/^\uFEFF/, "").trim();
  if (!stripped) {
    // availability.csv may be empty with headers, or completely empty (0 rows)
    if (key === "availability") return [];
    errors.push({
      file,
      row: 1,
      column: "file",
      message: "CSV file is empty.",
    });
    return null;
  }

  let rawRows: string[][];
  try {
    rawRows = parse(stripped, {
      bom: true,
      skip_empty_lines: true,
      relax_column_count: true,
      trim: true,
    }) as string[][];
  } catch (err) {
    errors.push({
      file,
      row: 1,
      column: "file",
      message: `Malformed CSV syntax: ${err instanceof Error ? err.message : "parse error"}.`,
    });
    return null;
  }

  if (rawRows.length === 0) {
    if (key === "availability") return [];
    errors.push({
      file,
      row: 1,
      column: "file",
      message: "CSV header row is missing.",
    });
    return null;
  }

  const headers = (rawRows[0] ?? []).map((h) => h.trim().toLowerCase());
  const dataRows = rawRows.slice(1);

  for (const required of REQUIRED_HEADERS[key]) {
    if (!headers.includes(required)) {
      errors.push({
        file,
        row: 1,
        column: required,
        message: `Missing required column header "${required}".`,
      });
    }
  }

  if (dataRows.length > MAX_CSV_ROWS_PER_FILE) {
    errors.push({
      file,
      row: MAX_CSV_ROWS_PER_FILE + 2,
      column: "file",
      message: `Row count (${dataRows.length}) exceeds the limit of ${MAX_CSV_ROWS_PER_FILE} rows per file.`,
    });
    return null;
  }

  // Stop row validation if required headers are absent
  if (errors.some((e) => e.file === file && e.row === 1)) {
    return null;
  }

  const objects: Array<Record<string, string>> = [];
  for (let i = 0; i < dataRows.length; i++) {
    const cells = dataRows[i] ?? [];
    if (cells.length !== headers.length) {
      errors.push({
        file,
        row: i + 2,
        column: "row",
        message: `Expected ${headers.length} columns, found ${cells.length}.`,
      });
      continue;
    }
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const h = headers[c];
      if (h) obj[h] = (cells[c] ?? "").trim();
    }
    objects.push(obj);
  }

  return objects;
}

function deriveTimetableConfig(
  lectures: readonly Lecture[],
  faculty: readonly Faculty[],
  rooms: readonly Room[]
): TimetableConfig {
  const allWindows: TimeWindow[] = [
    ...lectures.map((l) => ({ startTime: l.startTime, endTime: l.endTime })),
    ...faculty.flatMap((f) => f.availabilityWindows),
    ...rooms.flatMap((r) => r.availabilityWindows),
  ];

  const dayStart =
    allWindows.length > 0
      ? Math.min(...allWindows.map((w) => w.startTime))
      : 600;
  const dayEnd =
    allWindows.length > 0
      ? Math.max(...allWindows.map((w) => w.endTime))
      : 780;

  const slotSet = new Map<string, TimeWindow>();
  for (const l of lectures) {
    slotSet.set(`${l.startTime}-${l.endTime}`, {
      startTime: l.startTime,
      endTime: l.endTime,
    });
  }

  // Also include standard 60-min grid slots inside [dayStart, dayEnd]
  if (dayEnd > dayStart) {
    for (let t = dayStart; t + 60 <= dayEnd; t += 60) {
      const key = `${t}-${t + 60}`;
      if (!slotSet.has(key)) {
        slotSet.set(key, { startTime: t, endTime: t + 60 });
      }
    }
  }

  const slots = Array.from(slotSet.values()).sort((a, b) =>
    a.startTime !== b.startTime ? a.startTime - b.startTime : a.endTime - b.endTime
  );

  const firstDuration =
    lectures[0] ? lectures[0].endTime - lectures[0].startTime : 60;

  return {
    dayStart,
    dayEnd,
    slotDurationMinutes: firstDuration > 0 ? firstDuration : 60,
    slots,
  };
}

/**
 * Parses and validates all 5 timetable CSV files, reporting exact { file, row, column, message }
 * errors and running the independent timetable validator against the imported schedule.
 */
export function validateCsvImportFiles(
  files: CsvFilesPayload
): CsvImportValidationResult {
  const errors: CsvImportError[] = [];

  const facultyRows = parseSingleCsv("faculty", files.faculty ?? "", errors);
  const roomRows = parseSingleCsv("rooms", files.rooms ?? "", errors);
  const classRows = parseSingleCsv("classes", files.classes ?? "", errors);
  const availRows = parseSingleCsv(
    "availability",
    files.availability ?? "",
    errors
  );
  const lectureRows = parseSingleCsv("lectures", files.lectures ?? "", errors);

  const faculty: Faculty[] = [];
  const facultyById = new Map<string, Faculty>();
  const facultyRowNum = new Map<string, number>();

  if (facultyRows) {
    facultyRows.forEach((row, idx) => {
      const rowNum = idx + 2;
      const id = row.id ?? "";
      const name = row.name ?? "";
      if (!id || !SLUG_RE.test(id)) {
        errors.push({
          file: CSV_FILE_NAMES.faculty,
          row: rowNum,
          column: "id",
          message: `Invalid faculty id "${id}". Use letters, numbers, hyphens, or underscores.`,
        });
        return;
      }
      if (facultyById.has(id)) {
        errors.push({
          file: CSV_FILE_NAMES.faculty,
          row: rowNum,
          column: "id",
          message: `Duplicate faculty id "${id}".`,
        });
        return;
      }
      if (!name) {
        errors.push({
          file: CSV_FILE_NAMES.faculty,
          row: rowNum,
          column: "name",
          message: "Faculty name is required.",
        });
        return;
      }
      const isOrig = parseBool(row.is_originally_scheduled);
      if (isOrig === null) {
        errors.push({
          file: CSV_FILE_NAMES.faculty,
          row: rowNum,
          column: "is_originally_scheduled",
          message: `Invalid boolean "${row.is_originally_scheduled ?? ""}". Use true or false.`,
        });
        return;
      }
      const aliases = parsePipeList(row.aliases);
      const qualifiedSubjects = parsePipeList(row.qualified_subjects);

      const entry: Faculty = {
        id,
        name,
        aliases: aliases.length > 0 ? aliases : [name.toLowerCase()],
        availabilityWindows: [],
        qualifiedSubjects:
          qualifiedSubjects.length > 0 ? qualifiedSubjects : undefined,
        isOriginallyScheduled: isOrig,
      };
      faculty.push(entry);
      facultyById.set(id, entry);
      facultyRowNum.set(id, rowNum);
    });
  }

  const rooms: Room[] = [];
  const roomById = new Map<string, Room>();

  if (roomRows) {
    roomRows.forEach((row, idx) => {
      const rowNum = idx + 2;
      const id = row.id ?? "";
      const name = row.name ?? "";
      const kindRaw = (row.kind ?? "").toLowerCase();
      if (!id || !SLUG_RE.test(id)) {
        errors.push({
          file: CSV_FILE_NAMES.rooms,
          row: rowNum,
          column: "id",
          message: `Invalid room id "${id}". Use letters, numbers, hyphens, or underscores.`,
        });
        return;
      }
      if (roomById.has(id)) {
        errors.push({
          file: CSV_FILE_NAMES.rooms,
          row: rowNum,
          column: "id",
          message: `Duplicate room id "${id}".`,
        });
        return;
      }
      if (!name) {
        errors.push({
          file: CSV_FILE_NAMES.rooms,
          row: rowNum,
          column: "name",
          message: "Room name is required.",
        });
        return;
      }
      if (kindRaw !== "classroom" && kindRaw !== "lab") {
        errors.push({
          file: CSV_FILE_NAMES.rooms,
          row: rowNum,
          column: "kind",
          message: `Invalid room kind "${row.kind ?? ""}". Use "classroom" or "lab".`,
        });
        return;
      }
      const isOrig = parseBool(row.is_originally_scheduled);
      if (isOrig === null) {
        errors.push({
          file: CSV_FILE_NAMES.rooms,
          row: rowNum,
          column: "is_originally_scheduled",
          message: `Invalid boolean "${row.is_originally_scheduled ?? ""}". Use true or false.`,
        });
        return;
      }
      const aliases = parsePipeList(row.aliases);

      const entry: Room = {
        id,
        name,
        kind: kindRaw,
        aliases: aliases.length > 0 ? aliases : [name.toLowerCase()],
        availabilityWindows: [],
        isOriginallyScheduled: isOrig,
      };
      rooms.push(entry);
      roomById.set(id, entry);
    });
  }

  const classes: ParsedStudentClass[] = [];
  const classIds = new Set<string>();
  const classByName = new Map<string, ParsedStudentClass>();

  if (classRows) {
    classRows.forEach((row, idx) => {
      const rowNum = idx + 2;
      const id = row.id ?? "";
      const name = row.name ?? "";
      if (!id || !SLUG_RE.test(id)) {
        errors.push({
          file: CSV_FILE_NAMES.classes,
          row: rowNum,
          column: "id",
          message: `Invalid class id "${id}". Use letters, numbers, hyphens, or underscores.`,
        });
        return;
      }
      if (classIds.has(id)) {
        errors.push({
          file: CSV_FILE_NAMES.classes,
          row: rowNum,
          column: "id",
          message: `Duplicate class id "${id}".`,
        });
        return;
      }
      if (!name) {
        errors.push({
          file: CSV_FILE_NAMES.classes,
          row: rowNum,
          column: "name",
          message: "Class name is required.",
        });
        return;
      }
      if (classByName.has(name)) {
        errors.push({
          file: CSV_FILE_NAMES.classes,
          row: rowNum,
          column: "name",
          message: `Duplicate class name "${name}".`,
        });
        return;
      }
      const entry = { id, name };
      classes.push(entry);
      classIds.add(id);
      classByName.set(name, entry);
    });
  }

  let availabilityCount = 0;
  if (availRows) {
    availRows.forEach((row, idx) => {
      const rowNum = idx + 2;
      const rType = (row.resource_type ?? "").toLowerCase();
      const rId = row.resource_id ?? "";
      const startTime = parseCsvTime(row.start_time);
      const endTime = parseCsvTime(row.end_time);

      if (rType !== "faculty" && rType !== "room") {
        errors.push({
          file: CSV_FILE_NAMES.availability,
          row: rowNum,
          column: "resource_type",
          message: `Invalid resource_type "${row.resource_type ?? ""}". Use "faculty" or "room".`,
        });
        return;
      }
      if (startTime === null) {
        errors.push({
          file: CSV_FILE_NAMES.availability,
          row: rowNum,
          column: "start_time",
          message: `Invalid start_time "${row.start_time ?? ""}". Use HH:MM (24h), H:MM AM/PM, or minutes since midnight.`,
        });
        return;
      }
      if (endTime === null) {
        errors.push({
          file: CSV_FILE_NAMES.availability,
          row: rowNum,
          column: "end_time",
          message: `Invalid end_time "${row.end_time ?? ""}". Use HH:MM (24h), H:MM AM/PM, or minutes since midnight.`,
        });
        return;
      }
      if (endTime <= startTime) {
        errors.push({
          file: CSV_FILE_NAMES.availability,
          row: rowNum,
          column: "end_time",
          message: `end_time (${row.end_time}) must be after start_time (${row.start_time}).`,
        });
        return;
      }

      if (rType === "faculty") {
        const fac = facultyById.get(rId);
        if (!fac) {
          errors.push({
            file: CSV_FILE_NAMES.availability,
            row: rowNum,
            column: "resource_id",
            message: `Faculty id "${rId}" does not exist in faculty.csv.`,
          });
          return;
        }
        fac.availabilityWindows.push({ startTime, endTime });
        availabilityCount++;
      } else {
        const room = roomById.get(rId);
        if (!room) {
          errors.push({
            file: CSV_FILE_NAMES.availability,
            row: rowNum,
            column: "resource_id",
            message: `Room id "${rId}" does not exist in rooms.csv.`,
          });
          return;
        }
        room.availabilityWindows.push({ startTime, endTime });
        availabilityCount++;
      }
    });
  }

  const lectures: Lecture[] = [];
  const lectureIds = new Set<string>();
  const lectureRowById = new Map<string, number>();

  if (lectureRows) {
    lectureRows.forEach((row, idx) => {
      const rowNum = idx + 2;
      const id = row.id ?? "";
      const className = row.class_name ?? "";
      const subject = row.subject ?? "";
      const requiresLab = parseBool(row.requires_lab);
      const startTime = parseCsvTime(row.start_time);
      const endTime = parseCsvTime(row.end_time);
      const facultyId = row.faculty_id ?? "";
      const roomId = row.room_id ?? "";

      if (!id || !SLUG_RE.test(id)) {
        errors.push({
          file: CSV_FILE_NAMES.lectures,
          row: rowNum,
          column: "id",
          message: `Invalid lecture id "${id}".`,
        });
        return;
      }
      if (lectureIds.has(id)) {
        errors.push({
          file: CSV_FILE_NAMES.lectures,
          row: rowNum,
          column: "id",
          message: `Duplicate lecture id "${id}".`,
        });
        return;
      }
      if (!classByName.has(className)) {
        errors.push({
          file: CSV_FILE_NAMES.lectures,
          row: rowNum,
          column: "class_name",
          message: `Class "${className}" does not exist in classes.csv.`,
        });
      }
      if (!subject) {
        errors.push({
          file: CSV_FILE_NAMES.lectures,
          row: rowNum,
          column: "subject",
          message: "Subject is required.",
        });
      }
      if (requiresLab === null) {
        errors.push({
          file: CSV_FILE_NAMES.lectures,
          row: rowNum,
          column: "requires_lab",
          message: `Invalid boolean "${row.requires_lab ?? ""}". Use true or false.`,
        });
      }
      if (startTime === null) {
        errors.push({
          file: CSV_FILE_NAMES.lectures,
          row: rowNum,
          column: "start_time",
          message: `Invalid start_time "${row.start_time ?? ""}".`,
        });
      }
      if (endTime === null) {
        errors.push({
          file: CSV_FILE_NAMES.lectures,
          row: rowNum,
          column: "end_time",
          message: `Invalid end_time "${row.end_time ?? ""}".`,
        });
      }
      if (startTime !== null && endTime !== null && endTime <= startTime) {
        errors.push({
          file: CSV_FILE_NAMES.lectures,
          row: rowNum,
          column: "end_time",
          message: `end_time (${row.end_time}) must be after start_time (${row.start_time}).`,
        });
      }
      if (!facultyById.has(facultyId)) {
        errors.push({
          file: CSV_FILE_NAMES.lectures,
          row: rowNum,
          column: "faculty_id",
          message: `Faculty id "${facultyId}" does not exist in faculty.csv.`,
        });
      }
      if (!roomById.has(roomId)) {
        errors.push({
          file: CSV_FILE_NAMES.lectures,
          row: rowNum,
          column: "room_id",
          message: `Room id "${roomId}" does not exist in rooms.csv.`,
        });
      }

      if (
        classByName.has(className) &&
        subject &&
        requiresLab !== null &&
        startTime !== null &&
        endTime !== null &&
        endTime > startTime &&
        facultyById.has(facultyId) &&
        roomById.has(roomId)
      ) {
        const lecture: Lecture = {
          id,
          className,
          subject,
          requiresLab,
          startTime,
          endTime,
          facultyId,
          roomId,
          originalStartTime: startTime,
          originalEndTime: endTime,
          originalFacultyId: facultyId,
          originalRoomId: roomId,
          status: "unchanged",
        };
        lectures.push(lecture);
        lectureIds.add(id);
        lectureRowById.set(id, rowNum);
      }
    });
  }

  if (faculty.length === 0 && !errors.some((e) => e.file === CSV_FILE_NAMES.faculty)) {
    errors.push({
      file: CSV_FILE_NAMES.faculty,
      row: 2,
      column: "id",
      message: "At least one faculty member is required.",
    });
  }
  if (rooms.length === 0 && !errors.some((e) => e.file === CSV_FILE_NAMES.rooms)) {
    errors.push({
      file: CSV_FILE_NAMES.rooms,
      row: 2,
      column: "id",
      message: "At least one room or lab is required.",
    });
  }
  if (classes.length === 0 && !errors.some((e) => e.file === CSV_FILE_NAMES.classes)) {
    errors.push({
      file: CSV_FILE_NAMES.classes,
      row: 2,
      column: "id",
      message: "At least one student class is required.",
    });
  }
  if (lectures.length === 0 && !errors.some((e) => e.file === CSV_FILE_NAMES.lectures)) {
    errors.push({
      file: CSV_FILE_NAMES.lectures,
      row: 2,
      column: "id",
      message: "At least one lecture is required.",
    });
  }

  const config = deriveTimetableConfig(lectures, faculty, rooms);
  let validation: ValidationResult | null = null;

  if (errors.length === 0) {
    validation = validateTimetable(lectures, [], { faculty, rooms, config });
    for (const conflict of validation.hardConflicts) {
      const firstId = conflict.lectureIds[0];
      const row = firstId ? lectureRowById.get(firstId) ?? 2 : 2;
      const column =
        conflict.type === "faculty_overlap"
          ? "faculty_id"
          : conflict.type === "room_overlap" ||
            conflict.type === "lab_room_mismatch"
          ? "room_id"
          : conflict.type === "class_overlap"
          ? "class_name"
          : "start_time";
      errors.push({
        file: CSV_FILE_NAMES.lectures,
        row,
        column,
        message: conflict.message,
      });
    }
  }

  const counts = {
    faculty: faculty.length,
    rooms: rooms.length,
    classes: classes.length,
    availability: availabilityCount,
    lectures: lectures.length,
  };

  if (errors.length > 0) {
    return { valid: false, errors, bundle: null, validation, counts };
  }

  return {
    valid: true,
    errors: [],
    bundle: { config, faculty, rooms, classes, availabilityCount, lectures },
    validation,
    counts,
  };
}

/**
 * Replaces the entire timetable atomically inside ONE Postgres transaction
 * and increments TimetableConfig.version so all previously generated proposals
 * become stale and are refused with 409 Conflict.
 */
export async function replaceTimetableFromImport(
  db: Pick<PrismaClient, "$transaction">,
  bundle: ParsedImportBundle,
  options: { actorUserId?: string | null } = {}
): Promise<{ newConfigVersion: number }> {
  return db.$transaction(
    async (tx) => {
      // 1. Bump TimetableConfig version atomically (invalidates all old proposals)
      const cfg = await tx.timetableConfig.upsert({
        where: { id: "default" },
        update: {
          dayStart: bundle.config.dayStart,
          dayEnd: bundle.config.dayEnd,
          slotDurationMinutes: bundle.config.slotDurationMinutes,
          slotsJson: bundle.config.slots as unknown as Prisma.InputJsonValue,
          version: { increment: 1 },
          isActive: true,
        },
        create: {
          id: "default",
          name: "default",
          dayStart: bundle.config.dayStart,
          dayEnd: bundle.config.dayEnd,
          slotDurationMinutes: bundle.config.slotDurationMinutes,
          slotsJson: bundle.config.slots as unknown as Prisma.InputJsonValue,
          version: 1,
          isActive: true,
        },
      });

      // 2. Clear dependent records in FK-safe order (preserve ActivityHistory rows)
      await tx.studentNotice.deleteMany({});
      await tx.proposalOption.deleteMany({});
      await tx.proposalBatch.deleteMany({});
      await tx.lecture.deleteMany({});
      await tx.disruption.deleteMany({});
      await tx.availabilityWindow.deleteMany({});
      await tx.studentClass.deleteMany({});
      await tx.room.deleteMany({});
      await tx.faculty.deleteMany({});

      // 3. Insert validated faculty + availability windows
      for (const f of bundle.faculty) {
        await tx.faculty.create({
          data: {
            id: f.id,
            slug: f.id,
            name: f.name,
            aliases: [...f.aliases],
            qualifiedSubjects: f.qualifiedSubjects
              ? [...f.qualifiedSubjects]
              : [],
            isOriginallyScheduled: f.isOriginallyScheduled,
          },
        });
        if (f.availabilityWindows.length > 0) {
          await tx.availabilityWindow.createMany({
            data: f.availabilityWindows.map((w) => ({
              resourceType: ResourceType.FACULTY,
              facultyId: f.id,
              startTime: w.startTime,
              endTime: w.endTime,
            })),
          });
        }
      }

      // 4. Insert validated rooms + availability windows
      for (const r of bundle.rooms) {
        await tx.room.create({
          data: {
            id: r.id,
            slug: r.id,
            name: r.name,
            kind: r.kind === "lab" ? RoomKind.LAB : RoomKind.CLASSROOM,
            aliases: [...r.aliases],
            isOriginallyScheduled: r.isOriginallyScheduled,
          },
        });
        if (r.availabilityWindows.length > 0) {
          await tx.availabilityWindow.createMany({
            data: r.availabilityWindows.map((w) => ({
              resourceType: ResourceType.ROOM,
              roomId: r.id,
              startTime: w.startTime,
              endTime: w.endTime,
            })),
          });
        }
      }

      // 5. Insert classes
      const classIdByName = new Map<string, string>();
      for (const c of bundle.classes) {
        await tx.studentClass.create({
          data: { id: c.id, name: c.name },
        });
        classIdByName.set(c.name, c.id);
      }

      // 6. Insert lectures
      for (const l of bundle.lectures) {
        const classId =
          classIdByName.get(l.className) ?? `class-${toSlug(l.className)}`;
        await tx.lecture.create({
          data: {
            id: l.id,
            classId,
            subject: l.subject,
            requiresLab: l.requiresLab,
            startTime: l.startTime,
            endTime: l.endTime,
            facultyId: l.facultyId,
            roomId: l.roomId,
            originalStartTime: l.startTime,
            originalEndTime: l.endTime,
            originalFacultyId: l.facultyId,
            originalRoomId: l.roomId,
            status: LectureStatus.UNCHANGED,
            wasPreviouslyRepaired: false,
          },
        });
      }

      // 7. Log audit entry
      await tx.activityHistory.create({
        data: {
          type: HistoryEventType.TIMETABLE_IMPORTED,
          actorUserId: options.actorUserId ?? null,
          affectedCount: bundle.lectures.length,
          resolvedCount: 0,
          unresolvedCount: 0,
          changesSummary: [
            `Imported ${bundle.faculty.length} faculty, ${bundle.rooms.length} rooms, ${bundle.classes.length} classes, ${bundle.availabilityCount} availability windows, and ${bundle.lectures.length} lectures via CSV.`,
          ],
          validationPassed: true,
        },
      });

      return { newConfigVersion: cfg.version };
    },
    { maxWait: 10000, timeout: 30000 }
  );
}
