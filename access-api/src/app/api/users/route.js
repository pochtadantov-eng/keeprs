import { adminPinOk, corsHeaders, normId, sql } from "../../../lib/db";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function GET(request) {
  const headers = { ...corsHeaders(request), "content-type": "application/json" };
  if (!adminPinOk(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers });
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
    return Response.json(
      {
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
      },
      { headers },
    );
  } catch (error) {
    return Response.json(
      { error: "server", message: error?.message || String(error) },
      { status: 500, headers },
    );
  }
}

export async function POST(request) {
  const headers = { ...corsHeaders(request), "content-type": "application/json" };
  if (!adminPinOk(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers });
  }
  try {
    const body = await request.json().catch(() => ({}));
    if (body.mode === "open" || body.mode === "allowlist") {
      await sql(
        `insert into settings (key, value) values ('mode', $1)
         on conflict (key) do update set value = excluded.value`,
        [body.mode],
      );
      return Response.json({ ok: true, mode: body.mode }, { headers });
    }
    const id = normId(body.id);
    if (id.length < 4) {
      return Response.json({ error: "bad_id" }, { status: 400, headers });
    }
    const status = body.status;
    if (!["allowed", "blocked", "pending"].includes(status)) {
      return Response.json({ error: "bad_status" }, { status: 400, headers });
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
    return Response.json({ ok: true, id, status }, { headers });
  } catch (error) {
    return Response.json(
      { error: "server", message: error?.message || String(error) },
      { status: 500, headers },
    );
  }
}

export async function DELETE(request) {
  const headers = { ...corsHeaders(request), "content-type": "application/json" };
  if (!adminPinOk(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers });
  }
  try {
    const id = normId(new URL(request.url).searchParams.get("id") || (await request.json().catch(() => ({}))).id);
    if (id.length < 4) {
      return Response.json({ error: "bad_id" }, { status: 400, headers });
    }
    await sql("delete from users where id = $1", [id]);
    return Response.json({ ok: true, id }, { headers });
  } catch (error) {
    return Response.json(
      { error: "server", message: error?.message || String(error) },
      { status: 500, headers },
    );
  }
}
