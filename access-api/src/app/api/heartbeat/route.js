import { corsHeaders, normId, sql } from "../../../lib/db";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function POST(request) {
  const headers = { ...corsHeaders(request), "content-type": "application/json" };
  try {
    const body = await request.json().catch(() => ({}));
    const id = normId(body.id);
    if (id.length < 4 || id.length > 16) {
      return Response.json({ error: "bad_id" }, { status: 400, headers });
    }
    const platform = String(body.platform || "").slice(0, 40);
    const name = String(body.name || "").slice(0, 80);

    await sql(
      `insert into users (id, status, name, platform, first_seen, last_seen, hits)
       values ($1, 'pending', $2, $3, now(), now(), 1)
       on conflict (id) do update set
         last_seen = now(),
         hits = users.hits + 1,
         platform = case when excluded.platform <> '' then excluded.platform else users.platform end,
         name = case
           when users.name <> '' then users.name
           when excluded.name <> '' then excluded.name
           else users.name
         end`,
      [id, name, platform],
    );

    const modeRow = await sql("select value from settings where key = 'mode' limit 1");
    const mode = modeRow[0]?.value === "allowlist" ? "allowlist" : "open";
    const rows = await sql(
      "select id, status, name, platform, first_seen, last_seen, hits from users where id = $1",
      [id],
    );
    const user = rows[0];
    let status = "pending";
    if (user?.status === "blocked") status = "blocked";
    else if (user?.status === "allowed") status = "allowed";
    else if (mode === "open") status = "allowed";

    return Response.json(
      {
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
