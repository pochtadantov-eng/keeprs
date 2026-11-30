import {
  adminAuthorized,
  corsHeaders,
  json,
  serverError,
} from "../../../../lib/db";
import { ensureAllowlistMode, ownerPinConfigured } from "../../../../lib/owner";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

/** Check owner/admin code; enables allowlist so only invite keys open the app. */
export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const pin = String(body.pin || body.code || "").trim();
    if (pin.length < 4) return json(request, { error: "bad_pin" }, 400);

    const headers = new Headers(request.headers);
    headers.set("x-admin-pin", pin);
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

    await ensureAllowlistMode();
    return json(request, {
      ok: true,
      configured: await ownerPinConfigured(),
    });
  } catch {
    return serverError(request);
  }
}
