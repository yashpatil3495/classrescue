import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isVerifiedCoordinator,
  requireCoordinator,
  requireCoordinatorWrite,
  resolveUserRole,
  setSessionResolverForTesting,
} from "../src/lib/auth";
import { GET as getHistory } from "../src/app/api/history/route";
import {
  GET as getProposals,
  POST as postProposal,
} from "../src/app/api/proposals/route";
import { GET as getProposalById } from "../src/app/api/proposals/[id]/route";
import { POST as postApplyProposal } from "../src/app/api/proposals/[id]/apply/route";
import { GET as getDisruptions } from "../src/app/api/disruptions/route";
import { GET as getDisruptionById } from "../src/app/api/disruptions/[id]/route";
import { POST as postDemoReset } from "../src/app/api/demo/reset/route";
import { POST as postFaculty } from "../src/app/api/faculty/route";
import {
  PATCH as patchFaculty,
  DELETE as deleteFaculty,
} from "../src/app/api/faculty/[id]/route";
import { POST as postRoom } from "../src/app/api/rooms/route";
import { POST as postClass } from "../src/app/api/classes/route";
import { POST as postLecture } from "../src/app/api/lectures/route";
import { POST as postParse } from "../src/app/api/parse-disruption/route";
import { GET as getAuthProxy } from "../src/app/api/auth/[...path]/route";
import { GET as getAuthMe } from "../src/app/api/auth/me/route";
import { sanitizeFaculty, sanitizeRoom } from "../src/lib/repo";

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

