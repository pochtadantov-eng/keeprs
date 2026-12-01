import { access, readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
let pool;
let local;
let migrated;

async function migrationsDir() {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(process.cwd(), "migrations"),
    join(here, "../../migrations"),
    join(here, "../../../migrations"),
  ];
  for (const dir of candidates) {
    try {
      await access(dir);
      return dir;
    } catch {
      /* next */
    }
  }
  return null;
}

async function ensurePostgresMigrations(client) {
  await client.query(
    "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const done = new Set(
    (await client.query("select name from schema_migrations")).rows.map((r) => r.name),
  );
  const dir = await migrationsDir();
  const files = dir
    ? (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()
    : [];
  for (const file of files.filter((f) => !done.has(f))) {
    await client.query("begin");
    try {
      await client.query(await readFile(join(dir, file), "utf8"));
      await client.query("insert into schema_migrations (name) values ($1)", [file]);
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  }
  // Hard safety net if migration files were missed but tables are incomplete.
  await client.query(`
    create table if not exists rate_limits (
      key text primary key,
      window_start timestamptz not null default now(),
      hits integer not null default 0,
      blocked_until timestamptz
    )
  `);
}

export async function sql(text, params = []) {
  if (databaseUrl !== "") {
    pool ??= new pg.Pool({ connectionString: databaseUrl, max: 5 });
    if (!migrated) {
      migrated = (async () => {
        const client = await pool.connect();
        try {
          await ensurePostgresMigrations(client);
        } finally {
          client.release();
        }
      })().catch((error) => {
        migrated = undefined;
        throw error;
      });
    }
    await migrated;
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
  const dir = (await migrationsDir()) || "migrations";
  const files = (await readdir(dir).catch(() => []))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    await db.exec(await readFile(join(dir, file), "utf8"));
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

/** Prefer platform IP; never trust the leftmost client-supplied X-Forwarded-For hop. */
export function clientIp(request) {
  const real = (request.headers.get("x-real-ip") || "").trim();
  if (real) return real;
  const fwd = request.headers.get("x-forwarded-for") || "";
  const parts = fwd
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length) return parts[parts.length - 1];
  return "unknown";
}

async function consumeAdminPinAttempt(request, ok) {
  const key = "admin-pin:" + clientIp(request);
  const rows = await sql(
    "select key, window_start, hits, blocked_until from rate_limits where key = $1 limit 1",
    [key],
  );
  const row = rows[0];
  if (row?.blocked_until && new Date(row.blocked_until).getTime() > Date.now()) {
    return { ok: false, reason: "rate_limited" };
  }

  // 3 failed attempts → 2 hour lockout. Success clears the window.
  const windowMs = 2 * 60 * 60 * 1000;
  const freshWindow =
    !row || Date.now() - new Date(row.window_start).getTime() > windowMs;
  const hits = ok ? 0 : freshWindow ? 1 : (row.hits || 0) + 1;
  const blockedUntil = !ok && hits >= 3 ? new Date(Date.now() + windowMs) : null;

  await sql(
    `insert into rate_limits (key, window_start, hits, blocked_until)
     values ($1, now(), $2, $3)
     on conflict (key) do update set
       window_start = case
         when $2 = 0 then now()
         when rate_limits.window_start < now() - interval '2 hours' then now()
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
  const key = `device:${action}:${clientIp(request)}:${id || "none"}`;
  const windowMs = 60 * 1000;
  const limit =
    action === "heartbeat" ? 8 :
    action === "redeem" ? 5 :
    10;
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

/** Admin PIN check: env ADMIN_PIN (master) or in-app owner pin. */
export async function adminAuthorized(request) {
  const got = (
    request.headers.get("x-admin-pin") ||
    request.headers.get("x-admin-token") ||
    ""
  ).trim();

  const expected = process.env.ADMIN_PIN?.trim() ?? "";
  let pinOk = false;
  if (got) {
    if (expected && expected.length >= 4 && timingSafeEqualStr(got, expected)) {
      pinOk = true;
    } else {
      try {
        const { matchesOwnerPin } = await import("./owner");
        pinOk = await matchesOwnerPin(got);
      } catch {
        pinOk = false;
      }
    }
  }

  // No master pin and no owner pin configured yet.
  if (!expected && !pinOk) {
    try {
      const { ownerPinConfigured } = await import("./owner");
      if (!(await ownerPinConfigured())) {
        return { ok: false, reason: "admin_pin_unset" };
      }
    } catch {
      return { ok: false, reason: "admin_pin_unset" };
    }
  }

  const rate = await consumeAdminPinAttempt(request, pinOk);
  if (!rate.ok) return rate;
  if (!pinOk) return { ok: false, reason: "unauthorized" };
  return { ok: true, via: "pin" };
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
  "https://pochtadantov-eng.github.io",
]);

export function corsHeaders(request) {
  const origin = (request.headers.get("origin") || "").trim();
  const headers = {
    "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
    "access-control-allow-headers":
      "content-type,x-admin-pin,x-admin-token,x-device-token,x-access-token",
    "access-control-max-age": "86400",
    "cache-control": "no-store",
    vary: "Origin",
  };
  if (
    origin &&
    (ORIGIN_ALLOW.has(origin) ||
      /^https:\/\/([a-z0-9-]+\.)*cursor\.com$/i.test(origin))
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
