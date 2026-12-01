import {
  adminAuthorized,
  corsHeaders,
  json,
  serverError,
} from "../../../../lib/db";
import { setOwnerPin } from "../../../../lib/owner";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

/** Change in-app owner code (requires current code). */
export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const current = String(body.pin || body.current || "").trim();
    const next = String(body.newPin || body.code || "").trim();
    if (current.length < 4) return json(request, { error: "bad_pin" }, 400);
    if (next.length < 4) return json(request, { error: "bad_new_pin" }, 400);

    const headers = new Headers(request.headers);
    headers.set("x-admin-pin", current);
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
    return json(request, { ok: true });
  } catch (error) {
    if (String(error?.message || error) === "bad_pin") {
      return json(request, { error: "bad_new_pin" }, 400);
    }
    return serverError(request);
  }
}
