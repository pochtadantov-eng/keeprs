import { adminAuthorized, corsHeaders, json, normId, serverError, sql } from "../../../lib/db";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function GET(request) {
  const auth = await adminAuthorized(request);
  if (!auth.ok) {
    const status = auth.reason === "admin_pin_unset" ? 503 : auth.reason === "rate_limited" ? 429 : 401;
    return json(request, { error: auth.reason }, status);
  }
  try {
    const modeRow = await sql("select value from settings where key = 'mode' limit 1");
    const mode = modeRow[0]?.value === "allowlist" ? "allowlist" : "open";
    const rows = await sql(
      `select id, status, name, platform, first_seen, last_seen, hits
       from users
       order by last_seen desc
       limit 500`,
    );
    return json(request, {
      mode,
      users: rows.map((u) => ({
        id: u.id,
        status: u.status,
        name: u.name,
        platform: u.platform,
        firstSeen: u.first_seen,
        lastSeen: u.last_seen,
        hits: u.hits,
      })),
    });
  } catch {
    return serverError(request);
  }
}

export async function POST(request) {
  const auth = await adminAuthorized(request);
  if (!auth.ok) {
    const status = auth.reason === "admin_pin_unset" ? 503 : auth.reason === "rate_limited" ? 429 : 401;
    return json(request, { error: auth.reason }, status);
  }
  try {
    const body = await request.json().catch(() => ({}));
    if (body.mode === "open" || body.mode === "allowlist") {
      await sql(
        `insert into settings (key, value) values ('mode', $1)
         on conflict (key) do update set value = excluded.value`,
        [body.mode],
      );
      return json(request, { ok: true, mode: body.mode });
    }
    const id = normId(body.id);
    if (id.length < 4) {
      return json(request, { error: "bad_id" }, 400);
    }
    const status = body.status;
    if (!["allowed", "blocked", "pending"].includes(status)) {
      return json(request, { error: "bad_status" }, 400);
    }
    const name = String(body.name || "").slice(0, 80);
    await sql(
      `insert into users (id, status, name, platform, first_seen, last_seen, hits)
       values ($1, $2, $3, '', now(), now(), 1)
       on conflict (id) do update set
         status = excluded.status,
         name = case when excluded.name <> '' then excluded.name else users.name end,
         last_seen = users.last_seen`,
      [id, status, name],
    );
    return json(request, { ok: true, id, status });
  } catch {
    return serverError(request);
  }
}

export async function DELETE(request) {
  const auth = await adminAuthorized(request);
  if (!auth.ok) {
    const status = auth.reason === "admin_pin_unset" ? 503 : auth.reason === "rate_limited" ? 429 : 401;
    return json(request, { error: auth.reason }, status);
  }
  try {
    const id = normId(
      new URL(request.url).searchParams.get("id") ||
        (await request.json().catch(() => ({}))).id,
    );
    if (id.length < 4) {
      return json(request, { error: "bad_id" }, 400);
    }
    await sql("delete from users where id = $1", [id]);
    return json(request, { ok: true, id });
  } catch {
    return serverError(request);
  }
}
