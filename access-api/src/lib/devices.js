import crypto from "node:crypto";
import { sql } from "./db";

function timingSafeEqualStr(a, b) {
  const left = String(a || "");
  const right = String(b || "");
  if (left.length !== right.length) return false;
  let out = 0;
  for (let i = 0; i < left.length; i++) out |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return out === 0;
}

export function hashDeviceToken(token) {
  return crypto.createHash("sha256").update(String(token || ""), "utf8").digest("hex");
}

export function mintDeviceToken() {
  return crypto.randomBytes(24).toString("base64url");
}

export async function readUserTokenHash(id) {
  const rows = await sql("select token_hash from users where id = $1 limit 1", [id]);
  return rows[0]?.token_hash || "";
}

/** Issue a fresh per-device token and store only its hash. */
export async function rotateDeviceToken(id) {
  const token = mintDeviceToken();
  const tokenHash = hashDeviceToken(token);
  await sql("update users set token_hash = $2 where id = $1", [id, tokenHash]);
  return token;
}

/**
 * First-time mint only. Returns null if another token already exists
 * (lost race / concurrent redeem) — never overwrites an existing hash.
 */
export async function mintDeviceTokenIfAbsent(id) {
  const token = mintDeviceToken();
  const tokenHash = hashDeviceToken(token);
  const rows = await sql(
    `update users set token_hash = $2
     where id = $1 and (token_hash is null or token_hash = '')
     returning id`,
    [id, tokenHash],
  );
  return rows.length ? token : null;
}

/**
 * Device APIs authenticate with a per-install token only (no shared app secret).
 * Tokens are issued by invite redeem.
 */
export async function authorizeDeviceToken(request, id) {
  const presented = (
    request.headers.get("x-device-token") ||
    request.headers.get("x-access-token") ||
    ""
  ).trim();
  if (!presented) return { ok: false, reason: "device_token_required" };

  const storedHash = await readUserTokenHash(id);
  if (!storedHash) return { ok: false, reason: "device_token_required" };
  if (!timingSafeEqualStr(hashDeviceToken(presented), storedHash)) {
    return { ok: false, reason: "bad_device_token" };
  }
  return { ok: true };
}
