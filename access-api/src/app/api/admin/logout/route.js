import { logoutAdminSession } from "../../../../lib/auth";
import { corsHeaders } from "../../../../lib/db";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function POST(request) {
  return logoutAdminSession(request);
}
