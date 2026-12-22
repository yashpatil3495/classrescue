import { NextResponse } from "next/server";
import { getNeonAuthBaseUrl } from "@/lib/auth";

const ALLOWED_AUTH_PATHS = new Set([
  "get-session",
  "sign-in/email",
  "sign-up/email",
  "sign-in/social",
  "sign-out",
  "verify-email",
  "send-verification-email",
  "forget-password",
  "reset-password",
  "callback/google",
]);

const MAX_BODY_BYTES = 16 * 1024;

function rewriteSetCookieForApp(cookie: string, isProd: boolean): string {
  // Strip upstream Domain attribute so the cookie scopes to our app origin
  const parts = cookie
    .split(";")
    .map((p) => p.trim())
    .filter((p) => !/^domain=/i.test(p));

  const hasHttpOnly = parts.some((p) => /^httponly$/i.test(p));
  const hasSameSite = parts.some((p) => /^samesite=/i.test(p));
  const hasSecure = parts.some((p) => /^secure$/i.test(p));

  if (!hasHttpOnly) parts.push("HttpOnly");
  if (!hasSameSite) parts.push("SameSite=Lax");
  if (isProd && !hasSecure) parts.push("Secure");

  return parts.join("; ");
}

function getSetCookies(headers: Headers): string[] {
  const withGetSetCookie = headers as Headers & {
    getSetCookie?: () => string[];
  };
  if (typeof withGetSetCookie.getSetCookie === "function") {
    return withGetSetCookie.getSetCookie();
  }
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

async function proxyToNeonAuth(
  request: Request,
  pathSegments: string[]
): Promise<NextResponse> {
  const baseUrl = getNeonAuthBaseUrl();
  if (!baseUrl) {
    return NextResponse.json(
      { ok: false, error: "Neon Auth is not configured on the server." },
      { status: 503 }
    );
  }

  const subPath = pathSegments.join("/");
  if (!ALLOWED_AUTH_PATHS.has(subPath)) {
    return NextResponse.json(
      { ok: false, error: "Auth endpoint not allowed." },
      { status: 404 }
    );
  }

  const incomingUrl = new URL(request.url);
  const targetUrl = new URL(`${baseUrl}/${subPath}`);
  targetUrl.search = incomingUrl.search;

  const forwardHeaders = new Headers();
  const allowedIncoming = ["cookie", "content-type", "accept", "user-agent"];
  for (const name of allowedIncoming) {
    const val = request.headers.get(name);
    if (val) forwardHeaders.set(name, val);
  }

  // Forward the app's own Origin so Better Auth callback URLs match
  const appOrigin =
    request.headers.get("origin") ??
    `${incomingUrl.protocol}//${request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? incomingUrl.host}`;
  forwardHeaders.set("origin", appOrigin);

  let body: string | undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    body = await request.text();
    if (Buffer.byteLength(body, "utf8") > MAX_BODY_BYTES) {
      return NextResponse.json(
        { ok: false, error: "Auth request body too large." },
        { status: 413 }
      );
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const upstream = await fetch(targetUrl.toString(), {
      method: request.method,
      headers: forwardHeaders,
      body,
      redirect: "manual",
      cache: "no-store",
      signal: controller.signal,
    });

    const isProd = process.env.NODE_ENV === "production";
    const responseHeaders = new Headers();
    responseHeaders.set("Cache-Control", "no-store");

    const contentType = upstream.headers.get("content-type");
    if (contentType) responseHeaders.set("Content-Type", contentType);

    const location = upstream.headers.get("location");
    if (location) responseHeaders.set("Location", location);

    for (const rawCookie of getSetCookies(upstream.headers)) {
      responseHeaders.append(
        "Set-Cookie",
        rewriteSetCookieForApp(rawCookie, isProd)
      );
    }

    const upstreamText = await upstream.text();
    return new NextResponse(upstreamText, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Unable to reach Neon Auth service." },
      { status: 502 }
    );
  } finally {
    clearTimeout(timeout);
  }
}

interface RouteContext {
  params: Promise<{ path: string[] }>;
}

export async function GET(request: Request, context: RouteContext) {
  const { path } = await context.params;
  return proxyToNeonAuth(request, path);
}

export async function POST(request: Request, context: RouteContext) {
  const { path } = await context.params;
  return proxyToNeonAuth(request, path);
}
