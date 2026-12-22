export type ResourceType = "faculty" | "room";

export type RoomKind = "classroom" | "lab";

/**
 * Half-open time interval represented as minutes since midnight.
 * Example: 10:00 AM - 11:00 AM => { startTime: 600, endTime: 660 }.
 */
export interface TimeWindow {
  startTime: number;
  endTime: number;
}

export interface Faculty {
  id: string;
  name: string;
  /** Honorific-friendly aliases for natural language matching */
  aliases: string[];
  /**
   * Explicitly listed additional availability windows from the timetable specification.
   * Existing valid timetable assignments are respected separately.
   */
  availabilityWindows: TimeWindow[];
  /**
   * Extensible field for subject-specific eligibility.
   * Undefined/empty indicates no subject restriction (MVP documented assumption).
   */
  qualifiedSubjects?: string[];
  isOriginallyScheduled: boolean;
}

export interface Room {
  id: string;
  name: string;
  kind: RoomKind;
  aliases: string[];
  /**
   * Explicitly listed additional availability windows from the timetable specification.
   * Existing valid timetable assignments are respected separately.
   */
  availabilityWindows: TimeWindow[];
  isOriginallyScheduled: boolean;
}

export type LectureStatus = "unchanged" | "changed" | "unresolved";

export interface Lecture {
  id: string;
  className: string;
  subject: string;
  requiresLab: boolean;
  /** Current active assignment (may equal original assignment) */
  startTime: number;
  endTime: number;
  facultyId: string;
  roomId: string;
  /** Immutable original timetable values */
  originalStartTime: number;
  originalEndTime: number;
  originalFacultyId: string;
  originalRoomId: string;
  status: LectureStatus;
  /** Optional ID of the disruption that last modified or unresolved this lecture */
  lastModifiedByDisruptionId?: string;
  /** Optional human-readable explanation of latest change or unresolved reason */
  lastChangeReason?: string;
  /** True if this lecture was previously repaired by an earlier disruption */
  wasPreviouslyRepaired?: boolean;
}

export interface Disruption {
  id: string;
  rawMessage: string;
  resourceType: ResourceType;
  resourceId: string;
  resourceName: string;
  startTime: number;
  endTime: number;
  reason?: string;
  source: ParseSource;
  providerLabel: string;
  createdAt: string;
}

export type ParseSource = "ai" | "fallback";

export interface ParsedDisruptionPayload {
  resourceType: ResourceType | null;
  resourceId: string | null;
  startTime: number | null;
  endTime: number | null;
  needsClarification: boolean;
  clarificationQuestion: string | null;
  reason?: string | null;
}

export interface ParseDisruptionResponse {
  ok: boolean;
  source: ParseSource;
  providerLabel: string;
  /** Explains why fallback was used when source === "fallback" */
  fallbackReason?: string;
  /** Error message when parsing failed validation (e.g. unknown resource) */
  error?: string;
  parsed: ParsedDisruptionPayload;
  /** Validation warnings or notes */
  warnings: string[];
}

export type ConflictType =
  | "faculty_overlap"
  | "room_overlap"
  | "class_overlap"
  | "lab_room_mismatch"
  | "resource_unavailable"
  | "disruption_violation"
  | "outside_window"
  | "unknown_resource"
  | "unresolved_lecture";

export interface ValidationIssue {
  id: string;
  type: ConflictType;
  severity: "error" | "warning";
  message: string;
  lectureIds: string[];
  resourceId?: string;
  timeWindow?: TimeWindow;
}

export interface ValidationResult {
  isValid: boolean;
  /** True when zero hard scheduling conflicts exist (unresolved lectures are reported separately) */
  hasHardConflicts: boolean;
  issues: ValidationIssue[];
  hardConflicts: ValidationIssue[];
  unresolvedIssues: ValidationIssue[];
  checkedLectureCount: number;
}

export type ChangedField = "time" | "faculty" | "room" | "status";

export interface LectureChangeProposal {
  lectureId: string;
  className: string;
  subject: string;
  requiresLab: boolean;
  outcome: "changed" | "unchanged" | "unresolved";
  changedFields: ChangedField[];
  before: {
    startTime: number;
    endTime: number;
    facultyId: string;
    roomId: string;
    status: LectureStatus;
  };
  after: {
    startTime: number;
    endTime: number;
    facultyId: string;
    roomId: string;
    status: LectureStatus;
  };
  explanation: string;
  invalidatedEarlierFix: boolean;
}

export interface ImpactAnalysis {
  disruption: Disruption;
  directlyAffectedLectureIds: string[];
  invalidatedPriorFixLectureIds: string[];
  unaffectedLectureIds: string[];
  summary: string;
}

export interface RescueProposal {
  id: string;
  disruption: Disruption;
  impact: ImpactAnalysis;
  proposedLectures: Lecture[];
  changes: LectureChangeProposal[];
  unresolvedLectureIds: string[];
  validation: ValidationResult;
  createdAt: string;
  /** Number of backtracking nodes explored for transparency */
  searchNodesExplored: number;
  usedSecondaryDisplacement: boolean;
  /** Lecture IDs not directly hit by the disruption that were relocated in Pass 2 */
  secondaryRelocatedLectureIds?: string[];
}

export interface StudentNotice {
  id: string;
  disruptionId: string;
  lectureId: string;
  className: string;
  subject: string;
  status: "rescheduled" | "substitute" | "room_changed" | "updated" | "unresolved";
  originalTimeRange: string;
  updatedTimeRange: string | null;
  originalFaculty: string;
  updatedFaculty: string | null;
  originalRoom: string;
  updatedRoom: string | null;
  summaryText: string;
  copyText: string;
  createdAt: string;
}

export interface ActivityHistoryEntry {
  id: string;
  timestamp: string;
  type: "disruption_applied" | "demo_reset";
  disruptionId?: string;
  rawMessage?: string;
  resourceSummary?: string;
  timeRange?: string;
  parseSource?: ParseSource;
  providerLabel?: string;
  affectedCount: number;
  resolvedCount: number;
  unresolvedCount: number;
  changesSummary: string[];
  validationPassed: boolean;
  notes?: string;
}

export interface AppState {
  version: number;
  lectures: Lecture[];
  activeDisruptions: Disruption[];
  notices: StudentNotice[];
  history: ActivityHistoryEntry[];
  lastUpdatedAt: string;
}

export interface TimetableConfig {
  dayStart: number;
  dayEnd: number;
  slotDurationMinutes: number;
  slots: TimeWindow[];
}
