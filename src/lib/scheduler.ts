import type {
  ChangedField,
  Disruption,
  Faculty,
  Lecture,
  LectureChangeProposal,
  RescueProposal,
  Room,
  TimetableConfig,
} from "@/types/domain";
import {
  FACULTY_ROSTER,
  ROOM_INVENTORY,
  TIMETABLE_CONFIG,
} from "@/data/seed";
import { analyzeDisruptionImpact } from "@/lib/impact";
import {
  formatCompactRange,
  formatTimeRange,
  intervalsOverlap,
} from "@/lib/time";
import {
  isFacultyAvailableForLecture,
  isRoomAvailableForLecture,
  validateTimetable,
} from "@/lib/validator";

export interface SchedulerOptions {
  faculty?: readonly Faculty[];
  rooms?: readonly Room[];
  config?: TimetableConfig;
}

interface CandidateAssignment {
  startTime: number;
  endTime: number;
  facultyId: string;
  roomId: string;
  cost: number;
  tieKey: string;
}

interface SolverState {
  assignments: Map<string, CandidateAssignment | null>;
}

const UNRESOLVED_PENALTY = 100000;
const MAX_SEARCH_NODES = 10000;

function computeCandidateCost(
  lecture: Lecture,
  startTime: number,
  endTime: number,
  facultyId: string,
  roomId: string,
  faculty: Faculty,
  room: Room
): number {
  let cost = 0;

  // Strongly prefer keeping the lecture time unchanged
  if (startTime !== lecture.startTime || endTime !== lecture.endTime) {
    cost += 1000;
    // Slightly prefer smaller time shift
    cost += Math.abs(startTime - lecture.startTime) / 60;
  }

  // Strongly prefer keeping unaffected faculty unchanged
  if (facultyId !== lecture.facultyId) {
    cost += 200;
    // Slight preference to stay close to original faculty if previously moved
    if (facultyId !== lecture.originalFacultyId) {
      cost += 10;
    }
  }

  // Prefer keeping unaffected room unchanged
  if (roomId !== lecture.roomId) {
    cost += 100;
    if (roomId !== lecture.originalRoomId) {
      cost += 10;
    }
  }

  // Tiny deterministic preference for original resources if valid
  if (faculty.isOriginallyScheduled && facultyId !== lecture.facultyId) {
    cost += 1;
  }
  if (room.isOriginallyScheduled && roomId !== lecture.roomId) {
    cost += 1;
  }

  return cost;
}

