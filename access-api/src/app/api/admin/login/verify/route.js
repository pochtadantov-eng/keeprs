import { createAdminSession, verifyAuthentication } from "../../../../../lib/auth";
import { corsHeaders, json } from "../../../../../lib/db";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const verified = await verifyAuthentication(request, body);
    if (!verified.ok) return json(request, { error: verified.reason }, 400);
    return createAdminSession(request, verified.userId);
  } catch {
    return json(request, { error: "server" }, 500);
  }
}
