import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { requireWriteAccess } from "../src/lib/api-guard";
import { setSessionResolverForTesting } from "../src/lib/auth";
import {
  classCreateSchema,
  disruptionCreateSchema,
  facultyCreateSchema,
  facultyUpdateSchema,
  historyCreateSchema,
  lectureCreateSchema,
  noticeCreateSchema,
  parseDisruptionRequestSchema,
  roomCreateSchema,
  timeWindowSchema,
  toSlug,
} from "../src/lib/schemas";
import { getAiProviderStatus } from "../src/lib/ai-adapter";
import { POST as postFaculty } from "../src/app/api/faculty/route";
import {
  PATCH as patchFaculty,
  DELETE as deleteFaculty,
} from "../src/app/api/faculty/[id]/route";
import { POST as postRoom } from "../src/app/api/rooms/route";
import { POST as postClass } from "../src/app/api/classes/route";
import { POST as postLecture } from "../src/app/api/lectures/route";
import { POST as postProposal } from "../src/app/api/proposals/route";
import { POST as postApplyProposal } from "../src/app/api/proposals/[id]/apply/route";
import { POST as postDemoReset } from "../src/app/api/demo/reset/route";
import * as noticesRoute from "../src/app/api/notices/route";
import * as historyRoute from "../src/app/api/history/route";
import * as disruptionsRoute from "../src/app/api/disruptions/route";
import * as disruptionByIdRoute from "../src/app/api/disruptions/[id]/route";
import { POST as postParse } from "../src/app/api/parse-disruption/route";

