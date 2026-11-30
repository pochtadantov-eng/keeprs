import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
let pool;
let local;

export async function sql(text, params = []) {
  if (databaseUrl !== "") {
    pool ??= new pg.Pool({ connectionString: databaseUrl, max: 5 });
    return (await pool.query(text, params)).rows;
  }
  local ??= startLocal().catch((error) => {
    local = undefined;
    throw error;
  });
  return (await (await local).query(text, params)).rows;
}

async function startLocal() {
  const db = new PGlite();
  const files = (await readdir("migrations").catch(() => []))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    await db.exec(await readFile(`migrations/${file}`, "utf8"));
  }
  return db;
}

export function normId(v) {
  return String(v || "")
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase();
}

function timingSafeEqualStr(a, b) {
  const left = String(a || "");
  const right = String(b || "");
  if (left.length !== right.length) return false;
  let out = 0;
  for (let i = 0; i < left.length; i++) out |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return out === 0;
}

function clientIp(request) {
  const fwd = request.headers.get("x-forwarded-for") || "";
  const first = fwd.split(",")[0].trim();
  return first || "unknown";
}

async function consumeAdminPinAttempt(request, ok) {
  const key = "admin-pin:" + clientIp(request);
  const now = new Date();
  const rows = await sql(
    "select key, window_start, hits, blocked_until from rate_limits where key = $1 limit 1",
    [key],
  );
  const row = rows[0];
  if (row?.blocked_until && new Date(row.blocked_until).getTime() > Date.now()) {
    return { ok: false, reason: "rate_limited" };
  }

  const windowMs = 15 * 60 * 1000;
  const freshWindow =
    !row || Date.now() - new Date(row.window_start).getTime() > windowMs;
  const hits = ok ? 0 : (freshWindow ? 1 : (row.hits || 0) + 1);
  const blockedUntil = !ok && hits >= 8 ? new Date(Date.now() + windowMs) : null;

  await sql(
    `insert into rate_limits (key, window_start, hits, blocked_until)
     values ($1, now(), $2, $3)
     on conflict (key) do update set
       window_start = case
         when rate_limits.window_start < now() - interval '15 minutes' then now()
         else rate_limits.window_start
       end,
       hits = $2,
       blocked_until = $3`,
    [key, hits, blockedUntil ? blockedUntil.toISOString() : null],
  );

  if (blockedUntil) return { ok: false, reason: "rate_limited" };
  return { ok: true };
}

export async function consumeDeviceBudget(request, id, action) {
  const key = `device:${action}:${clientIp(request)}:${id}`;
  const windowMs = 60 * 1000;
  const limit = action === "heartbeat" ? 12 : 30;
  const rows = await sql(
    "select key, window_start, hits, blocked_until from rate_limits where key = $1 limit 1",
    [key],
  );
  const row = rows[0];
  if (row?.blocked_until && new Date(row.blocked_until).getTime() > Date.now()) {
    return { ok: false, reason: "rate_limited" };
  }
  const freshWindow =
    !row || Date.now() - new Date(row.window_start).getTime() > windowMs;
  const hits = freshWindow ? 1 : (row.hits || 0) + 1;
  const blockedUntil = hits > limit ? new Date(Date.now() + 5 * 60 * 1000) : null;
  await sql(
    `insert into rate_limits (key, window_start, hits, blocked_until)
     values ($1, now(), $2, $3)
     on conflict (key) do update set
       window_start = case
         when rate_limits.window_start < now() - interval '1 minute' then now()
         else rate_limits.window_start
       end,
       hits = $2,
       blocked_until = $3`,
    [key, hits, blockedUntil ? blockedUntil.toISOString() : null],
  );
  if (blockedUntil) return { ok: false, reason: "rate_limited" };
  return { ok: true };
}

/** Admin: PIN only. No identity bypass and no default PIN. */
export async function adminAuthorized(request) {
  const expected = process.env.ADMIN_PIN?.trim() ?? "";
  if (!expected) return { ok: false, reason: "admin_pin_unset" };

  const got =
    request.headers.get("x-admin-pin") ||
    request.headers.get("x-admin-token") ||
    "";
  const pinOk = !!got && timingSafeEqualStr(got.trim(), expected);
  const rate = await consumeAdminPinAttempt(request, pinOk);
  if (!rate.ok) return rate;
  if (!pinOk) return { ok: false, reason: "unauthorized" };
  return { ok: true, via: "pin" };
}

/** Device APIs: require DEVICE_SECRET header. No shipped fallback. */
export function deviceAuthorized(request) {
  const expected = process.env.DEVICE_SECRET?.trim() ?? "";
  if (!expected) return { ok: false, reason: "device_secret_unset" };
  const got =
    request.headers.get("x-device-secret") ||
    request.headers.get("x-access-secret") ||
    "";
  if (!got || !timingSafeEqualStr(got.trim(), expected)) {
    return { ok: false, reason: "unauthorized" };
  }
  return { ok: true };
}

const ORIGIN_ALLOW = new Set([
  "capacitor://localhost",
  "ionic://localhost",
  "http://localhost",
  "http://127.0.0.1",
  "http://localhost:3456",
  "http://127.0.0.1:3456",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
]);

export function corsHeaders(request) {
  const origin = (request.headers.get("origin") || "").trim();
  const headers = {
    "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
    "access-control-allow-headers":
      "content-type,x-admin-pin,x-admin-token,x-device-secret,x-access-secret",
    "access-control-max-age": "86400",
    "cache-control": "no-store",
    vary: "Origin",
  };
  if (
    origin &&
    (ORIGIN_ALLOW.has(origin) ||
      /^https:\/\/([a-z0-9-]+\.)*cursor\.com$/i.test(origin) ||
      /^https:\/\/([a-z0-9-]+\.)*github\.io$/i.test(origin) ||
      /^https:\/\/([a-z0-9-]+\.)*apps\.grok\.bot$/i.test(origin))
  ) {
    headers["access-control-allow-origin"] = origin;
  }
  return headers;
}

export function json(request, body, status = 200) {
  return Response.json(body, {
    status,
    headers: { ...corsHeaders(request), "content-type": "application/json" },
  });
}

export function serverError(request) {
  return json(request, { error: "server" }, 500);
}
