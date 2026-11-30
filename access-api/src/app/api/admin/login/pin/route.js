import { createAdminSession, getIdentity } from "../../../../../lib/auth";
import { adminAuthorized, corsHeaders, json } from "../../../../../lib/db";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

/**
 * Prefer Cursor identity (private/team). On public apps (no identity header),
 * ADMIN_PIN can open a session after rate-limited check.
 */
export async function POST(request) {
  try {
    const identity = await getIdentity(request);
    const ownerList = String(process.env.ADMIN_OWNER_EMAIL || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const email = String(identity?.email || "").trim().toLowerCase();
    if (identity.verified && ownerList.length && ownerList.includes(email)) {
      return createAdminSession(request, "owner");
    }

    const body = await request.json().catch(() => ({}));
    const pinFromBody = String(body.pin || "").trim();
    const headers = new Headers(request.headers);
    if (pinFromBody && !headers.get("x-admin-pin")) {
      headers.set("x-admin-pin", pinFromBody);
    }
    const authedReq = new Request(request.url, { method: "POST", headers });
    const auth = await adminAuthorized(authedReq);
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
