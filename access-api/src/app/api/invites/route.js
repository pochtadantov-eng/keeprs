import { requireAdminSession } from "../../../lib/auth";
import { corsHeaders, json, serverError } from "../../../lib/db";
import {
  createInvite,
  deleteInvite,
  listInvites,
  revokeInvite,
} from "../../../lib/invites";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function GET(request) {
  const auth = await requireAdminSession(request);
  if (!auth.ok) return auth.response;
  try {
    return json(request, { invites: await listInvites() });
  } catch {
    return serverError(request);
  }
}

export async function POST(request) {
  const auth = await requireAdminSession(request);
  if (!auth.ok) return auth.response;
  try {
    const body = await request.json().catch(() => ({}));
    if (body.action === "revoke") {
      const invite = await revokeInvite(body.id);
      if (!invite) return json(request, { error: "not_found" }, 404);
      return json(request, { ok: true, invite });
    }
    const invite = await createInvite({
      label: body.label || body.name || "",
      maxUses: body.maxUses,
      expiresAt: body.expiresAt || null,
    });
    return json(request, { ok: true, invite });
  } catch (error) {
    if (String(error?.message || error) === "invite_code_collision") {
      return json(request, { error: "collision" }, 500);
    }
    return serverError(request);
  }
}

export async function DELETE(request) {
  const auth = await requireAdminSession(request);
  if (!auth.ok) return auth.response;
  try {
    const id =
      new URL(request.url).searchParams.get("id") ||
      (await request.json().catch(() => ({}))).id;
    if (!id) return json(request, { error: "bad_id" }, 400);
    await deleteInvite(id);
    return json(request, { ok: true, id });
  } catch {
    return serverError(request);
  }
}
