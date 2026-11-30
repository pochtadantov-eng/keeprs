import { adminAuthorized, corsHeaders, json } from "../../../../../lib/db";
import { bootstrapAllowed, registrationOptions } from "../../../../../lib/auth";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function POST(request) {
  try {
    if (!(await bootstrapAllowed())) {
      return json(request, { error: "bootstrap_closed" }, 403);
    }
    const auth = await adminAuthorized(request);
    if (!auth.ok) {
      const status = auth.reason === "admin_pin_unset" ? 503 : auth.reason === "rate_limited" ? 429 : 401;
      return json(request, { error: auth.reason }, status);
    }
    return json(request, await registrationOptions(request, "owner"));
  } catch (error) {
    return json(
      request,
      { error: "server", detail: String(error?.message || error).slice(0, 160) },
      500,
    );
  }
}
