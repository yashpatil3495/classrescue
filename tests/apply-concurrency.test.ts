import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import {
  FACULTY_ROSTER,
  INITIAL_LECTURES,
  ROOM_INVENTORY,
  TIMETABLE_CONFIG,
} from "../src/data/seed";
import { ApplyHttpError, applyProposalOption } from "../src/lib/apply-service";
import { generateRescueProposal } from "../src/lib/scheduler";
import type { Disruption, Lecture } from "../src/types/domain";

interface FakeState {
  version: number;
  lectures: Lecture[];
  disruptionIsActive: boolean;
  optionApplied: boolean;
  notices: unknown[];
  history: unknown[];
}

function createTransactionalFakeDb(
  proposedLectures: Lecture[],
  baseConfigVersion: number,
  disruption: Disruption,
  changes: unknown[]
) {
  let state: FakeState = {
    version: baseConfigVersion,
    lectures: INITIAL_LECTURES.map((l) => ({ ...l })),
    disruptionIsActive: false,
    optionApplied: false,
    notices: [],
    history: [],
  };

  // Serialize transactions like Postgres row-level lock on TimetableConfig
  let chain: Promise<void> = Promise.resolve();

  const db = {
    $transaction: async <T>(
      fn: (tx: unknown) => Promise<T>
    ): Promise<T> => {
      let release!: () => void;
      const gate = new Promise<void>((res) => {
        release = res;
      });
      const prev = chain;
      chain = gate;
      await prev;

      const snapshot = structuredClone(state);
      try {
        const tx = {
          proposalOption: {
            findUnique: async ({ where }: { where: { id: string } }) => {
              if (where.id !== "opt-1") return null;
              return {
                id: "opt-1",
                batchId: "batch-1",
                rank: 1,
                score: 10,
                reasonSummary: "Minimal change",
                proposedLecturesJson: structuredClone(proposedLectures),
                changesJson: structuredClone(changes),
                validationJson: {},
                unresolvedLectureIds: [],
                usedSecondaryDisplacement: false,
                secondaryRelocatedLectureIds: [],
                isApplied: state.optionApplied,
                createdAt: new Date("2026-12-22T09:00:00.000Z"),
                batch: {
                  id: "batch-1",
                  disruptionId: disruption.id,
                  baseConfigVersion,
                  disruption: {
                    id: disruption.id,
                    rawMessage: disruption.rawMessage,
                    resourceType:
                      disruption.resourceType === "faculty"
                        ? "FACULTY"
                        : "ROOM",
                    resourceId: disruption.resourceId,
                    resourceName: disruption.resourceName,
                    startTime: disruption.startTime,
                    endTime: disruption.endTime,
                    reason: disruption.reason ?? disruption.rawMessage,
                    source: disruption.source === "ai" ? "AI" : "FALLBACK",
                    providerLabel: disruption.providerLabel,
                    isActive: state.disruptionIsActive,
                    actorUserId: null,
                    createdAt: new Date("2026-12-22T09:00:00.000Z"),
                  },
                },
              };
            },
            update: async () => {
              state.optionApplied = true;
              return {};
            },
          },
          timetableConfig: {
            updateMany: async ({
              where,
            }: {
              where: { id: string; isActive: boolean; version: number };
            }) => {
              // Simulate a real async DB round-trip inside the lock
              await new Promise((r) => setTimeout(r, 10));
              if (where.id === "default" && state.version === where.version) {
                state.version += 1;
                return { count: 1 };
              }
              return { count: 0 };
            },
            findUniqueOrThrow: async () => ({
              id: "default",
              name: "default",
              dayStart: TIMETABLE_CONFIG.dayStart,
              dayEnd: TIMETABLE_CONFIG.dayEnd,
              slotDurationMinutes: TIMETABLE_CONFIG.slotDurationMinutes,
              slotsJson: TIMETABLE_CONFIG.slots,
              version: state.version,
              isActive: true,
              createdAt: new Date(),
              updatedAt: new Date(),
            }),
          },
          faculty: {
            findMany: async () =>
              FACULTY_ROSTER.map((f) => ({
                id: f.id,
                slug: f.id,
                name: f.name,
                aliases: [...f.aliases],
                qualifiedSubjects: f.qualifiedSubjects ?? [],
                isOriginallyScheduled: f.isOriginallyScheduled,
                availabilityWindows: f.availabilityWindows.map((w, i) => ({
                  id: `${f.id}-w-${i}`,
                  resourceType: "FACULTY",
                  facultyId: f.id,
                  roomId: null,
                  startTime: w.startTime,
                  endTime: w.endTime,
                  dayOfWeek: null,
                  createdAt: new Date(),
                })),
                createdAt: new Date(),
                updatedAt: new Date(),
              })),
          },
          room: {
            findMany: async () =>
              ROOM_INVENTORY.map((r) => ({
                id: r.id,
                slug: r.id,
                name: r.name,
                kind: r.kind === "lab" ? "LAB" : "CLASSROOM",
                aliases: [...r.aliases],
                isOriginallyScheduled: r.isOriginallyScheduled,
                availabilityWindows: r.availabilityWindows.map((w, i) => ({
                  id: `${r.id}-w-${i}`,
                  resourceType: "ROOM",
                  facultyId: null,
                  roomId: r.id,
                  startTime: w.startTime,
                  endTime: w.endTime,
                  dayOfWeek: null,
                  createdAt: new Date(),
                })),
                createdAt: new Date(),
                updatedAt: new Date(),
              })),
          },
          lecture: {
            findMany: async () =>
              state.lectures.map((l) => ({
                ...l,
                classId: `class-${l.className.toLowerCase()}`,
                status: l.status.toUpperCase(),
                wasPreviouslyRepaired: Boolean(l.wasPreviouslyRepaired),
                lastModifiedByDisruptionId:
                  l.lastModifiedByDisruptionId ?? null,
                lastChangeReason: l.lastChangeReason ?? null,
                dayOfWeek: null,
                studentClass: {
                  id: `class-${l.className.toLowerCase()}`,
                  name: l.className,
                },
                createdAt: new Date(),
                updatedAt: new Date(),
              })),
            update: async ({
              where,
              data,
            }: {
              where: { id: string };
              data: Partial<Lecture> & { status: string };
            }) => {
              const target = state.lectures.find((l) => l.id === where.id);
              if (!target) throw new Error("Lecture missing");
              Object.assign(target, {
                startTime: data.startTime,
                endTime: data.endTime,
                facultyId: data.facultyId,
                roomId: data.roomId,
                status: data.status.toLowerCase(),
                wasPreviouslyRepaired: data.wasPreviouslyRepaired,
                lastModifiedByDisruptionId: data.lastModifiedByDisruptionId,
                lastChangeReason: data.lastChangeReason,
              });
              return target;
            },
          },
          disruption: {
            findMany: async () =>
              state.disruptionIsActive
                ? [
                    {
                      ...disruption,
                      resourceType:
                        disruption.resourceType === "faculty"
                          ? "FACULTY"
                          : "ROOM",
                      source: disruption.source === "ai" ? "AI" : "FALLBACK",
                      isActive: true,
                      actorUserId: null,
                      createdAt: new Date(),
                    },
                  ]
                : [],
            update: async () => {
              state.disruptionIsActive = true;
              return {};
            },
          },
          studentNotice: {
            createMany: async ({ data }: { data: unknown[] }) => {
              state.notices.push(...data);
              return { count: data.length };
            },
          },
          activityHistory: {
            create: async ({ data }: { data: unknown }) => {
              const entry = { id: `hist-${state.history.length + 1}`, ...(data as object) };
              state.history.push(entry);
              return entry;
            },
          },
        };
        return await fn(tx);
      } catch (err) {
        // Roll back atomically on any failure inside the transaction
        state = snapshot;
        throw err;
      } finally {
        release();
      }
    },
  } as unknown as Pick<PrismaClient, "$transaction">;

  return { db, getState: () => state };
}

