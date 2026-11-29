import { corsHeaders, normId, sql } from "../../../lib/db";

export const dynamic = "force-dynamic";

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function GET(request) {
  const headers = { ...corsHeaders(request), "content-type": "application/json" };
  try {
    const id = normId(new URL(request.url).searchParams.get("id"));
    if (id.length < 4 || id.length > 16) {
      return Response.json({ error: "bad_id" }, { status: 400, headers });
    }
    const modeRow = await sql("select value from settings where key = 'mode' limit 1");
    const mode = modeRow[0]?.value === "allowlist" ? "allowlist" : "open";
    const rows = await sql(
      "select id, status, name, platform, first_seen, last_seen, hits from users where id = $1",
      [id],
    );
    const user = rows[0] || null;
    let status = "pending";
    if (user?.status === "blocked") status = "blocked";
    else if (user?.status === "allowed") status = "allowed";
    else if (mode === "open") status = "allowed";
    return Response.json(
      {
        id,
        status,
        mode,
        user: user
          ? {
              id: user.id,
              status: user.status,
              name: user.name,
              platform: user.platform,
              firstSeen: user.first_seen,
              lastSeen: user.last_seen,
              hits: user.hits,
            }
          : null,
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
  // same as GET for convenience
  return GET(request);
}
