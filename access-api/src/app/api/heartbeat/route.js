import { authorizeDeviceToken } from "../../../lib/devices";
import {
  consumeDeviceBudget,
  corsHeaders,
  json,
  normId,
  serverError,
  sql,
} from "../../../lib/db";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const id = normId(body.id);
    if (id.length < 4 || id.length > 16) {
      return json(request, { error: "bad_id" }, 400);
    }
    const budget = await consumeDeviceBudget(request, id, "heartbeat");
    if (!budget.ok) return json(request, { error: budget.reason }, 429);

    const identity = await authorizeDeviceToken(request, id);
    if (!identity.ok) {
      return json(request, { error: identity.reason }, 401);
    }

    const platform = String(body.platform || "").slice(0, 40);
    const name = String(body.name || "").slice(0, 80);

    await sql(
      `update users set
         last_seen = now(),
         hits = hits + 1,
         platform = case when $2 <> '' then $2 else platform end,
         name = case when name <> '' then name when $3 <> '' then $3 else name end
       where id = $1`,
      [id, platform, name],
    );

    const modeRow = await sql("select value from settings where key = 'mode' limit 1");
    const mode = modeRow[0]?.value === "allowlist" ? "allowlist" : "open";
    const rows = await sql(
      "select id, status, name, platform, first_seen, last_seen, hits from users where id = $1",
      [id],
    );
    const user = rows[0];
    if (!user) return json(request, { error: "unknown_device" }, 404);

    let status = "pending";
    if (user.status === "blocked") status = "blocked";
    else if (user.status === "allowed") status = "allowed";
    else if (mode === "open") status = "allowed";

    return json(request, {
      ok: true,
      id,
      status,
      mode,
      user: {
        id: user.id,
        status: user.status,
        name: user.name,
        platform: user.platform,
        firstSeen: user.first_seen,
        lastSeen: user.last_seen,
        hits: user.hits,
      },
    });
  } catch {
    return serverError(request);
  }
}
