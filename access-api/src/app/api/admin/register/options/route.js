import { adminAuthorized, corsHeaders, json } from "../../../../../lib/db";
import {
  bootstrapAllowed,
  registrationOptions,
  requireAdminAccess,
} from "../../../../../lib/auth";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function POST(request) {
  try {
    const access = await requireAdminAccess(request);
    if (!access.ok) {
      // First-time bootstrap on a public app: allow PIN to start passkey registration.
      if (await bootstrapAllowed()) {
        const pin = await adminAuthorized(request);
        if (!pin.ok) {
          const status =
            pin.reason === "admin_pin_unset" ? 503 :
            pin.reason === "rate_limited" ? 429 :
            401;
          return json(request, { error: pin.reason }, status);
        }
      } else {
        return access.response;
      }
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