function withEnv(
  vars: Record<string, string | undefined>,
  fn: () => Promise<void> | void
) {
  const prev: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    prev[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  const restore = () => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
  const result = fn();
  if (result && typeof (result as Promise<void>).then === "function") {
    return (result as Promise<void>).finally(restore);
  }
  restore();
  return undefined;
}

function makeJsonReq(body: unknown, method = "POST"): Request {
  return new Request("http://localhost:3000/api/test", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("Step 2/4: API validation schemas & coordinator write-API guard", () => {
  it("requireWriteAccess blocks unauthenticated writes (401) and allows verified coordinator", async () => {
    await withEnv({ COORDINATOR_EMAILS: "coord@college.edu" }, async () => {
      try {
        setSessionResolverForTesting(async () => null);
        const blocked = await requireWriteAccess(makeJsonReq({ name: "Test" }));
        assert.equal(blocked.ok, false);
        assert.equal(blocked.response.status, 401);

        setSessionResolverForTesting(async () => ({
          user: { id: "c1", email: "coord@college.edu", emailVerified: true },
          sessionId: "s1",
          expiresAt: null,
        }));
        const allowed = await requireWriteAccess(makeJsonReq({ name: "Test" }));
        assert.equal(allowed.ok, true);
      } finally {
        setSessionResolverForTesting(null);
      }
    });
  });

  it("all write API route handlers return 401 when logged out before touching DB", async () => {
    await withEnv({ COORDINATOR_EMAILS: "coord@college.edu" }, async () => {
      setSessionResolverForTesting(async () => null);
      try {
        const checks = [
          postFaculty(makeJsonReq({ name: "Test" })),
          patchFaculty(makeJsonReq({ name: "Test" }, "PATCH"), {
            params: Promise.resolve({ id: "patil" }),
          }),
          deleteFaculty(
            new Request("http://localhost:3000/api/faculty/patil", {
              method: "DELETE",
            }),
            { params: Promise.resolve({ id: "patil" }) }
          ),
          postRoom(makeJsonReq({ name: "404", kind: "classroom" })),
          postClass(makeJsonReq({ name: "TY-A" })),
          postLecture(
            makeJsonReq({
              className: "SY-A",
              subject: "OS",
              requiresLab: false,
              startTime: 600,
              endTime: 660,
              facultyId: "patil",
              roomId: "room-301",
            })
          ),
          postProposal(makeJsonReq({ message: "Patil sir is on leave after 11" })),
          postApplyProposal(
            new Request("http://localhost:3000/api/proposals/opt-1/apply", {
              method: "POST",
            }),
            { params: Promise.resolve({ id: "opt-1" }) }
          ),
          postDemoReset(makeJsonReq({})),
          postParse(makeJsonReq({ message: "Patil sir is absent" })),
        ];

        for (const promise of checks) {
          const res = await promise;
          assert.equal(res.status, 401);
          const json = (await res.json()) as { ok: boolean; error: string };
          assert.equal(json.ok, false);
        }
      } finally {
        setSessionResolverForTesting(null);
      }
    });
  });

  it("route handlers reject malformed JSON and invalid Zod input with 400 when authorized", async () => {
    await withEnv({ COORDINATOR_EMAILS: "coord@college.edu" }, async () => {
      setSessionResolverForTesting(async () => ({
        user: { id: "c1", email: "coord@college.edu", emailVerified: true },
        sessionId: "s1",
        expiresAt: null,
      }));
      try {
        const badJsonRes = await postFaculty(
          new Request("http://localhost:3000/api/faculty", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{not json",
          })
        );
        assert.equal(badJsonRes.status, 400);

        const badWindowRes = await postLecture(
          makeJsonReq({
            className: "SY-A",
            subject: "DSA",
            requiresLab: false,
            startTime: 720,
            endTime: 660,
            facultyId: "patil",
            roomId: "room-301",
          })
        );
        assert.equal(badWindowRes.status, 400);
        const body = (await badWindowRes.json()) as {
          ok: boolean;
          issues: Array<{ path: string; message: string }>;
        };
        assert.equal(body.ok, false);
        assert.ok(body.issues.length > 0);

        const longMsgRes = await postParse(
          makeJsonReq({ message: "x".repeat(501) })
        );
        assert.equal(longMsgRes.status, 400);
      } finally {
        setSessionResolverForTesting(null);
      }
    });
  });

  it("Zod schemas validate all entity payloads strictly", () => {
    assert.equal(
      timeWindowSchema.safeParse({ startTime: 600, endTime: 660 }).success,
      true
    );
    assert.equal(
      timeWindowSchema.safeParse({ startTime: 660, endTime: 660 }).success,
      false
    );
    assert.equal(
      timeWindowSchema.safeParse({ startTime: -5, endTime: 660 }).success,
      false
    );

    assert.equal(
      facultyCreateSchema.safeParse({ name: "Mehta", aliases: ["mehta sir"] })
        .success,
      true
    );
    assert.equal(facultyCreateSchema.safeParse({ name: "   " }).success, false);
    assert.equal(
      facultyCreateSchema.safeParse({ id: "bad id!", name: "Mehta" }).success,
      false
    );
    assert.equal(facultyUpdateSchema.safeParse({}).success, false);

    assert.equal(
      roomCreateSchema.safeParse({ name: "Lab 3", kind: "lab" }).success,
      true
    );
    assert.equal(
      roomCreateSchema.safeParse({ name: "Lab 3", kind: "auditorium" }).success,
      false
    );

    assert.equal(classCreateSchema.safeParse({ name: "TY-B" }).success, true);
    assert.equal(classCreateSchema.safeParse({ name: "" }).success, false);

    assert.equal(
      lectureCreateSchema.safeParse({
        className: "SY-A",
        subject: "DBMS",
        requiresLab: true,
        startTime: 600,
        endTime: 660,
        facultyId: "kulkarni",
        roomId: "lab-1",
      }).success,
      true
    );
    assert.equal(
      disruptionCreateSchema.safeParse({
        rawMessage: "Room 302 unavailable",
        resourceType: "room",
        resourceId: "room-302",
        startTime: 720,
        endTime: 660,
      }).success,
      false
    );
    assert.equal(
      noticeCreateSchema.safeParse({
        disruptionId: "d1",
        lectureId: "l1",
        className: "SY-A",
        subject: "DSA",
        status: "invalid_status",
        originalTimeRange: "10–11",
        originalFaculty: "Patil",
        originalRoom: "301",
        summaryText: "x",
        copyText: "x",
      }).success,
      false
    );
    assert.equal(
      historyCreateSchema.safeParse({ type: "demo_reset", affectedCount: -1 })
        .success,
      false
    );
    assert.equal(
      parseDisruptionRequestSchema.safeParse({ message: "  " }).success,
      false
    );
    assert.equal(
      parseDisruptionRequestSchema.safeParse({ message: "a".repeat(501) })
        .success,
      false
    );
  });

  it("getAiProviderStatus never discloses exact model name publicly", () => {
    withEnv(
      {
        AI_PROVIDER: "openai-compatible",
        AI_API_KEY: "dummy-not-a-real-key",
        AI_API_URL: "https://example.invalid/v1/chat/completions",
        AI_MODEL: "secret-model-name-123",
      },
      () => {
        const status = getAiProviderStatus();
        assert.equal(status.configured, true);
        assert.equal(status.mode, "ai");
        assert.doesNotMatch(status.providerLabel, /secret-model-name-123/);
      }
    );
  });

  it("direct client POST/PATCH routes for notices, history, and disruptions are removed", () => {
    assert.equal("POST" in noticesRoute, false);
    assert.equal("POST" in historyRoute, false);
    assert.equal("POST" in disruptionsRoute, false);
    assert.equal("PATCH" in disruptionByIdRoute, false);
  });

  it("toSlug normalizes identifiers safely", () => {
    assert.equal(toSlug("SY-A Lab 1!"), "sy-a-lab-1");
    assert.equal(toSlug("  Prof. Deshmukh  "), "prof-deshmukh");
  });
});
