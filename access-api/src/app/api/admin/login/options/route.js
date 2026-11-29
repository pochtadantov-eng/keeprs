import { authenticationOptions } from "../../../../../lib/auth";
import { corsHeaders, json } from "../../../../../lib/db";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function POST(request) {
  try {
    return json(request, await authenticationOptions(request));
  } catch {
    return json(request, { error: "server" }, 500);
  }
}
