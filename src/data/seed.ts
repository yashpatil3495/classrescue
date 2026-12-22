import type {
  AppState,
  Faculty,
  Lecture,
  Room,
  TimetableConfig,
} from "@/types/domain";

/**
 * Supported timetable window: 10:00 AM (600) to 1:00 PM (780), 60-minute slots.
 */
export const TIMETABLE_CONFIG: TimetableConfig = {
  dayStart: 600,
  dayEnd: 780,
  slotDurationMinutes: 60,
  slots: [
    { startTime: 600, endTime: 660 }, // 10–11 AM
    { startTime: 660, endTime: 720 }, // 11–12 PM
    { startTime: 720, endTime: 780 }, // 12–1 PM
  ],
};

/**
 * Exact faculty roster and explicit additional availability windows.
 * Note: Faculty subject qualifications are NOT provided in the problem statement.
 * For MVP, any available faculty member is treated as an eligible substitute.
 * The `qualifiedSubjects` field on Faculty keeps the model extensible.
 */
export const FACULTY_ROSTER: readonly Faculty[] = [
  {
    id: "patil",
    name: "Patil",
    aliases: ["patil", "patil sir", "prof patil", "prof. patil"],
    availabilityWindows: [],
    isOriginallyScheduled: true,
  },
  {
    id: "joshi",
    name: "Joshi",
    aliases: ["joshi", "joshi sir", "prof joshi", "prof. joshi"],
    availabilityWindows: [{ startTime: 600, endTime: 720 }], // 10 AM–12 PM
    isOriginallyScheduled: true,
  },
  {
    id: "deshmukh",
    name: "Deshmukh",
    aliases: ["deshmukh", "deshmukh sir", "prof deshmukh", "prof. deshmukh"],
    availabilityWindows: [{ startTime: 660, endTime: 780 }], // 11 AM–1 PM
    isOriginallyScheduled: false,
  },
  {
    id: "kulkarni",
    name: "Kulkarni",
    aliases: [
      "kulkarni",
      "kulkarni sir",
      "kulkarni ma'am",
      "kulkarni madam",
      "prof kulkarni",
      "prof. kulkarni",
    ],
    availabilityWindows: [{ startTime: 720, endTime: 780 }], // 12 PM–1 PM
    isOriginallyScheduled: true,
  },
];

/**
 * Exact room and lab inventory and explicit additional availability windows.
 * Do not invent additional classrooms, labs, or availability.
 */
export const ROOM_INVENTORY: readonly Room[] = [
  {
    id: "room-301",
    name: "301",
    kind: "classroom",
    aliases: ["301", "room 301", "classroom 301", "rm 301"],
    availabilityWindows: [],
    isOriginallyScheduled: true,
  },
  {
    id: "room-302",
    name: "302",
    kind: "classroom",
    aliases: ["302", "room 302", "classroom 302", "rm 302"],
    availabilityWindows: [],
    isOriginallyScheduled: true,
  },
  {
    id: "room-303",
    name: "303",
    kind: "classroom",
    aliases: ["303", "room 303", "classroom 303", "rm 303"],
    availabilityWindows: [{ startTime: 600, endTime: 780 }], // 10 AM–1 PM
    isOriginallyScheduled: false,
  },
  {
    id: "lab-1",
    name: "Lab 1",
    kind: "lab",
    aliases: ["lab 1", "lab1", "laboratory 1", "computer lab 1"],
    availabilityWindows: [{ startTime: 720, endTime: 780 }], // 12 PM–1 PM
    isOriginallyScheduled: false,
  },
  {
    id: "lab-2",
    name: "Lab 2",
    kind: "lab",
    aliases: ["lab 2", "lab2", "laboratory 2", "computer lab 2"],
    availabilityWindows: [],
    isOriginallyScheduled: true,
  },
];

/**
 * Exact original timetable from the problem statement.
 */
export const INITIAL_LECTURES: readonly Lecture[] = [
  {
    id: "lec-sya-dsa",
    className: "SY-A",
    subject: "DSA",
    requiresLab: false,
    startTime: 600,
    endTime: 660,
    facultyId: "patil",
    roomId: "room-301",
    originalStartTime: 600,
    originalEndTime: 660,
    originalFacultyId: "patil",
    originalRoomId: "room-301",
    status: "unchanged",
  },
  {
    id: "lec-sya-dbms-lab",
    className: "SY-A",
    subject: "DBMS Lab",
    requiresLab: true,
    startTime: 660,
    endTime: 720,
    facultyId: "kulkarni",
    roomId: "lab-2",
    originalStartTime: 660,
    originalEndTime: 720,
    originalFacultyId: "kulkarni",
    originalRoomId: "lab-2",
    status: "unchanged",
  },
  {
    id: "lec-syb-dsa",
    className: "SY-B",
    subject: "DSA",
    requiresLab: false,
    startTime: 660,
    endTime: 720,
    facultyId: "patil",
    roomId: "room-302",
    originalStartTime: 660,
    originalEndTime: 720,
    originalFacultyId: "patil",
    originalRoomId: "room-302",
    status: "unchanged",
  },
  {
    id: "lec-syb-maths",
    className: "SY-B",
    subject: "Maths",
    requiresLab: false,
    startTime: 720,
    endTime: 780,
    facultyId: "joshi",
    roomId: "room-302",
    originalStartTime: 720,
    originalEndTime: 780,
    originalFacultyId: "joshi",
    originalRoomId: "room-302",
    status: "unchanged",
  },
];

export const EXAMPLE_DISRUPTION_MESSAGES: readonly string[] = [
  "Patil sir is on leave after 11",
  "Lab 2 PCs are down today",
  "Room 302 is unavailable from 11",
  "Deshmukh sir is absent",
  "Patil sir won't be there post 11",
];

export const APP_STATE_VERSION = 1;
export const STORAGE_KEY = "classrescue_state_v1";

export function createInitialAppState(): AppState {
  return {
    version: APP_STATE_VERSION,
    lectures: INITIAL_LECTURES.map((l) => ({ ...l })),
    activeDisruptions: [],
    notices: [],
    history: [],
    lastUpdatedAt: new Date().toISOString(),
  };
}

export function getFacultyById(id: string): Faculty | undefined {
  return FACULTY_ROSTER.find((f) => f.id === id);
}

export function getRoomById(id: string): Room | undefined {
  return ROOM_INVENTORY.find((r) => r.id === id);
}

export function getFacultyName(id: string): string {
  return getFacultyById(id)?.name ?? id;
}

export function getRoomName(id: string): string {
  return getRoomById(id)?.name ?? id;
}

export function getAllClassNames(): string[] {
  return Array.from(new Set(INITIAL_LECTURES.map((l) => l.className))).sort();
}