describe("Step 3: Transactional apply & concurrent version-lock enforcement", () => {
  it("when two apply requests run simultaneously, strictly one succeeds and one gets 409", async () => {
    const disruption: Disruption = {
      id: "dis-conc-1",
      rawMessage: "Patil sir is on leave after 11",
      resourceType: "faculty",
      resourceId: "patil",
      resourceName: "Patil",
      startTime: 660,
      endTime: 780,
      source: "fallback",
      providerLabel: "Rule-based fallback parser",
      createdAt: "2026-12-22T09:00:00.000Z",
    };

    const proposal = generateRescueProposal(INITIAL_LECTURES, [], disruption);
    const { db, getState } = createTransactionalFakeDb(
      proposal.proposedLectures,
      1,
      disruption,
      proposal.changes
    );

    const [r1, r2] = await Promise.allSettled([
      applyProposalOption(db, "opt-1"),
      applyProposalOption(db, "opt-1"),
    ]);

    const fulfilled = [r1, r2].filter((r) => r.status === "fulfilled");
    const rejected = [r1, r2].filter((r) => r.status === "rejected");

    assert.equal(fulfilled.length, 1, "Exactly one concurrent apply must succeed");
    assert.equal(rejected.length, 1, "Exactly one concurrent apply must be rejected");
    assert.ok(rejected[0]!.reason instanceof ApplyHttpError);
    assert.equal(rejected[0]!.reason.status, 409);

    const after = getState();
    assert.equal(after.version, 2, "Version must increment exactly once");
    assert.equal(after.disruptionIsActive, true);
    assert.equal(after.optionApplied, true);
    assert.equal(after.notices.length, 1);
    assert.equal(after.history.length, 1);
  });

  it("hard conflict during transactional revalidation rolls back version bump, notices, and history", async () => {
    const disruption: Disruption = {
      id: "dis-bad-1",
      rawMessage: "Patil sir is on leave after 11",
      resourceType: "faculty",
      resourceId: "patil",
      resourceName: "Patil",
      startTime: 660,
      endTime: 780,
      source: "fallback",
      providerLabel: "Rule-based fallback parser",
      createdAt: "2026-12-22T09:00:00.000Z",
    };

    // Corrupt proposal so Patil (disrupted after 11) stays assigned to SY-B DSA at 11–12
    const badLectures = INITIAL_LECTURES.map((l) => ({ ...l }));
    const { db, getState } = createTransactionalFakeDb(
      badLectures,
      1,
      disruption,
      []
    );

    await assert.rejects(
      () => applyProposalOption(db, "opt-1"),
      (err: unknown) => {
        assert.ok(err instanceof ApplyHttpError);
        assert.equal(err.status, 409);
        assert.match(err.message, /hard conflict/i);
        return true;
      }
    );

    const after = getState();
    assert.equal(after.version, 1, "Version must roll back on revalidation failure");
    assert.equal(after.disruptionIsActive, false);
    assert.equal(after.optionApplied, false);
    assert.equal(after.notices.length, 0);
    assert.equal(after.history.length, 0);
  });
});
