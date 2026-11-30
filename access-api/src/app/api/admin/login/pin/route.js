import { createAdminSession } from "../../../../../lib/auth";
import { adminAuthorized, corsHeaders, json } from "../../../../../lib/db";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

/** PIN → admin session. Primary login path (passkey is optional). */
export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const pinFromBody = String(body.pin || "").trim();
    const headers = new Headers(request.headers);
    if (pinFromBody && !headers.get("x-admin-pin")) {
      headers.set("x-admin-pin", pinFromBody);
    }
    const authed = new Request(request.url, { method: "POST", headers });
    const auth = await adminAuthorized(authed);
    if (!auth.ok) {
      const status =
        auth.reason === "admin_pin_unset" ? 503 :
        auth.reason === "rate_limited" ? 429 :
        401;
      return json(request, { error: auth.reason }, status);
    }
    return createAdminSession(request, "owner");
  } catch (error) {
    return json(
      request,
      { error: "server", detail: String(error?.message || error).slice(0, 160) },
      500,
    );
  }
}
