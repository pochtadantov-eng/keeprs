import { bootstrapAllowed, readAdminSession } from "../../../../lib/auth";
import { corsHeaders, json } from "../../../../lib/db";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function GET(request) {
  try {
    const session = await readAdminSession(request);
    return json(request, {
      authenticated: !!session,
      bootstrap: await bootstrapAllowed(),
    });
  } catch {
    return json(request, { error: "server" }, 500);
  }
}
