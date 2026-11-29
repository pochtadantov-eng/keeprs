import { createAdminSession, verifyRegistration } from "../../../../../lib/auth";
import { corsHeaders, json } from "../../../../../lib/db";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const verified = await verifyRegistration(request, body);
    if (!verified.ok) {
      const status = verified.reason === "bootstrap_closed" ? 403 : 400;
      return json(request, { error: verified.reason }, status);
    }
    return createAdminSession(request, verified.userId);
  } catch {
    return json(request, { error: "server" }, 500);
  }
}
