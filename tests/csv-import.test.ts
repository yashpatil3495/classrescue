import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";
import {
  MAX_CSV_FILE_BYTES,
  MAX_CSV_ROWS_PER_FILE,
  parseCsvTime,
  replaceTimetableFromImport,
  validateCsvImportFiles,
  type CsvFilesPayload,
} from "../src/lib/csv-import";
import { resetDemoToSeed } from "../src/lib/reset-service";
import { setSessionResolverForTesting } from "../src/lib/auth";
import { POST as postPreview } from "../src/app/api/timetable/import/preview/route";
import { POST as postImport } from "../src/app/api/timetable/import/route";
import {
  FACULTY_ROSTER,
  INITIAL_LECTURES,
  ROOM_INVENTORY,
} from "../src/data/seed";

function loadSampleFiles(): CsvFilesPayload {
  const dir = path.resolve(process.cwd(), "public/samples");
  return {
    faculty: fs.readFileSync(path.join(dir, "faculty.csv"), "utf8"),
    rooms: fs.readFileSync(path.join(dir, "rooms.csv"), "utf8"),
    classes: fs.readFileSync(path.join(dir, "classes.csv"), "utf8"),
    availability: fs.readFileSync(path.join(dir, "availability.csv"), "utf8"),
    lectures: fs.readFileSync(path.join(dir, "lectures.csv"), "utf8"),
  };
}

function makeFakeTimetableDb(failOnLectureCreate = false) {
  let state = {
    version: 1,
    faculty: [] as Array<{ id: string; name: string }>,
    rooms: [] as Array<{ id: string; name: string; kind: string }>,
    classes: [] as Array<{ id: string; name: string }>,
    windows: [] as Array<unknown>,
    lectures: [] as Array<{ id: string; subject: string }>,
    disruptions: [{ id: "old-dis" }],
    proposalBatches: [{ id: "old-batch", baseConfigVersion: 1 }],
    proposalOptions: [{ id: "old-opt", batchId: "old-batch" }],
    notices: [{ id: "old-notice" }],
    history: [] as Array<{ type: string; actorUserId: string | null }>,
  };

  const db = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      const snapshot = structuredClone(state);
      try {
        const tx = {
          timetableConfig: {
            upsert: async () => {
              state.version += 1;
              return { version: state.version };
            },
          },
          studentNotice: { deleteMany: async () => { state.notices = []; return { count: 0 }; } },
          proposalOption: { deleteMany: async () => { state.proposalOptions = []; return { count: 0 }; } },
          proposalBatch: { deleteMany: async () => { state.proposalBatches = []; return { count: 0 }; } },
          lecture: {
            deleteMany: async () => { state.lectures = []; return { count: 0 }; },
            create: async ({ data }: { data: { id: string; subject: string } }) => {
              if (failOnLectureCreate) {
                throw new Error("Simulated DB failure on lecture insert");
              }
              state.lectures.push({ id: data.id, subject: data.subject });
              return data;
            },
          },
          disruption: { deleteMany: async () => { state.disruptions = []; return { count: 0 }; } },
          availabilityWindow: {
            deleteMany: async () => { state.windows = []; return { count: 0 }; },
            createMany: async ({ data }: { data: unknown[] }) => {
              state.windows.push(...data);
              return { count: data.length };
            },
          },
          studentClass: {
            deleteMany: async () => { state.classes = []; return { count: 0 }; },
            create: async ({ data }: { data: { id: string; name: string } }) => {
              state.classes.push(data);
              return data;
            },
          },
          room: {
            deleteMany: async () => { state.rooms = []; return { count: 0 }; },
            create: async ({ data }: { data: { id: string; name: string; kind: string } }) => {
              state.rooms.push(data);
              return data;
            },
          },
          faculty: {
            deleteMany: async () => { state.faculty = []; return { count: 0 }; },
            create: async ({ data }: { data: { id: string; name: string } }) => {
              state.faculty.push(data);
              return data;
            },
          },
          activityHistory: {
            create: async ({ data }: { data: { type: string; actorUserId: string | null } }) => {
              state.history.push(data);
              return data;
            },
          },
        };
        return await fn(tx);
      } catch (err) {
        state = snapshot;
        throw err;
      }
    },
  } as unknown as Pick<PrismaClient, "$transaction">;

  return { db, getState: () => state };
}

