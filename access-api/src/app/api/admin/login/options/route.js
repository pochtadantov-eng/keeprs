import { authenticationOptions } from "../../../../../lib/auth";
import { adminAuthorized, corsHeaders, json } from "../../../../../lib/db";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

/** Passkey login options require a valid ADMIN_PIN first (no public metadata leak). */
export async function POST(request) {
  try {
    const auth = await adminAuthorized(request);
    if (!auth.ok) {
      const status =
        auth.reason === "admin_pin_unset" ? 503 :
        auth.reason === "rate_limited" ? 429 :
        401;
      return json(request, { error: auth.reason }, status);
    }
    return json(request, await authenticationOptions(request));
  } catch {
    return json(request, { error: "server" }, 500);
  }
}
