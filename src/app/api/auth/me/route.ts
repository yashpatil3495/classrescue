import { NextResponse } from "next/server";
import { getAuthSession, resolveUserRole } from "@/lib/auth";

export async function GET(request: Request) {
  const session = await getAuthSession(request);
  const headers = { "Cache-Control": "no-store" };

  if (!session) {
    return NextResponse.json(
      {
        authenticated: false,
        role: null,
        isCoordinator: false,
        emailVerified: false,
        user: null,
      },
      { headers }
    );
  }

  const role = resolveUserRole(session.user);
  return NextResponse.json(
    {
      authenticated: true,
      role,
      isCoordinator: role === "coordinator",
      emailVerified: session.user.emailVerified,
      user: {
        id: session.user.id,
        name: session.user.name ?? null,
        email: session.user.email,
        image: session.user.image ?? null,
        emailVerified: session.user.emailVerified,
      },
    },
    { headers }
  );
}
