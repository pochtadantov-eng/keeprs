import {
  adminAuthorized,
  corsHeaders,
  json,
  serverError,
} from "../../../../lib/db";
import {
  ensureAllowlistMode,
  ownerPinConfigured,
  setOwnerPin,
} from "../../../../lib/owner";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

/**
 * First-time: prove ADMIN_PIN (or existing master), then set the in-app owner code.
 * If already configured, use /api/owner/change-pin instead.
 */
export async function POST(request) {
  try {
    if (await ownerPinConfigured()) {
      return json(request, { error: "already_configured" }, 409);
    }

    const body = await request.json().catch(() => ({}));
    const master = String(body.pin || body.master || "").trim();
    const next = String(body.newPin || body.code || "").trim();
    if (master.length < 4) return json(request, { error: "bad_pin" }, 400);
    if (next.length < 4) return json(request, { error: "bad_new_pin" }, 400);

    const headers = new Headers(request.headers);
    headers.set("x-admin-pin", master);
    const authed = await adminAuthorized(
      new Request(request.url, { method: "POST", headers }),
    );
    if (!authed.ok) {
      const status =
        authed.reason === "rate_limited" ? 429 :
        authed.reason === "admin_pin_unset" ? 503 :
        401;
      return json(request, { error: authed.reason }, status);
    }

    await setOwnerPin(next);
    await ensureAllowlistMode();
    return json(request, { ok: true, configured: true });
  } catch (error) {
    if (String(error?.message || error) === "bad_pin") {
      return json(request, { error: "bad_new_pin" }, 400);
    }
    return serverError(request);
  }
}
