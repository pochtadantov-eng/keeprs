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
 * Device must present DEVICE_SECRET (caller checks) plus a per-device token
 * once one has been issued. First contact may mint a token.
 */
export async function authorizeDeviceIdentity(request, id, { mintIfMissing = true } = {}) {
  const presented = (
    request.headers.get("x-device-token") ||
    request.headers.get("x-access-token") ||
    ""
  ).trim();
  const storedHash = await readUserTokenHash(id);

  if (storedHash) {
    if (!presented || !timingSafeEqualStr(hashDeviceToken(presented), storedHash)) {
      return { ok: false, reason: "bad_device_token" };
    }
    return { ok: true, deviceToken: null, minted: false };
  }

  if (!mintIfMissing) {
    return { ok: false, reason: "device_token_required" };
  }

  // No row yet or no token: mint after ensuring the user row exists.
  const exists = await sql("select id from users where id = $1 limit 1", [id]);
  if (!exists[0]) {
    return { ok: true, deviceToken: null, minted: false, needsUserRow: true };
  }
  const deviceToken = await rotateDeviceToken(id);
  return { ok: true, deviceToken, minted: true };
}

export async function ensureDeviceTokenAfterWrite(id, previousAuth) {
  if (previousAuth?.deviceToken) return previousAuth.deviceToken;
  const hash = await readUserTokenHash(id);
  if (hash) return null;
  return rotateDeviceToken(id);
}
