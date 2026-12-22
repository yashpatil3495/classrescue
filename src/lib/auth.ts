import { NextResponse } from "next/server";

export type UserRole = "coordinator" | "viewer";

export interface AuthUser {
  id: string;
  email: string;
  name?: string | null;
  image?: string | null;
  emailVerified: boolean;
}

export interface AuthSession {
  user: AuthUser;
  sessionId: string | null;
  expiresAt: string | null;
}

export type SessionResolver = (request?: Request) => Promise<AuthSession | null>;

/**
 * Normalizes Neon Auth base URL without trailing slash.
 * Never logs or exposes this URL to clients.
 */
export function getNeonAuthBaseUrl(): string | null {
  const raw = process.env.NEON_AUTH_BASE_URL?.trim();
  if (!raw) return null;
  return raw.replace(/\/+$/, "");
}

/**
 * Parses comma-separated COORDINATOR_EMAILS env var (case-insensitive).
 * Empty/unset fails closed: nobody is treated as a coordinator.
 */
export function getCoordinatorEmails(): Set<string> {
  const raw = process.env.COORDINATOR_EMAILS ?? "";
  const list = raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return new Set(list);
}

/**
 * Strict server-side coordinator check:
 * Requires a verified email (emailVerified === true) present in COORDINATOR_EMAILS.
 */
export function isVerifiedCoordinator(
  user: AuthUser | null | undefined,
  allowList: Set<string> = getCoordinatorEmails()
): boolean {
  if (!user) return false;
  if (user.emailVerified !== true) return false;
  if (allowList.size === 0) return false;
  const normalizedEmail = user.email.trim().toLowerCase();
  if (!normalizedEmail) return false;
  return allowList.has(normalizedEmail);
}

/**
 * Derives server-side role from a Neon Auth session.
 * Open sign-up accounts and unverified emails are strictly "viewer".
 * Only verified emails present in COORDINATOR_EMAILS receive "coordinator".
 */
export function resolveUserRole(
  user: AuthUser | null | undefined,
  allowList: Set<string> = getCoordinatorEmails()
): UserRole | null {
  if (!user) return null;
  return isVerifiedCoordinator(user, allowList) ? "coordinator" : "viewer";
}

/**
 * Reads an authenticated session from Neon Auth (/get-session) using ONLY
 * the incoming request cookies (and optional OAuth session verifier).
 * Never trusts client-provided role, email, or user headers.
 */
export async function fetchNeonAuthSession(
  request?: Request
): Promise<AuthSession | null> {
  const baseUrl = getNeonAuthBaseUrl();
  if (!baseUrl) return null;

  let cookieHeader = request?.headers.get("cookie") ?? "";
  if (!cookieHeader && !request) {
    try {
      const { headers } = await import("next/headers");
      const h = await headers();
      cookieHeader = h.get("cookie") ?? "";
    } catch {
      return null;
    }
  }

  if (!cookieHeader) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${baseUrl}/get-session`, {
      method: "GET",
      headers: {
        cookie: cookieHeader,
        accept: "application/json",
      },
      cache: "no-store",
      signal: controller.signal,
    });

    if (!res.ok) return null;
    const data = (await res.json()) as {
      session?: { id?: string; expiresAt?: string } | null;
      user?: {
        id?: string;
        email?: string;
        name?: string | null;
        image?: string | null;
        emailVerified?: boolean;
      } | null;
    } | null;

    if (!data?.user?.id || !data.user.email) {
      return null;
    }

    return {
      user: {
        id: data.user.id,
        email: data.user.email,
        name: data.user.name ?? null,
        image: data.user.image ?? null,
        emailVerified: data.user.emailVerified === true,
      },
      sessionId: data.session?.id ?? null,
      expiresAt: data.session?.expiresAt ?? null,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// Injectable resolver strictly for unit/integration testing without live Neon Auth
let customSessionResolver: SessionResolver | null = null;

export function setSessionResolverForTesting(resolver: SessionResolver | null) {
  customSessionResolver = resolver;
}

export async function getAuthSession(
  request?: Request
): Promise<AuthSession | null> {
  if (customSessionResolver) {
    return customSessionResolver(request);
  }
  return fetchNeonAuthSession(request);
}

/**
 * Basic CSRF / same-origin protection for cookie-authenticated write requests.
 * Rejects browser requests whose Origin host does not match the request Host.
 */
export function assertSameOrigin(request: Request): NextResponse | null {
  const origin = request.headers.get("origin");
  if (!origin) return null;

  try {
    const originHost = new URL(origin).host.toLowerCase();
    const requestHost = (
      request.headers.get("x-forwarded-host") ??
      request.headers.get("host") ??
      new URL(request.url).host
    )
      .split(",")[0]
      ?.trim()
      .toLowerCase();

    if (requestHost && originHost !== requestHost) {
      return NextResponse.json(
        { ok: false, error: "Cross-origin write request rejected." },
        { status: 403 }
      );
    }
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid Origin header." },
      { status: 403 }
    );
  }
  return null;
}

export type CoordinatorGuardResult =
  | { ok: true; session: AuthSession }
  | { ok: false; response: NextResponse };

/**
 * Enforces coordinator access on the server:
 *   - 401 when not logged in
 *   - 403 when email is unverified
 *   - 403 when verified email is not in COORDINATOR_EMAILS
 */
export async function requireCoordinator(
  request?: Request
): Promise<CoordinatorGuardResult> {
  const session = await getAuthSession(request);
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          error: "Authentication required. Please sign in as a coordinator.",
        },
        { status: 401 }
      ),
    };
  }

  if (session.user.emailVerified !== true) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          error:
            "Email verification required before accessing coordinator tools.",
        },
        { status: 403 }
      ),
    };
  }

  if (!isVerifiedCoordinator(session.user)) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          error:
            "Access denied. This account is not listed as an authorized coordinator.",
        },
        { status: 403 }
      ),
    };
  }

  return { ok: true, session };
}

/**
 * Enforces both same-origin CSRF protection AND verified coordinator login
 * on every write API route (POST / PATCH / DELETE).
 */
export async function requireCoordinatorWrite(
  request: Request
): Promise<CoordinatorGuardResult> {
  const csrfError = assertSameOrigin(request);
  if (csrfError) {
    return { ok: false, response: csrfError };
  }
  return requireCoordinator(request);
}