function buildCandidatesForLecture(
  lecture: Lecture,
  activeDisruptions: readonly Disruption[],
  facultyList: readonly Faculty[],
  roomList: readonly Room[],
  config: TimetableConfig,
  fixedLectures: readonly Lecture[]
): CandidateAssignment[] {
  const duration = lecture.endTime - lecture.startTime;

  // Build sorted candidate slots: original time first, then other configured slots
  const slotMap = new Map<string, { startTime: number; endTime: number }>();
  for (const s of config.slots) {
    if (s.endTime - s.startTime === duration) {
      slotMap.set(`${s.startTime}-${s.endTime}`, s);
    }
  }
  // Ensure lecture's own current/original slot duration is covered if non-standard
  const currentKey = `${lecture.startTime}-${lecture.endTime}`;
  if (
    !slotMap.has(currentKey) &&
    lecture.startTime >= config.dayStart &&
    lecture.endTime <= config.dayEnd
  ) {
    slotMap.set(currentKey, {
      startTime: lecture.startTime,
      endTime: lecture.endTime,
    });
  }

  const slots = Array.from(slotMap.values()).sort((a, b) => {
    const aSame = a.startTime === lecture.startTime ? 0 : 1;
    const bSame = b.startTime === lecture.startTime ? 0 : 1;
    if (aSame !== bSame) return aSame - bSame;
    return a.startTime - b.startTime;
  });

  // Sort resources deterministically by name
  const sortedFaculty = [...facultyList].sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  const sortedRooms = [...roomList].sort((a, b) =>
    a.name.localeCompare(b.name)
  );

  const candidates: CandidateAssignment[] = [];

  for (const slot of slots) {
    // Check conflict against fixed lectures for class first
    const classBusy = fixedLectures.some(
      (fl) =>
        fl.status !== "unresolved" &&
        fl.id !== lecture.id &&
        fl.className === lecture.className &&
        intervalsOverlap(slot.startTime, slot.endTime, fl.startTime, fl.endTime)
    );
    if (classBusy) continue;

    for (const faculty of sortedFaculty) {
      const fAvail = isFacultyAvailableForLecture(
        faculty,
        lecture,
        slot.startTime,
        slot.endTime,
        activeDisruptions
      );
      if (!fAvail.available) continue;

      const facultyBusy = fixedLectures.some(
        (fl) =>
          fl.status !== "unresolved" &&
          fl.id !== lecture.id &&
          fl.facultyId === faculty.id &&
          intervalsOverlap(
            slot.startTime,
            slot.endTime,
            fl.startTime,
            fl.endTime
          )
      );
      if (facultyBusy) continue;

      for (const room of sortedRooms) {
        const rAvail = isRoomAvailableForLecture(
          room,
          lecture,
          slot.startTime,
          slot.endTime,
          activeDisruptions
        );
        if (!rAvail.available) continue;

        const roomBusy = fixedLectures.some(
          (fl) =>
            fl.status !== "unresolved" &&
            fl.id !== lecture.id &&
            fl.roomId === room.id &&
            intervalsOverlap(
              slot.startTime,
              slot.endTime,
              fl.startTime,
              fl.endTime
            )
        );
        if (roomBusy) continue;

        const cost = computeCandidateCost(
          lecture,
          slot.startTime,
          slot.endTime,
          faculty.id,
          room.id,
          faculty,
          room
        );

        candidates.push({
          startTime: slot.startTime,
          endTime: slot.endTime,
          facultyId: faculty.id,
          roomId: room.id,
          cost,
          tieKey: `${String(slot.startTime).padStart(4, "0")}|${faculty.id}|${room.id}`,
        });
      }
    }
  }

  candidates.sort((a, b) => {
    if (a.cost !== b.cost) return a.cost - b.cost;
    return a.tieKey.localeCompare(b.tieKey);
  });

  return candidates;
}

function conflictsWithAssigned(
  lecture: Lecture,
  candidate: CandidateAssignment,
  assigned: Map<string, CandidateAssignment | null>,
  lectureMap: Map<string, Lecture>
): boolean {
  for (const [otherId, otherCand] of assigned.entries()) {
    if (!otherCand || otherId === lecture.id) continue;
    const otherLec = lectureMap.get(otherId);
    if (!otherLec) continue;

    if (
      !intervalsOverlap(
        candidate.startTime,
        candidate.endTime,
        otherCand.startTime,
        otherCand.endTime
      )
    ) {
      continue;
    }

    if (
      otherCand.facultyId === candidate.facultyId ||
      otherCand.roomId === candidate.roomId ||
      otherLec.className === lecture.className
    ) {
      return true;
    }
  }
  return false;
}

interface SearchResult {
  bestAssignment: Map<string, CandidateAssignment | null>;
  bestUnresolvedCount: number;
  bestCost: number;
  nodesExplored: number;
}

/**
 * Deterministic backtracking search over target lectures.
 * Minimizes unresolved count first, then total disruption cost, then deterministic order.
 */
