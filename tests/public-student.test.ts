import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  FACULTY_ROSTER,
  INITIAL_LECTURES,
  ROOM_INVENTORY,
  TIMETABLE_CONFIG,
} from "../src/data/seed";
import { buildPublicTimetablePayload } from "../src/lib/public-view";
import type { Lecture, StudentNotice } from "../src/types/domain";

describe("Step 6: Public student timetable payload", () => {
  it("filters by class and strictly omits private coordinator fields", () => {
    const lectures: Lecture[] = INITIAL_LECTURES.map((l) =>
      l.id === "lec-syb-dsa"
        ? {
            ...l,
            facultyId: "deshmukh",
            status: "changed",
            lastModifiedByDisruptionId: "secret-dis-123",
            lastChangeReason: "Internal note: Patil sick leave",
            wasPreviouslyRepaired: true,
          }
        : { ...l }
    );

    const notices: StudentNotice[] = [
      {
        id: "n-1",
        disruptionId: "secret-dis-123",
        lectureId: "lec-syb-dsa",
        className: "SY-B",
        subject: "DSA",
        status: "substitute",
        originalTimeRange: "11:00 AM–12:00 PM",
        updatedTimeRange: null,
        originalFaculty: "Patil",
        updatedFaculty: "Deshmukh",
        originalRoom: "302",
        updatedRoom: null,
        summaryText: "SY-B DSA conducted by Prof. Deshmukh.",
        copyText: "NOTICE — SY-B | DSA",
        createdAt: "2026-12-22T09:00:00.000Z",
      },
    ];

    const all = buildPublicTimetablePayload({
      config: TIMETABLE_CONFIG,
      faculty: FACULTY_ROSTER,
      rooms: ROOM_INVENTORY,
      lectures,
      notices,
    });

    assert.equal(all.ok, true);
    assert.deepEqual(all.classes, ["SY-A", "SY-B"]);
    assert.equal(all.lectures.length, 4);
    assert.equal(all.changesCount, 1);
    assert.equal(all.unresolvedCount, 0);
    assert.equal(all.notices.length, 1);

    const raw = JSON.stringify(all);
    assert.equal(raw.includes("secret-dis-123"), false);
    assert.equal(raw.includes("Internal note"), false);
    assert.equal(raw.includes("qualifiedSubjects"), false);
    assert.equal(raw.includes("aliases"), false);
    assert.equal(raw.includes("actorUserId"), false);
    assert.equal(raw.includes("activeDisruptions"), false);
    assert.equal(raw.includes("history"), false);
    assert.equal(raw.includes("configVersion"), false);
    assert.equal(raw.includes("rawMessage"), false);

    // Filter strictly to SY-A
    const syaOnly = buildPublicTimetablePayload(
      {
        config: TIMETABLE_CONFIG,
        faculty: FACULTY_ROSTER,
        rooms: ROOM_INVENTORY,
        lectures,
        notices,
      },
      "SY-A"
    );
    assert.equal(syaOnly.selectedClass, "SY-A");
    assert.equal(syaOnly.lectures.length, 2);
    assert.ok(syaOnly.lectures.every((l) => l.className === "SY-A"));
    assert.equal(syaOnly.notices.length, 0);
    assert.equal(syaOnly.changesCount, 0);
  });
});