function makeJsonReq(pathUrl: string, body: unknown, origin?: string): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (origin) headers["Origin"] = origin;
  return new Request(`http://localhost:3000${pathUrl}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("Step 5: CSV timetable import & Reset Demo after import", () => {
  it("downloadable sample CSV files parse cleanly with exact seed counts and 0 conflicts", () => {
    const samples = loadSampleFiles();
    const res = validateCsvImportFiles(samples);

    assert.equal(res.valid, true);
    assert.deepEqual(res.errors, []);
    assert.ok(res.bundle);
    assert.deepEqual(res.counts, {
      faculty: 4,
      rooms: 5,
      classes: 2,
      availability: 5,
      lectures: 4,
    });
    assert.equal(res.validation?.isValid, true);
    assert.equal(res.validation?.hasHardConflicts, false);
  });

  it("parseCsvTime handles 24h, 12h AM/PM, and minutes since midnight", () => {
    assert.equal(parseCsvTime("10:00"), 600);
    assert.equal(parseCsvTime("13:30"), 810);
    assert.equal(parseCsvTime("1:00 PM"), 780);
    assert.equal(parseCsvTime("12:00 AM"), 0);
    assert.equal(parseCsvTime("660"), 660);
    assert.equal(parseCsvTime("25:00"), null);
    assert.equal(parseCsvTime("bad"), null);
  });

  it("reports exact file, row, and column errors for bad headers, types, duplicates, and FK errors", () => {
    const samples = loadSampleFiles();
    const bad: CsvFilesPayload = {
      faculty: "id\npatil\npatil", // missing name header + duplicate id
      rooms: "id,name,kind\nr1,Room 1,auditorium\n", // invalid kind
      classes: "id,name\nc1,SY-A\nc2,SY-A", // duplicate class name
      availability: "resource_type,resource_id,start_time,end_time\nfaculty,missing-fac,12:00,11:00",
      lectures:
        "id,class_name,subject,requires_lab,start_time,end_time,faculty_id,room_id\nl1,NO-CLASS,DSA,maybe,10:00,11:00,ghost,no-room",
    };

    const res = validateCsvImportFiles(bad);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.file === "faculty.csv" && e.row === 1 && e.column === "name"));
    assert.ok(res.errors.some((e) => e.file === "rooms.csv" && e.row === 2 && e.column === "kind"));
    assert.ok(res.errors.some((e) => e.file === "classes.csv" && e.row === 3 && e.column === "name"));
    assert.ok(res.errors.some((e) => e.file === "availability.csv" && e.row === 2 && e.column === "end_time"));
    assert.ok(res.errors.some((e) => e.file === "lectures.csv" && e.row === 2 && e.column === "class_name"));
    assert.ok(res.errors.some((e) => e.file === "lectures.csv" && e.row === 2 && e.column === "requires_lab"));
    assert.ok(res.errors.some((e) => e.file === "lectures.csv" && e.row === 2 && e.column === "faculty_id"));
    assert.ok(res.errors.some((e) => e.file === "lectures.csv" && e.row === 2 && e.column === "room_id"));

    // Check FK error in availability when headers are valid
    const badFk = validateCsvImportFiles({
      ...samples,
      availability: "resource_type,resource_id,start_time,end_time\nfaculty,unknown-prof,10:00,11:00",
    });
    assert.equal(badFk.valid, false);
    assert.ok(
      badFk.errors.some(
        (e) =>
          e.file === "availability.csv" &&
          e.row === 2 &&
          e.column === "resource_id"
      )
    );
  });

  it("timetable validator catches lab mismatch and faculty overlap inside lectures.csv", () => {
    const samples = loadSampleFiles();
    const res = validateCsvImportFiles({
      ...samples,
      lectures: [
        "id,class_name,subject,requires_lab,start_time,end_time,faculty_id,room_id",
        // Lab session wrongly put into classroom room-303
        "lec-bad-lab,SY-A,DBMS Lab,true,10:00,11:00,kulkarni,room-303",
        // Faculty kulkarni double-booked at 10:00-11:00
        "lec-dup-fac,SY-B,DSA,false,10:00,11:00,kulkarni,room-303",
      ].join("\n"),
    });

    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.file === "lectures.csv" && e.column === "room_id"));
    assert.ok(res.errors.some((e) => e.file === "lectures.csv" && e.column === "faculty_id"));
  });

  it("enforces file size and row count limits", () => {
    const samples = loadSampleFiles();
    const huge = "a".repeat(MAX_CSV_FILE_BYTES + 10);
    const sizeRes = validateCsvImportFiles({ ...samples, faculty: huge });
    assert.equal(sizeRes.valid, false);
    assert.match(sizeRes.errors[0]!.message, /limit/i);

    const tooManyRows = [
      "id,name",
      ...Array.from(
        { length: MAX_CSV_ROWS_PER_FILE + 1 },
        (_, i) => `c-${i},Class ${i}`
      ),
    ].join("\n");
    const rowRes = validateCsvImportFiles({ ...samples, classes: tooManyRows });
    assert.equal(rowRes.valid, false);
    assert.ok(
      rowRes.errors.some((e) => e.file === "classes.csv" && /exceeds the limit/i.test(e.message))
    );
  });

  it("import preview and commit API routes enforce coordinator role (401/403) and CSRF", async () => {
    const prev = process.env.COORDINATOR_EMAILS;
    process.env.COORDINATOR_EMAILS = "coord@college.edu";
    const samples = loadSampleFiles();
    try {
      // Logged out -> 401
      setSessionResolverForTesting(async () => null);
      assert.equal(
        (await postPreview(makeJsonReq("/api/timetable/import/preview", samples))).status,
        401
      );
      assert.equal(
        (await postImport(makeJsonReq("/api/timetable/import", samples))).status,
        401
      );

      // Viewer -> 403
      setSessionResolverForTesting(async () => ({
        user: { id: "v1", email: "viewer@example.com", emailVerified: true },
        sessionId: "s1",
        expiresAt: null,
      }));
      assert.equal(
        (await postPreview(makeJsonReq("/api/timetable/import/preview", samples))).status,
        403
      );
      assert.equal(
        (await postImport(makeJsonReq("/api/timetable/import", samples))).status,
        403
      );

      // Cross-site CSRF from coordinator -> 403
      setSessionResolverForTesting(async () => ({
        user: { id: "c1", email: "coord@college.edu", emailVerified: true },
        sessionId: "s2",
        expiresAt: null,
      }));
      assert.equal(
        (
          await postImport(
            makeJsonReq("/api/timetable/import", samples, "https://evil.example")
          )
        ).status,
        403
      );
    } finally {
      setSessionResolverForTesting(null);
      if (prev === undefined) delete process.env.COORDINATOR_EMAILS;
      else process.env.COORDINATOR_EMAILS = prev;
    }
  });

  it("transactional import bumps version, clears old proposals, rolls back on error, and Reset Demo restores original seed", async () => {
    const customParsed = validateCsvImportFiles({
      faculty: "id,name\nmehta,Mehta\n",
      rooms: "id,name,kind\nroom-501,501,classroom\n",
      classes: "id,name\nclass-ty-a,TY-A\n",
      availability: "resource_type,resource_id,start_time,end_time\nfaculty,mehta,10:00,12:00\n",
      lectures:
        "id,class_name,subject,requires_lab,start_time,end_time,faculty_id,room_id\nlec-ty-os,TY-A,OS,false,10:00,11:00,mehta,room-501\n",
    });
    assert.equal(customParsed.valid, true);
    assert.ok(customParsed.bundle);

    // 1. Rollback test: failure mid-transaction leaves version & old state untouched
    const failing = makeFakeTimetableDb(true);
    await assert.rejects(() =>
      replaceTimetableFromImport(failing.db, customParsed.bundle!, {
        actorUserId: "c1",
      })
    );
    assert.equal(failing.getState().version, 1);
    assert.equal(failing.getState().proposalBatches.length, 1);
    assert.equal(failing.getState().notices.length, 1);

    // 2. Successful import replaces data, clears old proposals, bumps version
    const okDb = makeFakeTimetableDb(false);
    const imp = await replaceTimetableFromImport(okDb.db, customParsed.bundle!, {
      actorUserId: "c1",
    });
    assert.equal(imp.newConfigVersion, 2);
    assert.equal(okDb.getState().version, 2);
    assert.equal(okDb.getState().proposalBatches.length, 0);
    assert.equal(okDb.getState().proposalOptions.length, 0);
    assert.equal(okDb.getState().notices.length, 0);
    assert.deepEqual(
      okDb.getState().faculty.map((f) => f.id),
      ["mehta"]
    );
    assert.deepEqual(
      okDb.getState().lectures.map((l) => l.id),
      ["lec-ty-os"]
    );
    assert.equal(okDb.getState().history[0]?.type, "TIMETABLE_IMPORTED");

    // 3. Reset Demo after CSV import removes custom rows and restores exact seed counts
    const reset = await resetDemoToSeed(okDb.db, { actorUserId: "c1" });
    assert.equal(reset.newConfigVersion, 3);
    assert.equal(okDb.getState().faculty.length, FACULTY_ROSTER.length);
    assert.equal(okDb.getState().rooms.length, ROOM_INVENTORY.length);
    assert.equal(okDb.getState().classes.length, 2);
    assert.equal(okDb.getState().lectures.length, INITIAL_LECTURES.length);
    assert.equal(
      okDb.getState().faculty.some((f) => f.id === "mehta"),
      false
    );
    assert.equal(
      okDb.getState().lectures.some((l) => l.id === "lec-ty-os"),
      false
    );
    assert.equal(okDb.getState().history[1]?.type, "DEMO_RESET");
  });
});