function solveBacktracking(
  targetLectures: readonly Lecture[],
  fixedLectures: readonly Lecture[],
  activeDisruptions: readonly Disruption[],
  facultyList: readonly Faculty[],
  roomList: readonly Room[],
  config: TimetableConfig
): SearchResult {
  const lectureMap = new Map(targetLectures.map((l) => [l.id, l]));
  const candidatesById = new Map<string, CandidateAssignment[]>();

  for (const lec of targetLectures) {
    candidatesById.set(
      lec.id,
      buildCandidatesForLecture(
        lec,
        activeDisruptions,
        facultyList,
        roomList,
        config,
        fixedLectures
      )
    );
  }

  // Order most-constrained lectures first (MRV heuristic), deterministic tie-break by id
  const ordered = [...targetLectures].sort((a, b) => {
    const aCount = candidatesById.get(a.id)?.length ?? 0;
    const bCount = candidatesById.get(b.id)?.length ?? 0;
    if (aCount !== bCount) return aCount - bCount;
    return a.id.localeCompare(b.id);
  });

  // Precompute min possible cost for branch-and-bound pruning
  let bestUnresolvedCount = Infinity;
  let bestCost = Infinity;
  let bestAssignment = new Map<string, CandidateAssignment | null>();
  let nodesExplored = 0;

  const working: SolverState = {
    assignments: new Map<string, CandidateAssignment | null>(),
  };

  // Track live faculty load including fixed lectures AND in-flight DFS assignments
  // so multiple simultaneous substitutions balance across equally available faculty.
  const facultyLoad = new Map<string, number>();
  for (const fl of fixedLectures) {
    if (fl.status !== "unresolved") {
      facultyLoad.set(fl.facultyId, (facultyLoad.get(fl.facultyId) ?? 0) + 1);
    }
  }

  function dfs(index: number, currentUnresolved: number, currentCost: number) {
    if (nodesExplored >= MAX_SEARCH_NODES) return;
    nodesExplored++;

    // Prune branches that cannot beat the best solution found so far
    if (currentUnresolved > bestUnresolvedCount) return;
    if (
      currentUnresolved === bestUnresolvedCount &&
      currentCost >= bestCost
    ) {
      return;
    }

    if (index === ordered.length) {
      bestUnresolvedCount = currentUnresolved;
      bestCost = currentCost;
      bestAssignment = new Map(working.assignments);
      return;
    }

    const lec = ordered[index];
    if (!lec) return;
    const rawCandidates = candidatesById.get(lec.id) ?? [];

    // Re-order candidates deterministically using live in-flight faculty load
    const candidates = rawCandidates
      .map((cand) => {
        const loadPenalty =
          cand.facultyId !== lec.facultyId
            ? (facultyLoad.get(cand.facultyId) ?? 0) * 5
            : 0;
        return { cand, stepCost: cand.cost + loadPenalty };
      })
      .sort((a, b) => {
        if (a.stepCost !== b.stepCost) return a.stepCost - b.stepCost;
        return a.cand.tieKey.localeCompare(b.cand.tieKey);
      });

    for (const { cand, stepCost } of candidates) {
      if (conflictsWithAssigned(lec, cand, working.assignments, lectureMap)) {
        continue;
      }
      working.assignments.set(lec.id, cand);
      const prevLoad = facultyLoad.get(cand.facultyId) ?? 0;
      facultyLoad.set(cand.facultyId, prevLoad + 1);
      dfs(index + 1, currentUnresolved, currentCost + stepCost);
      if (prevLoad === 0) {
        facultyLoad.delete(cand.facultyId);
      } else {
        facultyLoad.set(cand.facultyId, prevLoad);
      }
      working.assignments.delete(lec.id);
    }

    // Last resort: leave this lecture explicitly unresolved so others can still be placed
    working.assignments.set(lec.id, null);
    dfs(
      index + 1,
      currentUnresolved + 1,
      currentCost + UNRESOLVED_PENALTY
    );
    working.assignments.delete(lec.id);
  }

  dfs(0, 0, 0);

  return {
    bestAssignment,
    bestUnresolvedCount,
    bestCost,
    nodesExplored,
  };
}

