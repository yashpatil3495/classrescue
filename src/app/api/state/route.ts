import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-guard";
import { getAuthSession, resolveUserRole } from "@/lib/auth";
import { loadCatalogFromDb } from "@/lib/repo";
import { validateTimetable } from "@/lib/validator";

/**
 * Returns live application state scoped strictly to caller authorization:
 *   - Verified coordinator: full state including disruptions, history, aliases, configVersion, user.
 *   - Unauthenticated / non-coordinator: public schedule & notices ONLY (no disruptions,
 *     no history, no user info, no aliases/qualifications, no internal change reasons/versions).
 */
export async function GET(request: Request) {
  try {
    const [session, snapshot] = await Promise.all([
      getAuthSession(request),
      loadCatalogFromDb(),
    ]);

    const role = resolveUserRole(session?.user);
    const coordinator = role === "coordinator";
    const validation = validateTimetable(
      snapshot.lectures,
      snapshot.activeDisruptions,
      {
        faculty: snapshot.faculty,
        rooms: snapshot.rooms,
        config: snapshot.config,
      }
    );

    const headers = { "Cache-Control": "no-store" };

    if (!coordinator || !session) {
      return NextResponse.json(
        {
          ok: true,
          authenticated: Boolean(session),
          role,
          isCoordinator: false,
          emailVerified: session?.user.emailVerified ?? false,
          user: session
            ? {
                email: session.user.email,
                name: session.user.name ?? null,
                emailVerified: session.user.emailVerified,
              }
            : null,
          config: snapshot.config,
          configVersion: null,
          faculty: snapshot.faculty.map((f) => ({
            id: f.id,
            name: f.name,
            aliases: [],
            availabilityWindows: f.availabilityWindows,
            isOriginallyScheduled: f.isOriginallyScheduled,
          })),
          rooms: snapshot.rooms.map((r) => ({
            id: r.id,
            name: r.name,
            kind: r.kind,
            aliases: [],
            availabilityWindows: r.availabilityWindows,
            isOriginallyScheduled: r.isOriginallyScheduled,
          })),
          classes: snapshot.classes,
          lectures: snapshot.lectures.map((l) => ({
            id: l.id,
            className: l.className,
            subject: l.subject,
            requiresLab: l.requiresLab,
            startTime: l.startTime,
            endTime: l.endTime,
            facultyId: l.facultyId,
            roomId: l.roomId,
            originalStartTime: l.originalStartTime,
            originalEndTime: l.originalEndTime,
            originalFacultyId: l.originalFacultyId,
            originalRoomId: l.originalRoomId,
            status: l.status,
          })),
          // Private coordinator data strictly omitted for non-coordinators
          activeDisruptions: [],
          history: [],
          notices: snapshot.notices.map((n) => ({
            id: n.id,
            disruptionId: "",
            lectureId: n.lectureId,
            className: n.className,
            subject: n.subject,
            status: n.status,
            originalTimeRange: n.originalTimeRange,
            updatedTimeRange: n.updatedTimeRange,
            originalFaculty: n.originalFaculty,
            updatedFaculty: n.updatedFaculty,
            originalRoom: n.originalRoom,
            updatedRoom: n.updatedRoom,
            summaryText: n.summaryText,
            copyText: n.copyText,
            createdAt: n.createdAt,
          })),
          validation: {
            isValid: validation.isValid,
            hasHardConflicts: validation.hasHardConflicts,
            issues: [],
            hardConflicts: validation.hardConflicts.map((i) => ({
              id: i.id,
              type: i.type,
              severity: i.severity,
              message: "Scheduling conflict detected.",
              lectureIds: [],
            })),
            unresolvedIssues: validation.unresolvedIssues.map((i) => ({
              id: i.id,
              type: i.type,
              severity: i.severity,
              message: "Lecture pending update.",
              lectureIds: [],
            })),
            checkedLectureCount: validation.checkedLectureCount,
          },
        },
        { headers }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        authenticated: true,
        role: "coordinator",
        isCoordinator: true,
        emailVerified: true,
        user: {
          id: session.user.id,
          email: session.user.email,
          name: session.user.name ?? null,
          emailVerified: true,
        },
        ...snapshot,
        validation,
      },
      { headers }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
