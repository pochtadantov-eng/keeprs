import { corsHeaders, json, serverError } from "../../../../lib/db";
import { ownerPinConfigured } from "../../../../lib/owner";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function GET(request) {
  try {
    return json(request, {
      configured: await ownerPinConfigured(),
      hasMaster: !!(process.env.ADMIN_PIN || "").trim(),
    });
  } catch {
    return serverError(request);
  }
}