function describeUnresolvedReason(
  lecture: Lecture,
  activeDisruptions: readonly Disruption[],
  facultyList: readonly Faculty[],
  roomList: readonly Room[],
  config: TimetableConfig,
  fixedLectures: readonly Lecture[]
): string {
  const sameTimeFaculty = facultyList.filter(
    (f) =>
      isFacultyAvailableForLecture(
        f,
        lecture,
        lecture.startTime,
        lecture.endTime,
        activeDisruptions
      ).available &&
      !fixedLectures.some(
        (fl) =>
          fl.status !== "unresolved" &&
          fl.id !== lecture.id &&
          fl.facultyId === f.id &&
          intervalsOverlap(
            lecture.startTime,
            lecture.endTime,
            fl.startTime,
            fl.endTime
          )
      )
  );

  const sameTimeRooms = roomList.filter(
    (r) =>
      isRoomAvailableForLecture(
        r,
        lecture,
        lecture.startTime,
        lecture.endTime,
        activeDisruptions
      ).available &&
      !fixedLectures.some(
        (fl) =>
          fl.status !== "unresolved" &&
          fl.id !== lecture.id &&
          fl.roomId === r.id &&
          intervalsOverlap(
            lecture.startTime,
            lecture.endTime,
            fl.startTime,
            fl.endTime
          )
      )
  );

  const sameRange = formatTimeRange(lecture.startTime, lecture.endTime);

  if (sameTimeRooms.length === 0 && lecture.requiresLab) {
    return `No compatible lab is available at ${sameRange} or in any free slot within ${formatCompactRange(config.dayStart, config.dayEnd)} without violating constraints.`;
  }
  if (sameTimeFaculty.length === 0) {
    return `No eligible replacement faculty is available at ${sameRange} or in any free slot within ${formatCompactRange(config.dayStart, config.dayEnd)} without causing a conflict.`;
  }
  if (sameTimeRooms.length === 0) {
    return `No replacement classroom is available at ${sameRange} or in any free slot within ${formatCompactRange(config.dayStart, config.dayEnd)} without causing a conflict.`;
  }
  return `No conflict-free combination of time, faculty, and room exists within ${formatCompactRange(config.dayStart, config.dayEnd)} under all active disruptions.`;
}

function buildChangeExplanation(
  before: Lecture,
  after: Lecture,
  changedFields: ChangedField[],
  disruption: Disruption,
  invalidatedEarlierFix: boolean,
  isSecondaryRelocation: boolean,
  facultyName: (id: string) => string,
  roomName: (id: string) => string
): string {
  if (after.status === "unresolved") {
    return after.lastChangeReason ?? "No valid replacement assignment found.";
  }
  if (changedFields.length === 0) {
    return "Unaffected by active disruption; retained as scheduled.";
  }

  const parts: string[] = [];
  if (invalidatedEarlierFix) {
    parts.push(
      `Earlier replacement invalidated by "${disruption.rawMessage}".`
    );
  } else if (isSecondaryRelocation) {
    parts.push("Relocated to free capacity for another affected lecture.");
  } else {
    parts.push(
      `${disruption.resourceName} unavailable ${formatTimeRange(disruption.startTime, disruption.endTime)}.`
    );
  }

  const updates: string[] = [];
  if (changedFields.includes("time")) {
    updates.push(
      `Moved from ${formatCompactRange(before.startTime, before.endTime)} to ${formatCompactRange(after.startTime, after.endTime)}`
    );
  } else {
    updates.push(
      `Kept original slot ${formatCompactRange(after.startTime, after.endTime)}`
    );
  }

  if (changedFields.includes("faculty")) {
    updates.push(
      `assigned ${facultyName(after.facultyId)} (replacing ${facultyName(before.facultyId)})`
    );
  } else {
    updates.push(`kept ${facultyName(after.facultyId)}`);
  }

  if (changedFields.includes("room")) {
    updates.push(
      `moved room to ${roomName(after.roomId)} (from ${roomName(before.roomId)})`
    );
  } else {
    updates.push(`kept ${roomName(after.roomId)}`);
  }

  parts.push(updates.join(", ") + ".");
  if (after.requiresLab && changedFields.includes("room")) {
    parts.push("Lab constraint preserved.");
  }

  return parts.join(" ");
}

/**
 * Generates a deterministic rescue proposal against the CURRENT applied timetable
 * and ALL active disruptions (existing + new).
 */