function makeReq(path: string, method = "GET", body?: unknown, origin?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (origin) headers["Origin"] = origin;
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("Step 4: Neon Auth & verified coordinator authorization", () => {
  it("isVerifiedCoordinator requires verified email present in COORDINATOR_EMAILS", () => {
    const allow = new Set(["coord@college.edu"]);

    assert.equal(isVerifiedCoordinator(null, allow), false);
    assert.equal(
      isVerifiedCoordinator(
        { id: "1", email: "coord@college.edu", emailVerified: false },
        allow
      ),
      false
    );
    assert.equal(
      isVerifiedCoordinator(
        { id: "2", email: "student@college.edu", emailVerified: true },
        allow
      ),
      false
    );
    assert.equal(
      isVerifiedCoordinator(
        { id: "3", email: "coord@college.edu", emailVerified: true },
        new Set()
      ),
      false,
      "Empty allowlist must fail closed"
    );
    assert.equal(
      isVerifiedCoordinator(
        { id: "4", email: "  COORD@college.edu ", emailVerified: true },
        allow
      ),
      true
    );
  });

  it("requireCoordinator & requireCoordinatorWrite enforce 401/403 and CSRF origin check", async () => {
    await withEnv({ COORDINATOR_EMAILS: "coord@college.edu" }, async () => {
      try {
        // 1. Logged out -> 401
        setSessionResolverForTesting(async () => null);
        const loggedOut = await requireCoordinator(makeReq("/api/history"));
        assert.equal(loggedOut.ok, false);
        assert.equal(loggedOut.response.status, 401);

        // 2. Unverified coordinator email -> 403
        setSessionResolverForTesting(async () => ({
          user: { id: "u1", email: "coord@college.edu", emailVerified: false },
          sessionId: "s1",
          expiresAt: null,
        }));
        const unverified = await requireCoordinator(makeReq("/api/history"));
        assert.equal(unverified.ok, false);
        assert.equal(unverified.response.status, 403);

        // 3. Verified non-coordinator -> 403
        setSessionResolverForTesting(async () => ({
          user: { id: "u2", email: "outsider@example.com", emailVerified: true },
          sessionId: "s2",
          expiresAt: null,
        }));
        const outsider = await requireCoordinator(makeReq("/api/history"));
        assert.equal(outsider.ok, false);
        assert.equal(outsider.response.status, 403);

        // 4. Verified coordinator with cross-site Origin -> 403
        setSessionResolverForTesting(async () => ({
          user: { id: "u3", email: "coord@college.edu", emailVerified: true },
          sessionId: "s3",
          expiresAt: null,
        }));
        const csrf = await requireCoordinatorWrite(
          makeReq("/api/faculty", "POST", { name: "X" }, "https://evil.example")
        );
        assert.equal(csrf.ok, false);
        assert.equal(csrf.response.status, 403);

        // 5. Verified coordinator with same-origin -> allowed
        const allowed = await requireCoordinatorWrite(
          makeReq("/api/faculty", "POST", { name: "X" }, "http://localhost:3000")
        );
        assert.equal(allowed.ok, true);
        assert.equal(allowed.session.user.email, "coord@college.edu");
      } finally {
        setSessionResolverForTesting(null);
      }
    });
  });

  it("logged-out user gets 401 on ALL private read APIs and ALL write APIs", async () => {
    await withEnv({ COORDINATOR_EMAILS: "coord@college.edu" }, async () => {
      setSessionResolverForTesting(async () => null);
      try {
        const calls = [
          getHistory(makeReq("/api/history")),
          getProposals(makeReq("/api/proposals")),
          getProposalById(makeReq("/api/proposals/b1"), {
            params: Promise.resolve({ id: "b1" }),
          }),
          getDisruptions(makeReq("/api/disruptions")),
          getDisruptionById(makeReq("/api/disruptions/d1"), {
            params: Promise.resolve({ id: "d1" }),
          }),
          postFaculty(makeReq("/api/faculty", "POST", { name: "Test" })),
          patchFaculty(makeReq("/api/faculty/patil", "PATCH", { name: "Test" }), {
            params: Promise.resolve({ id: "patil" }),
          }),
          deleteFaculty(makeReq("/api/faculty/patil", "DELETE"), {
            params: Promise.resolve({ id: "patil" }),
          }),
          postRoom(makeReq("/api/rooms", "POST", { name: "404", kind: "classroom" })),
          postClass(makeReq("/api/classes", "POST", { name: "TY-A" })),
          postLecture(makeReq("/api/lectures", "POST", {})),
          postParse(makeReq("/api/parse-disruption", "POST", { message: "test" })),
          postProposal(makeReq("/api/proposals", "POST", { message: "test" })),
          postApplyProposal(makeReq("/api/proposals/opt-1/apply", "POST"), {
            params: Promise.resolve({ id: "opt-1" }),
          }),
          postDemoReset(makeReq("/api/demo/reset", "POST")),
        ];

        for (const p of calls) {
          const res = await p;
          assert.equal(res.status, 401);
        }
      } finally {
        setSessionResolverForTesting(null);
      }
    });
  });

  it("verified non-coordinator user gets 403 on ALL private read APIs and ALL write APIs", async () => {
    await withEnv({ COORDINATOR_EMAILS: "coord@college.edu" }, async () => {
      setSessionResolverForTesting(async () => ({
        user: { id: "u-noncoord", email: "random@example.com", emailVerified: true },
        sessionId: "s-noncoord",
        expiresAt: null,
      }));
      try {
        const calls = [
          getHistory(makeReq("/api/history")),
          getProposals(makeReq("/api/proposals")),
          getProposalById(makeReq("/api/proposals/b1"), {
            params: Promise.resolve({ id: "b1" }),
          }),
          getDisruptions(makeReq("/api/disruptions")),
          getDisruptionById(makeReq("/api/disruptions/d1"), {
            params: Promise.resolve({ id: "d1" }),
          }),
          postFaculty(makeReq("/api/faculty", "POST", { name: "Test" })),
          patchFaculty(makeReq("/api/faculty/patil", "PATCH", { name: "Test" }), {
            params: Promise.resolve({ id: "patil" }),
          }),
          deleteFaculty(makeReq("/api/faculty/patil", "DELETE"), {
            params: Promise.resolve({ id: "patil" }),
          }),
          postRoom(makeReq("/api/rooms", "POST", { name: "404", kind: "classroom" })),
          postClass(makeReq("/api/classes", "POST", { name: "TY-A" })),
          postLecture(makeReq("/api/lectures", "POST", {})),
          postParse(makeReq("/api/parse-disruption", "POST", { message: "test" })),
          postProposal(makeReq("/api/proposals", "POST", { message: "test" })),
          postApplyProposal(makeReq("/api/proposals/opt-1/apply", "POST"), {
            params: Promise.resolve({ id: "opt-1" }),
          }),
          postDemoReset(makeReq("/api/demo/reset", "POST")),
        ];

        for (const p of calls) {
          const res = await p;
          assert.equal(res.status, 403);
        }
      } finally {
        setSessionResolverForTesting(null);
      }
    });
  });

  it("GET /api/auth/me accurately distinguishes logged-out, viewer, unverified, and coordinator roles", async () => {
    await withEnv({ COORDINATOR_EMAILS: "coord@college.edu" }, async () => {
      try {
        setSessionResolverForTesting(async () => null);
        const r1 = await (await getAuthMe(makeReq("/api/auth/me"))).json();
        assert.equal(r1.authenticated, false);
        assert.equal(r1.role, null);
        assert.equal(r1.isCoordinator, false);
        assert.equal(r1.user, null);

        // Verified open sign-up user -> viewer
        setSessionResolverForTesting(async () => ({
          user: { id: "u2", email: "other@example.com", emailVerified: true },
          sessionId: "s2",
          expiresAt: null,
        }));
        const r2 = await (await getAuthMe(makeReq("/api/auth/me"))).json();
        assert.equal(r2.authenticated, true);
        assert.equal(r2.role, "viewer");
        assert.equal(r2.isCoordinator, false);

        // Unverified email even if listed in COORDINATOR_EMAILS -> still viewer
        assert.equal(
          resolveUserRole(
            { id: "u-unv", email: "coord@college.edu", emailVerified: false },
            new Set(["coord@college.edu"])
          ),
          "viewer"
        );

        // Verified email in COORDINATOR_EMAILS -> coordinator
        setSessionResolverForTesting(async () => ({
          user: { id: "u3", email: "coord@college.edu", emailVerified: true },
          sessionId: "s3",
          expiresAt: null,
        }));
        const r3 = await (await getAuthMe(makeReq("/api/auth/me"))).json();
        assert.equal(r3.authenticated, true);
        assert.equal(r3.role, "coordinator");
        assert.equal(r3.isCoordinator, true);
      } finally {
        setSessionResolverForTesting(null);
      }
    });
  });

  it("auth proxy rejects non-allowlisted paths with 404", async () => {
    await withEnv({ NEON_AUTH_BASE_URL: "https://example.invalid/auth" }, async () => {
      const res = await getAuthProxy(makeReq("/api/auth/admin/delete-all"), {
        params: Promise.resolve({ path: ["admin", "delete-all"] }),
      });
      assert.equal(res.status, 404);
    });
  });

  it("faculty and room sanitizers hide aliases and qualifiedSubjects from non-coordinators", () => {
    const sampleFaculty = {
      id: "patil",
      name: "Patil",
      aliases: ["patil sir", "prof patil"],
      qualifiedSubjects: ["DSA", "OS"],
      availabilityWindows: [{ startTime: 600, endTime: 660 }],
      isOriginallyScheduled: true,
    };
    const pubFac = sanitizeFaculty(sampleFaculty, false);
    assert.deepEqual(pubFac.aliases, []);
    assert.equal("qualifiedSubjects" in pubFac, false);
    assert.equal(pubFac.name, "Patil");

    const coordFac = sanitizeFaculty(sampleFaculty, true);
    assert.deepEqual(coordFac.aliases, ["patil sir", "prof patil"]);
    assert.deepEqual(coordFac.qualifiedSubjects, ["DSA", "OS"]);

    const sampleRoom = {
      id: "lab-2",
      name: "Lab 2",
      kind: "lab" as const,
      aliases: ["lab 2", "computer lab 2"],
      availabilityWindows: [],
      isOriginallyScheduled: true,
    };
    const pubRoom = sanitizeRoom(sampleRoom, false);
    assert.deepEqual(pubRoom.aliases, []);
    assert.equal(pubRoom.name, "Lab 2");
    assert.equal(pubRoom.kind, "lab");

    const coordRoom = sanitizeRoom(sampleRoom, true);
    assert.deepEqual(coordRoom.aliases, ["lab 2", "computer lab 2"]);
  });
});
