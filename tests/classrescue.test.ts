import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createInitialAppState,
  FACULTY_ROSTER,
  getFacultyName,
  getRoomName,
  ROOM_INVENTORY,
  STORAGE_KEY,
  TIMETABLE_CONFIG,
} from "../src/data/seed";
import {
  parseDisruptionRuleBased,
  validateParsedDisruption,
} from "../src/lib/disruption-parser";
import { generateRescueProposal } from "../src/lib/scheduler";
import { applyRescueProposal } from "../src/lib/rescue-service";
import { validateTimetable } from "../src/lib/validator";
import { clearAppState, loadAppState, saveAppState } from "../src/lib/storage";
import type { Disruption, Lecture, Faculty, Room } from "../src/types/domain";

function makeDisruption(
  message: string,
  idSuffix = "1"
): Disruption {
  const parsed = parseDisruptionRuleBased(message);
  assert.equal(parsed.ok, true, `Expected parse success for "${message}"`);
  assert.equal(
    parsed.parsed.needsClarification,
    false,
    `Expected no clarification for "${message}"`
  );
  assert.ok(parsed.parsed.resourceType);
  assert.ok(parsed.parsed.resourceId);
  assert.ok(parsed.parsed.startTime !== null);
  assert.ok(parsed.parsed.endTime !== null);

  return {
    id: `dis-test-${idSuffix}`,
    rawMessage: message,
    resourceType: parsed.parsed.resourceType,
    resourceId: parsed.parsed.resourceId,
    resourceName:
      parsed.parsed.resourceType === "faculty"
        ? getFacultyName(parsed.parsed.resourceId)
        : getRoomName(parsed.parsed.resourceId),
    startTime: parsed.parsed.startTime,
    endTime: parsed.parsed.endTime,
    source: parsed.source,
    providerLabel: parsed.providerLabel,
    createdAt: "2026-12-22T09:00:00.000Z",
  };
}