export function generateRescueProposal(
  currentLectures: readonly Lecture[],
  existingDisruptions: readonly Disruption[],
  newDisruption: Disruption,
  options: SchedulerOptions = {}
): RescueProposal {
  const facultyList = options.faculty ?? FACULTY_ROSTER;
  const roomList = options.rooms ?? ROOM_INVENTORY;
  const config = options.config ?? TIMETABLE_CONFIG;

  const facultyName = (id: string) =>
    facultyList.find((f) => f.id === id)?.name ?? id;
  const roomName = (id: string) =>
    roomList.find((r) => r.id === id)?.name ?? id;

  const allDisruptions = [...existingDisruptions, newDisruption];
  const impact = analyzeDisruptionImpact(currentLectures, newDisruption);

  const affectedSet = new Set(impact.directlyAffectedLectureIds);
  const invalidatedSet = new Set(impact.invalidatedPriorFixLectureIds);

  const affectedLectures = currentLectures.filter((l) => affectedSet.has(l.id));
  const fixedLectures = currentLectures.filter(
    (l) => !affectedSet.has(l.id) && l.status !== "unresolved"
  );

  // Pass 1: Solve strictly over affected lectures (preserving unaffected lectures & earlier valid fixes)
  let searchResult = solveBacktracking(
    affectedLectures,
    fixedLectures,
    allDisruptions,
    facultyList,
    roomList,
    config
  );
  let usedSecondaryDisplacement = false;
  let totalNodes = searchResult.nodesExplored;

  // Pass 2 (fallback only): If any lecture remains unresolved, try relocating across all scheduled lectures
  // and keep Pass 2 ONLY if it strictly increases the count of resolved lectures.
  if (searchResult.bestUnresolvedCount > 0 && fixedLectures.length > 0) {
    const allScheduled = currentLectures.filter(
      (l) => l.status !== "unresolved"
    );
    const pass2 = solveBacktracking(
      allScheduled,
      [],
      allDisruptions,
      facultyList,
      roomList,
      config
    );
    totalNodes += pass2.nodesExplored;

    if (pass2.bestUnresolvedCount < searchResult.bestUnresolvedCount) {
      searchResult = pass2;
      usedSecondaryDisplacement = true;
    }
  }

  const proposedLectures: Lecture[] = [];
  const changes: LectureChangeProposal[] = [];
  const unresolvedLectureIds: string[] = [];
  const secondaryRelocatedLectureIds: string[] = [];

  // Build effective occupied lectures from the winning pass so unresolved explanations
  // reflect the real schedule (including when Pass 2 relocated unaffected lectures).
  const activeOccupiedForReasons: Lecture[] = [];
  for (const lec of currentLectures) {
    if (searchResult.bestAssignment.has(lec.id)) {
      const assigned = searchResult.bestAssignment.get(lec.id);
      if (assigned) {
        activeOccupiedForReasons.push({
          ...lec,
          startTime: assigned.startTime,
          endTime: assigned.endTime,
          facultyId: assigned.facultyId,
          roomId: assigned.roomId,
          status: "changed",
        });
      }
    } else if (lec.status !== "unresolved") {
      activeOccupiedForReasons.push(lec);
    }
  }

  for (const lec of currentLectures) {
    const hasDecision = searchResult.bestAssignment.has(lec.id);
    const assigned = searchResult.bestAssignment.get(lec.id);

    if (!hasDecision) {
      // Kept untouched
      const copy: Lecture = { ...lec };
      proposedLectures.push(copy);
      if (copy.status === "unresolved") {
        unresolvedLectureIds.push(copy.id);
      }
      changes.push({
        lectureId: copy.id,
        className: copy.className,
        subject: copy.subject,
        requiresLab: copy.requiresLab,
        outcome: copy.status === "unresolved" ? "unresolved" : "unchanged",
        changedFields: [],
        before: {
          startTime: lec.startTime,
          endTime: lec.endTime,
          facultyId: lec.facultyId,
          roomId: lec.roomId,
          status: lec.status,
        },
        after: {
          startTime: copy.startTime,
          endTime: copy.endTime,
          facultyId: copy.facultyId,
          roomId: copy.roomId,
          status: copy.status,
        },
        explanation:
          copy.status === "unresolved"
            ? copy.lastChangeReason ?? "Remains unresolved from an earlier disruption."
            : "Unaffected by this disruption; preserved as scheduled.",
        invalidatedEarlierFix: false,
      });
      continue;
    }

    if (assigned === null || assigned === undefined) {
      const reason = describeUnresolvedReason(
        lec,
        allDisruptions,
        facultyList,
        roomList,
        config,
        activeOccupiedForReasons
      );
      const updated: Lecture = {
        ...lec,
        status: "unresolved",
        lastModifiedByDisruptionId: newDisruption.id,
        lastChangeReason: reason,
        wasPreviouslyRepaired: invalidatedSet.has(lec.id)
          ? true
          : lec.wasPreviouslyRepaired,
      };
      proposedLectures.push(updated);
      unresolvedLectureIds.push(updated.id);

      changes.push({
        lectureId: updated.id,
        className: updated.className,
        subject: updated.subject,
        requiresLab: updated.requiresLab,
        outcome: "unresolved",
        changedFields: ["status"],
        before: {
          startTime: lec.startTime,
          endTime: lec.endTime,
          facultyId: lec.facultyId,
          roomId: lec.roomId,
          status: lec.status,
        },
        after: {
          startTime: updated.startTime,
          endTime: updated.endTime,
          facultyId: updated.facultyId,
          roomId: updated.roomId,
          status: updated.status,
        },
        explanation: invalidatedSet.has(lec.id)
          ? `Earlier replacement invalidated by "${newDisruption.rawMessage}". ${reason}`
          : reason,
        invalidatedEarlierFix: invalidatedSet.has(lec.id),
      });
      continue;
    }

    const changedFields: ChangedField[] = [];
    if (
      assigned.startTime !== lec.startTime ||
      assigned.endTime !== lec.endTime
    ) {
      changedFields.push("time");
    }
    if (assigned.facultyId !== lec.facultyId) {
      changedFields.push("faculty");
    }
    if (assigned.roomId !== lec.roomId) {
      changedFields.push("room");
    }

    const isSecondaryRelocation =
      usedSecondaryDisplacement && !affectedSet.has(lec.id) && changedFields.length > 0;
    if (isSecondaryRelocation) {
      secondaryRelocatedLectureIds.push(lec.id);
    }

    const updated: Lecture = {
      ...lec,
      startTime: assigned.startTime,
      endTime: assigned.endTime,
      facultyId: assigned.facultyId,
      roomId: assigned.roomId,
      status: changedFields.length > 0 ? "changed" : lec.status,
      lastModifiedByDisruptionId:
        changedFields.length > 0
          ? newDisruption.id
          : lec.lastModifiedByDisruptionId,
      wasPreviouslyRepaired:
        changedFields.length > 0 ? true : lec.wasPreviouslyRepaired,
    };

    updated.lastChangeReason = buildChangeExplanation(
      lec,
      updated,
      changedFields,
      newDisruption,
      invalidatedSet.has(lec.id),
      isSecondaryRelocation,
      facultyName,
      roomName
    );

    proposedLectures.push(updated);

    changes.push({
      lectureId: updated.id,
      className: updated.className,
      subject: updated.subject,
      requiresLab: updated.requiresLab,
      outcome: changedFields.length > 0 ? "changed" : "unchanged",
      changedFields,
      before: {
        startTime: lec.startTime,
        endTime: lec.endTime,
        facultyId: lec.facultyId,
        roomId: lec.roomId,
        status: lec.status,
      },
      after: {
        startTime: updated.startTime,
        endTime: updated.endTime,
        facultyId: updated.facultyId,
        roomId: updated.roomId,
        status: updated.status,
      },
      explanation: updated.lastChangeReason,
      invalidatedEarlierFix: invalidatedSet.has(lec.id),
    });
  }

  // Independently validate proposed timetable against ALL active disruptions
  const validation = validateTimetable(proposedLectures, allDisruptions, {
    faculty: facultyList,
    rooms: roomList,
    config,
  });

  return {
    id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    disruption: newDisruption,
    impact,
    proposedLectures,
    changes,
    unresolvedLectureIds,
    validation,
    createdAt: new Date().toISOString(),
    searchNodesExplored: totalNodes,
    usedSecondaryDisplacement,
    secondaryRelocatedLectureIds,
  };
}
