import type {
  Disruption,
  ImpactAnalysis,
  Lecture,
} from "@/types/domain";
import { formatTimeRange, intervalsOverlap } from "@/lib/time";

/**
 * Determines whether a given lecture is directly impacted by a disruption.
 * Unresolved lectures are ignored for resource overlap checks unless their
 * last assigned resource matches (they will remain flagged as unresolved).
 */
export function isLectureAffectedByDisruption(
  lecture: Lecture,
  disruption: Disruption
): boolean {
  if (lecture.status === "unresolved") {
    return false;
  }

  const overlapsTime = intervalsOverlap(
    lecture.startTime,
    lecture.endTime,
    disruption.startTime,
    disruption.endTime
  );

  if (!overlapsTime) return false;

  if (disruption.resourceType === "faculty") {
    return lecture.facultyId === disruption.resourceId;
  }
  return lecture.roomId === disruption.resourceId;
}

/**
 * Analyzes which lectures in the current timetable are affected by a new disruption,
 * explicitly detecting if any previously repaired lecture is invalidated.
 */
export function analyzeDisruptionImpact(
  currentLectures: readonly Lecture[],
  disruption: Disruption
): ImpactAnalysis {
  const directlyAffectedLectureIds: string[] = [];
  const invalidatedPriorFixLectureIds: string[] = [];
  const unaffectedLectureIds: string[] = [];

  for (const lecture of currentLectures) {
    if (isLectureAffectedByDisruption(lecture, disruption)) {
      directlyAffectedLectureIds.push(lecture.id);
      if (lecture.wasPreviouslyRepaired || lecture.status === "changed") {
        invalidatedPriorFixLectureIds.push(lecture.id);
      }
    } else {
      unaffectedLectureIds.push(lecture.id);
    }
  }

  const rangeLabel = formatTimeRange(disruption.startTime, disruption.endTime);
  let summary: string;

  if (directlyAffectedLectureIds.length === 0) {
    summary = `${disruption.resourceName} is unavailable ${rangeLabel}, which affects 0 currently scheduled lectures.`;
  } else if (invalidatedPriorFixLectureIds.length > 0) {
    summary = `${disruption.resourceName} unavailable ${rangeLabel} affects ${directlyAffectedLectureIds.length} lecture(s) and invalidates ${invalidatedPriorFixLectureIds.length} earlier repair(s).`;
  } else {
    summary = `${disruption.resourceName} unavailable ${rangeLabel} directly affects ${directlyAffectedLectureIds.length} lecture(s).`;
  }

  return {
    disruption,
    directlyAffectedLectureIds,
    invalidatedPriorFixLectureIds,
    unaffectedLectureIds,
    summary,
  };
}
