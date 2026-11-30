import {
  authorizeDeviceIdentity,
  rotateDeviceToken,
} from "../../../../lib/devices";
import {
  consumeDeviceBudget,
  corsHeaders,
  deviceAuthorized,
  json,
  normId,
  serverError,
} from "../../../../lib/db";
import { redeemInvite } from "../../../../lib/invites";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function POST(request) {
  const auth = deviceAuthorized(request);
  if (!auth.ok) {
    return json(
      request,
      { error: auth.reason },
      auth.reason === "device_secret_unset" ? 503 : 401,
    );
  }
  try {
    const body = await request.json().catch(() => ({}));
    const id = normId(body.id);
    if (id.length < 4 || id.length > 16) {
      return json(request, { error: "bad_id" }, 400);
    }
    const budget = await consumeDeviceBudget(request, id, "redeem");
    if (!budget.ok) return json(request, { error: budget.reason }, 429);

    // Redeem itself proves possession of an invite key; allow minting/rotating
    // a per-device token even if the previous local token was lost.
    const identity = await authorizeDeviceIdentity(request, id, { mintIfMissing: true });
    if (!identity.ok && identity.reason !== "bad_device_token") {
      return json(request, { error: identity.reason }, 401);
    }

    const result = await redeemInvite({
      userId: id,
      code: body.key || body.code,
      platform: body.platform,
      name: body.name,
    });
    if (!result.ok) {
      const status =
        result.reason === "blocked" ? 403 :
        result.reason === "bad_code" || result.reason === "bad_id" ? 400 :
        404;
      return json(request, { error: result.reason, status: result.reason }, status);
    }

    const deviceToken = await rotateDeviceToken(id);
    return json(request, {
      ok: true,
      id,
      status: result.status,
      already: !!result.already,
      user: result.user,
      deviceToken,
    });
  } catch {
    return serverError(request);
  }
}
