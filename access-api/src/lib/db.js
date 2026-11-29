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

export function adminPinOk(request) {
  const expected = (process.env.ADMIN_PIN || "keeprs").trim();
  const got =
    request.headers.get("x-admin-pin") ||
    request.headers.get("x-admin-token") ||
    "";
  return got.trim() !== "" && got.trim() === expected;
}

export function corsHeaders(request) {
  const origin = request.headers.get("origin") || "*";
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type,x-admin-pin,x-admin-token",
    "access-control-max-age": "86400",
    "cache-control": "no-store",
  };
}
