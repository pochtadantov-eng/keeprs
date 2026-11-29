import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { getIdentity } from "../../cursor/identity.js";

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

/** Admin: real Cursor signed-in viewer (not the local simulated one) OR ADMIN_PIN. No default PIN. */
export async function adminAuthorized(request) {
  const identity = await getIdentity(request);
  if (identity.verified && !identity.simulated) {
    return { ok: true, via: "identity", identity };
  }

  const expected = process.env.ADMIN_PIN?.trim() ?? "";
  if (!expected) return { ok: false, reason: "admin_pin_unset" };

  const got =
    request.headers.get("x-admin-pin") ||
    request.headers.get("x-admin-token") ||
    "";
  if (!got || !timingSafeEqualStr(got.trim(), expected)) {
    return { ok: false, reason: "unauthorized" };
  }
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
  if (origin && (ORIGIN_ALLOW.has(origin) || /^https:\/\/([a-z0-9-]+\.)*cursor\.com$/i.test(origin))) {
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