describe("ClassRescue core scheduling, parsing, validation & persistence", () => {
  it("0. Initial seed timetable is valid with zero conflicts", () => {
    const initial = createInitialAppState();
    assert.equal(initial.lectures.length, 4);
    const result = validateTimetable(initial.lectures, initial.activeDisruptions);
    assert.equal(result.isValid, true);
    assert.equal(result.hasHardConflicts, false);
    assert.equal(result.hardConflicts.length, 0);
    assert.equal(result.unresolvedIssues.length, 0);
  });

  it("1. Patil sir is on leave after 11 keeps SY-A DSA and repairs SY-B DSA at 11–12", () => {
    const state = createInitialAppState();
    const d1 = makeDisruption("Patil sir is on leave after 11", "patil-11");

    assert.equal(d1.resourceType, "faculty");
    assert.equal(d1.resourceId, "patil");
    assert.equal(d1.startTime, 660); // 11:00 AM
    assert.equal(d1.endTime, 780); // 1:00 PM

    const proposal = generateRescueProposal(
      state.lectures,
      state.activeDisruptions,
      d1
    );

    assert.equal(proposal.validation.isValid, true);
    assert.equal(proposal.validation.hasHardConflicts, false);
    assert.equal(proposal.unresolvedLectureIds.length, 0);

    // Only SY-B DSA (11–12) should be affected; SY-A DSA (10–11) stays unchanged
    assert.deepEqual(proposal.impact.directlyAffectedLectureIds, [
      "lec-syb-dsa",
    ]);

    const sybDsa = proposal.proposedLectures.find(
      (l) => l.id === "lec-syb-dsa"
    )!;
    assert.equal(sybDsa.startTime, 660);
    assert.equal(sybDsa.endTime, 720);
    assert.equal(sybDsa.facultyId, "deshmukh"); // free 11–1 with 0 existing load
    assert.equal(sybDsa.roomId, "room-302"); // original unaffected room kept
    assert.equal(sybDsa.status, "changed");

    const syaDsa = proposal.proposedLectures.find(
      (l) => l.id === "lec-sya-dsa"
    )!;
    assert.equal(syaDsa.facultyId, "patil");
    assert.equal(syaDsa.status, "unchanged");

    const applied = applyRescueProposal(state, proposal);
    assert.equal(applied.ok, true);
    assert.equal(applied.nextState?.notices.length, 1);
    assert.equal(applied.nextState?.history.length, 1);
  });

  it("2. Equivalent natural language phrasing produces the exact same disruption", () => {
    const a = parseDisruptionRuleBased("Patil sir is on leave after 11");
    const b = parseDisruptionRuleBased("Patil sir won't be there post 11");
    const c = parseDisruptionRuleBased("Prof. Patil unavailable from 11 onwards");

    for (const r of [a, b, c]) {
      assert.equal(r.ok, true);
      assert.equal(r.source, "fallback"); // transparently labeled
      assert.equal(r.parsed.resourceType, "faculty");
      assert.equal(r.parsed.resourceId, "patil");
      assert.equal(r.parsed.startTime, 660);
      assert.equal(r.parsed.endTime, 780);
      assert.equal(r.parsed.needsClarification, false);
    }
  });

  it("3. Lab 2 PCs are down today after applying the first fix preserves fix #1 and moves DBMS Lab to 12–1 Kulkarni + Lab 1", () => {
    const initial = createInitialAppState();
    const d1 = makeDisruption("Patil sir is on leave after 11", "1");
    const p1 = generateRescueProposal(initial.lectures, [], d1);
    const s1 = applyRescueProposal(initial, p1).nextState!;

    const d2 = makeDisruption("Lab 2 PCs are down today", "2");
    assert.equal(d2.resourceType, "room");
    assert.equal(d2.resourceId, "lab-2");
    assert.equal(d2.startTime, 600);
    assert.equal(d2.endTime, 780);

    const p2 = generateRescueProposal(s1.lectures, s1.activeDisruptions, d2);
    assert.equal(p2.validation.isValid, true);
    assert.equal(p2.validation.hasHardConflicts, false);

    // Previous fix on SY-B DSA MUST be preserved!
    const sybDsa = p2.proposedLectures.find((l) => l.id === "lec-syb-dsa")!;
    assert.equal(sybDsa.facultyId, "deshmukh");
    assert.equal(sybDsa.startTime, 660);
    assert.equal(sybDsa.roomId, "room-302");

    // DBMS Lab moves to 12–1 with Kulkarni and Lab 1!
    const dbmsLab = p2.proposedLectures.find(
      (l) => l.id === "lec-sya-dbms-lab"
    )!;
    assert.equal(dbmsLab.startTime, 720);
    assert.equal(dbmsLab.endTime, 780);
    assert.equal(dbmsLab.facultyId, "kulkarni");
    assert.equal(dbmsLab.roomId, "lab-1");
    assert.equal(dbmsLab.status, "changed");

    const s2 = applyRescueProposal(s1, p2).nextState!;
    assert.equal(s2.activeDisruptions.length, 2);
    assert.equal(s2.notices.length, 2);
    assert.equal(s2.history.length, 2);
  });

  it("4. A second disruption invalidates an earlier replacement and re-repairs it", () => {
    const initial = createInitialAppState();
    const d1 = makeDisruption("Patil sir is on leave after 11", "1");
    const p1 = generateRescueProposal(initial.lectures, [], d1);
    const s1 = applyRescueProposal(initial, p1).nextState!;

    // Now Deshmukh (who replaced Patil for SY-B DSA) is absent!
    const d2 = makeDisruption("Deshmukh sir is absent", "2");
    const p2 = generateRescueProposal(s1.lectures, s1.activeDisruptions, d2);

    assert.deepEqual(p2.impact.invalidatedPriorFixLectureIds, ["lec-syb-dsa"]);
    assert.equal(p2.validation.hasHardConflicts, false);
    assert.equal(p2.validation.isValid, true);

    const sybDsa = p2.proposedLectures.find((l) => l.id === "lec-syb-dsa")!;
    assert.equal(sybDsa.startTime, 660);
    assert.equal(sybDsa.endTime, 720);
    assert.equal(sybDsa.facultyId, "joshi"); // Joshi explicitly available 10–12
    assert.equal(sybDsa.roomId, "room-302");

    const change = p2.changes.find((c) => c.lectureId === "lec-syb-dsa")!;
    assert.equal(change.invalidatedEarlierFix, true);
    assert.match(change.explanation, /invalidated/i);
  });

  it("5. No replacement teacher available marks affected lecture unresolved with zero hard conflicts", () => {
    const initial = createInitialAppState();
    const d1 = makeDisruption("Patil sir is on leave after 11", "1");
    const s1 = applyRescueProposal(
      initial,
      generateRescueProposal(initial.lectures, [], d1)
    ).nextState!;

    const d2 = makeDisruption("Deshmukh sir is absent", "2");
    const s2 = applyRescueProposal(
      s1,
      generateRescueProposal(s1.lectures, s1.activeDisruptions, d2)
    ).nextState!;

    // Now Joshi is absent all day AND Kulkarni is unavailable from 12 onward:
    // Truly ZERO eligible replacement teachers remain for SY-B DSA or SY-B Maths!
    const d3 = makeDisruption("Joshi sir is absent", "3");
    const p3 = generateRescueProposal(s2.lectures, s2.activeDisruptions, d3);
    assert.equal(p3.validation.hasHardConflicts, false);

    const s3 = applyRescueProposal(s2, p3).nextState!;
    const d4 = makeDisruption("Kulkarni sir is unavailable from 12", "4");
    const p4 = generateRescueProposal(s3.lectures, s3.activeDisruptions, d4);

    assert.equal(p4.validation.hasHardConflicts, false);
    assert.ok(p4.unresolvedLectureIds.includes("lec-syb-dsa"));
    assert.ok(p4.unresolvedLectureIds.includes("lec-syb-maths"));

    const applied = applyRescueProposal(s3, p4);
    assert.equal(applied.ok, true);
    const unresolvedNotices = applied.nextState!.notices.filter(
      (n) => n.status === "unresolved"
    );
    assert.ok(unresolvedNotices.length >= 2);
  });

  it("6. No compatible lab available marks DBMS Lab unresolved (never puts lab in classroom 303)", () => {
    const initial = createInitialAppState();
    const d1 = makeDisruption("Lab 1 is unavailable today", "lab1");
    const s1 = applyRescueProposal(
      initial,
      generateRescueProposal(initial.lectures, [], d1)
    ).nextState!;

    const d2 = makeDisruption("Lab 2 PCs are down today", "lab2");
    const p2 = generateRescueProposal(s1.lectures, s1.activeDisruptions, d2);

    assert.equal(p2.validation.hasHardConflicts, false);
    assert.deepEqual(p2.unresolvedLectureIds, ["lec-sya-dbms-lab"]);

    const lab = p2.proposedLectures.find((l) => l.id === "lec-sya-dbms-lab")!;
    assert.equal(lab.status, "unresolved");
    assert.match(lab.lastChangeReason ?? "", /lab/i);
  });

  it("7. Validator rejects a teacher teaching two classes simultaneously", () => {
    const initial = createInitialAppState();
    const bad: Lecture[] = initial.lectures.map((l) =>
      l.id === "lec-sya-dbms-lab" ? { ...l, facultyId: "patil" } : { ...l }
    );
    const validation = validateTimetable(bad, []);
    assert.equal(validation.hasHardConflicts, true);
    assert.ok(
      validation.hardConflicts.some((c) => c.type === "faculty_overlap")
    );
  });

  it("8. Validator rejects a room hosting two classes simultaneously", () => {
    const initial = createInitialAppState();
    const bad: Lecture[] = initial.lectures.map((l) =>
      l.id === "lec-sya-dbms-lab"
        ? { ...l, roomId: "room-302", requiresLab: false }
        : { ...l }
    );
    const validation = validateTimetable(bad, []);
    assert.equal(validation.hasHardConflicts, true);
    assert.ok(
      validation.hardConflicts.some((c) => c.type === "room_overlap")
    );
  });

  it("9. Validator rejects a student class attending two lectures simultaneously", () => {
    const initial = createInitialAppState();
    const bad: Lecture[] = initial.lectures.map((l) =>
      l.id === "lec-syb-dsa" ? { ...l, className: "SY-A" } : { ...l }
    );
    const validation = validateTimetable(bad, []);
    assert.equal(validation.hasHardConflicts, true);
    assert.ok(
      validation.hardConflicts.some((c) => c.type === "class_overlap")
    );
  });

  it("10. Ambiguous inputs trigger clarification questions instead of guessing", () => {
    const cases = [
      "Lab is down today",
      "Room is unavailable after 11",
      "Sir is absent",
      "Patil sir is late",
      "Lab 2 and Room 302 are down",
    ];
    for (const msg of cases) {
      const res = parseDisruptionRuleBased(msg);
      assert.equal(res.ok, true, `Case "${msg}" should return ok with clarification`);
      assert.equal(
        res.parsed.needsClarification,
        true,
        `Case "${msg}" should request clarification`
      );
      assert.ok(
        res.parsed.clarificationQuestion &&
          res.parsed.clarificationQuestion.length > 10,
        `Case "${msg}" should include a clear clarification question`
      );
    }
  });

  it("11. Unknown resources are rejected by both parser and AI-payload validator", () => {
    const u1 = parseDisruptionRuleBased("Sharma sir is absent");
    assert.equal(u1.ok, false);
    assert.match(u1.error ?? "", /unknown resource/i);

    const u2 = parseDisruptionRuleBased("Room 404 is unavailable");
    assert.equal(u2.ok, false);
    assert.match(u2.error ?? "", /unknown resource/i);

    const u3 = parseDisruptionRuleBased("Lab 3 PCs are down today");
    assert.equal(u3.ok, false);
    assert.match(u3.error ?? "", /unknown resource/i);

    // Simulated hallucinated AI response
    const aiBad = validateParsedDisruption({
      resourceType: "room",
      resourceId: "room-999",
      startTime: 660,
      endTime: 780,
      needsClarification: false,
      clarificationQuestion: null,
    });
    assert.equal(aiBad.ok, false);
    assert.match(aiBad.error ?? "", /unknown room/i);
  });

  it("12. Persistence preserves applied timetable, disruptions, notices, and history across reload", () => {
    const mem = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window: unknown }).window = {
      localStorage: {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => {
          mem.set(k, v);
        },
        removeItem: (k: string) => {
          mem.delete(k);
        },
      },
    };

    try {
      const initial = createInitialAppState();
      const d1 = makeDisruption("Room 302 is unavailable from 11", "r302");
      const p1 = generateRescueProposal(initial.lectures, [], d1);
      const s1 = applyRescueProposal(initial, p1).nextState!;

      assert.equal(saveAppState(s1), true);
      assert.ok(mem.has(STORAGE_KEY));

      // Simulate page refresh
      const reloaded = loadAppState();
      assert.equal(reloaded.activeDisruptions.length, 1);
      assert.equal(reloaded.notices.length, 2); // SY-B DSA & SY-B Maths both moved to 303
      assert.equal(reloaded.history.length, 1);
      assert.equal(
        reloaded.lectures.find((l) => l.id === "lec-syb-dsa")?.roomId,
        "room-303"
      );
      assert.equal(
        reloaded.lectures.find((l) => l.id === "lec-syb-maths")?.roomId,
        "room-303"
      );

      // Reset demo restores seed
      const reset = clearAppState();
      assert.equal(reset.activeDisruptions.length, 0);
      assert.equal(reset.lectures.length, 4);
      assert.equal(
        reset.lectures.find((l) => l.id === "lec-syb-dsa")?.roomId,
        "room-302"
      );
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("13. Backtracking avoids greedy failure when two disrupted lectures contend for limited resources", () => {
    const customFaculty: Faculty[] = [
      {
        id: "f-orig",
        name: "Orig",
        aliases: ["orig"],
        availabilityWindows: [],
        isOriginallyScheduled: true,
      },
      {
        id: "f-1",
        name: "SubA",
        aliases: ["suba"],
        availabilityWindows: [{ startTime: 660, endTime: 720 }],
        isOriginallyScheduled: false,
      },
      {
        id: "f-2",
        name: "SubB",
        aliases: ["subb"],
        availabilityWindows: [{ startTime: 660, endTime: 720 }],
        isOriginallyScheduled: false,
      },
    ];
    const customRooms: Room[] = [
      {
        id: "r-1",
        name: "R1",
        kind: "classroom",
        aliases: ["r1"],
        availabilityWindows: [],
        isOriginallyScheduled: true,
      },
      {
        id: "r-2",
        name: "R2",
        kind: "classroom",
        aliases: ["r2"],
        availabilityWindows: [],
        isOriginallyScheduled: true,
      },
    ];
    const lectures: Lecture[] = [
      {
        id: "l-a",
        className: "C1",
        subject: "S1",
        requiresLab: false,
        startTime: 660,
        endTime: 720,
        facultyId: "f-orig",
        roomId: "r-1",
        originalStartTime: 660,
        originalEndTime: 720,
        originalFacultyId: "f-orig",
        originalRoomId: "r-1",
        status: "unchanged",
      },
      {
        id: "l-b",
        className: "C2",
        subject: "S2",
        requiresLab: false,
        startTime: 660,
        endTime: 720,
        facultyId: "f-orig",
        roomId: "r-2",
        originalStartTime: 660,
        originalEndTime: 720,
        originalFacultyId: "f-orig",
        originalRoomId: "r-2",
        status: "unchanged",
      },
    ];
    // Constrain f-2 to only S2 via qualifiedSubjects extensibility field
    customFaculty[2]!.qualifiedSubjects = ["S2"];

    const d: Disruption = {
      id: "d-bt",
      rawMessage: "Orig is absent",
      resourceType: "faculty",
      resourceId: "f-orig",
      resourceName: "Orig",
      startTime: 600,
      endTime: 780,
      source: "fallback",
      providerLabel: "Test",
      createdAt: "2026-12-22T09:00:00.000Z",
    };

    const proposal = generateRescueProposal(lectures, [], d, {
      faculty: customFaculty,
      rooms: customRooms,
      config: TIMETABLE_CONFIG,
    });

    assert.equal(proposal.validation.isValid, true);
    assert.equal(proposal.unresolvedLectureIds.length, 0);
    assert.equal(
      proposal.proposedLectures.find((l) => l.id === "l-a")?.facultyId,
      "f-1"
    );
    assert.equal(
      proposal.proposedLectures.find((l) => l.id === "l-b")?.facultyId,
      "f-2"
    );
  });

  it("14. Default roster & rooms match the exact problem statement counts", () => {
    assert.equal(FACULTY_ROSTER.length, 4);
    assert.equal(ROOM_INVENTORY.length, 5);
  });

  it("15. Time-range regex avoids false matches on room numbers and preserves valid ranges", () => {
    // "Room 302-1" must NOT parse "02-1" as a time range (2 PM–1 PM)
    const r1 = parseDisruptionRuleBased("Room 302-1 unavailable today");
    // Should still match Room 302 with full-day window or request clarification, NOT reject as inverted 2 PM–1 PM
    if (!r1.ok) {
      assert.doesNotMatch(r1.error ?? "", /end time must be after start time/i);
    }

    // "between 11 and 1" and "from 11 to 12" must parse accurately
    const rBetween = parseDisruptionRuleBased(
      "Patil sir is unavailable between 11 and 1"
    );
    assert.equal(rBetween.ok, true);
    assert.equal(rBetween.parsed.startTime, 660);
    assert.equal(rBetween.parsed.endTime, 780);

    const rTo = parseDisruptionRuleBased("Room 302 unavailable from 11 to 12");
    assert.equal(rTo.ok, true);
    assert.equal(rTo.parsed.startTime, 660);
    assert.equal(rTo.parsed.endTime, 720);

    // "Patil sir is away with lab 2 and 3" must NOT parse "2 and 3" as 2 PM–3 PM
    const rAnd = parseDisruptionRuleBased("Patil sir absent for block 2 and 3");
    assert.equal(rAnd.ok, true);
    assert.equal(rAnd.parsed.startTime, 600);
    assert.equal(rAnd.parsed.endTime, 780);
  });

  it("16. validateParsedDisruption resolves faculty aliases just like room aliases", () => {
    const res1 = validateParsedDisruption({
      resourceType: "faculty",
      resourceId: "Patil sir",
      startTime: 660,
      endTime: 780,
      needsClarification: false,
      clarificationQuestion: null,
    });
    assert.equal(res1.ok, true);
    assert.equal(res1.normalized.resourceId, "patil");

    const res2 = validateParsedDisruption({
      resourceType: "faculty",
      resourceId: "prof. kulkarni",
      startTime: 720,
      endTime: 780,
      needsClarification: false,
      clarificationQuestion: null,
    });
    assert.equal(res2.ok, true);
    assert.equal(res2.normalized.resourceId, "kulkarni");
  });

  it("17. rescue-service and notice generator respect custom faculty/room context instead of hardcoded seed", () => {
    const customFaculty: Faculty[] = [
      {
        id: "fac-rao",
        name: "Rao",
        aliases: ["rao", "rao sir"],
        availabilityWindows: [],
        isOriginallyScheduled: true,
      },
      {
        id: "fac-mehta",
        name: "Mehta",
        aliases: ["mehta", "mehta sir"],
        availabilityWindows: [{ startTime: 600, endTime: 780 }],
        isOriginallyScheduled: false,
      },
    ];
    const customRooms: Room[] = [
      {
        id: "rm-405",
        name: "405",
        kind: "classroom",
        aliases: ["405", "room 405"],
        availabilityWindows: [{ startTime: 600, endTime: 780 }],
        isOriginallyScheduled: true,
      },
    ];
    const customLectures: Lecture[] = [
      {
        id: "lec-tya-os",
        className: "TY-A",
        subject: "OS",
        requiresLab: false,
        startTime: 660,
        endTime: 720,
        facultyId: "fac-rao",
        roomId: "rm-405",
        originalStartTime: 660,
        originalEndTime: 720,
        originalFacultyId: "fac-rao",
        originalRoomId: "rm-405",
        status: "unchanged",
      },
    ];

    const customState = {
      ...createInitialAppState(),
      lectures: customLectures,
    };
    const d: Disruption = {
      id: "d-custom",
      rawMessage: "Rao sir is absent",
      resourceType: "faculty",
      resourceId: "fac-rao",
      resourceName: "Rao",
      startTime: 600,
      endTime: 780,
      source: "fallback",
      providerLabel: "Test",
      createdAt: "2026-12-22T09:00:00.000Z",
    };

    const proposal = generateRescueProposal(customLectures, [], d, {
      faculty: customFaculty,
      rooms: customRooms,
      config: TIMETABLE_CONFIG,
    });
    assert.equal(proposal.validation.isValid, true);

    const applied = applyRescueProposal(customState, proposal, {
      faculty: customFaculty,
      rooms: customRooms,
      config: TIMETABLE_CONFIG,
    });
    assert.equal(applied.ok, true);
    const notice = applied.nextState!.notices[0]!;
    assert.equal(notice.originalFaculty, "Rao");
    assert.equal(notice.updatedFaculty, "Mehta");
    assert.equal(notice.originalRoom, "405");
    assert.match(notice.copyText, /Mehta/);
    assert.doesNotMatch(notice.copyText, /fac-mehta/);
    assert.doesNotMatch(notice.copyText, /rm-405/);
  });

  it("18. Scheduler in-flight faculty load balances simultaneous substitutions across free faculty", () => {
    const customFaculty: Faculty[] = [
      {
        id: "f-out1",
        name: "OutOne",
        aliases: ["outone"],
        availabilityWindows: [],
        isOriginallyScheduled: true,
      },
      {
        id: "f-sub1",
        name: "Alpha",
        aliases: ["alpha"],
        availabilityWindows: [{ startTime: 600, endTime: 780 }],
        isOriginallyScheduled: false,
      },
      {
        id: "f-sub2",
        name: "Beta",
        aliases: ["beta"],
        availabilityWindows: [{ startTime: 600, endTime: 780 }],
        isOriginallyScheduled: false,
      },
    ];
    const customRooms: Room[] = [
      {
        id: "r-a",
        name: "A1",
        kind: "classroom",
        aliases: ["a1"],
        availabilityWindows: [],
        isOriginallyScheduled: true,
      },
    ];
    // Same class, same room, sequential slots (no overlap) both taught by f-out1
    const lectures: Lecture[] = [
      {
        id: "lec-1",
        className: "C1",
        subject: "S1",
        requiresLab: false,
        startTime: 600,
        endTime: 660,
        facultyId: "f-out1",
        roomId: "r-a",
        originalStartTime: 600,
        originalEndTime: 660,
        originalFacultyId: "f-out1",
        originalRoomId: "r-a",
        status: "unchanged",
      },
      {
        id: "lec-2",
        className: "C1",
        subject: "S2",
        requiresLab: false,
        startTime: 660,
        endTime: 720,
        facultyId: "f-out1",
        roomId: "r-a",
        originalStartTime: 660,
        originalEndTime: 720,
        originalFacultyId: "f-out1",
        originalRoomId: "r-a",
        status: "unchanged",
      },
    ];
    const d: Disruption = {
      id: "d-load",
      rawMessage: "OutOne is absent",
      resourceType: "faculty",
      resourceId: "f-out1",
      resourceName: "OutOne",
      startTime: 600,
      endTime: 780,
      source: "fallback",
      providerLabel: "Test",
      createdAt: "2026-12-22T09:00:00.000Z",
    };

    const proposal = generateRescueProposal(lectures, [], d, {
      faculty: customFaculty,
      rooms: customRooms,
      config: TIMETABLE_CONFIG,
    });

    assert.equal(proposal.validation.isValid, true);
    const f1 = proposal.proposedLectures.find((l) => l.id === "lec-1")!.facultyId;
    const f2 = proposal.proposedLectures.find((l) => l.id === "lec-2")!.facultyId;
    assert.notEqual(
      f1,
      f2,
      "Two sequential disrupted lectures should balance across Alpha and Beta"
    );
  });

  it("19. Scheduler Pass-2 tracks secondaryRelocatedLectureIds and achieves 0 unresolved", () => {
    const customFaculty: Faculty[] = [
      {
        id: "f-a",
        name: "FacA",
        aliases: ["faca"],
        availabilityWindows: [{ startTime: 600, endTime: 720 }], // 10–12
        qualifiedSubjects: ["S1"],
        isOriginallyScheduled: true,
      },
      {
        id: "f-b",
        name: "FacB",
        aliases: ["facb"],
        availabilityWindows: [{ startTime: 600, endTime: 660 }], // 10–11 only
        qualifiedSubjects: ["S2"],
        isOriginallyScheduled: true,
      },
    ];
    const customRooms: Room[] = [
      {
        id: "lab-a",
        name: "Lab A",
        kind: "lab",
        aliases: ["lab a"],
        availabilityWindows: [{ startTime: 600, endTime: 660 }], // 10–11
        isOriginallyScheduled: true,
      },
      {
        id: "lab-b",
        name: "Lab B",
        kind: "lab",
        aliases: ["lab b"],
        availabilityWindows: [{ startTime: 660, endTime: 720 }], // 11–12
        isOriginallyScheduled: false,
      },
    ];
    // Pass 1 locks lec-unaffected at 10–11 in Lab A -> lec-hit (needs S2 = FacB only at 10–11 + lab) is blocked!
    // Pass 2 relocates lec-unaffected to 11–12 in Lab B so lec-hit takes 10–11 in Lab A with 0 unresolved.
    const lectures: Lecture[] = [
      {
        id: "lec-unaffected",
        className: "C1",
        subject: "S1",
        requiresLab: true,
        startTime: 600,
        endTime: 660,
        facultyId: "f-a",
        roomId: "lab-a",
        originalStartTime: 600,
        originalEndTime: 660,
        originalFacultyId: "f-a",
        originalRoomId: "lab-a",
        status: "unchanged",
      },
      {
        id: "lec-hit",
        className: "C2",
        subject: "S2",
        requiresLab: true,
        startTime: 660,
        endTime: 720,
        facultyId: "f-b",
        roomId: "lab-a",
        originalStartTime: 660,
        originalEndTime: 720,
        originalFacultyId: "f-b",
        originalRoomId: "lab-a",
        status: "unchanged",
      },
    ];
    const d: Disruption = {
      id: "d-pass2",
      rawMessage: "FacB unavailable from 11",
      resourceType: "faculty",
      resourceId: "f-b",
      resourceName: "FacB",
      startTime: 660,
      endTime: 780,
      source: "fallback",
      providerLabel: "Test",
      createdAt: "2026-12-22T09:00:00.000Z",
    };

    const proposal = generateRescueProposal(lectures, [], d, {
      faculty: customFaculty,
      rooms: customRooms,
      config: TIMETABLE_CONFIG,
    });

    assert.equal(proposal.validation.isValid, true);
    assert.equal(proposal.validation.hasHardConflicts, false);
    assert.equal(proposal.unresolvedLectureIds.length, 0);
    assert.equal(proposal.usedSecondaryDisplacement, true);
    assert.deepEqual(proposal.secondaryRelocatedLectureIds, [
      "lec-unaffected",
    ]);
    assert.equal(
      proposal.proposedLectures.find((l) => l.id === "lec-unaffected")?.roomId,
      "lab-b"
    );
    assert.equal(
      proposal.proposedLectures.find((l) => l.id === "lec-hit")?.startTime,
      600
    );
  });
});
