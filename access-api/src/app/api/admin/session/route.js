import {
  bootstrapAllowed,
  readAdminSession,
  requireAdminAccess,
} from "../../../../lib/auth";
import { corsHeaders, json } from "../../../../lib/db";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function GET(request) {
  try {
    const access = await requireAdminAccess(request);
    if (access.ok) {
      return json(request, {
        authenticated: true,
        bootstrap: await bootstrapAllowed(),
        via: access.via || "cursor",
      });
    }
    const session = await readAdminSession(request);
    // Do not advertise bootstrap state to anonymous callers.
    return json(request, {
      authenticated: !!session,
      bootstrap: false,
      via: session ? "session" : null,
    });
  } catch {
    return json(request, { error: "server" }, 500);
  }
}
