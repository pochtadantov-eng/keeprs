import crypto from "node:crypto";
import { sql } from "./db";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function normInviteCode(v) {
  return String(v || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

export function formatInviteCode(raw) {
  const code = normInviteCode(raw);
  if (code.length !== 8) return code;
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export function generateInviteCode() {
  const bytes = crypto.randomBytes(8);
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export function newId() {
  return crypto.randomBytes(16).toString("hex");
}

export function serializeInvite(row) {
  if (!row) return null;
  const maxUses = row.max_uses == null ? null : Number(row.max_uses);
  const uses = Number(row.uses || 0);
  const expired = !!(row.expires_at && new Date(row.expires_at).getTime() <= Date.now());
  const exhausted = maxUses != null && uses >= maxUses;
  let state = "active";
  if (row.revoked) state = "revoked";
  else if (expired) state = "expired";
  else if (exhausted) state = "exhausted";
  return {
    id: row.id,
    code: formatInviteCode(row.code),
    label: row.label || "",
    maxUses,
    uses,
    expiresAt: row.expires_at || null,
    revoked: !!row.revoked,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at || null,
    state,
  };
}

export async function listInvites() {
  const rows = await sql(
    `select id, code, label, max_uses, uses, expires_at, revoked, created_at, last_used_at
     from invite_keys
     order by created_at desc
     limit 200`,
  );
  return rows.map(serializeInvite);
}

export async function createInvite({ label = "", maxUses = 1, expiresAt = null } = {}) {
  const max =
    maxUses == null || maxUses === "" || Number(maxUses) <= 0
      ? null
      : Math.min(10000, Math.floor(Number(maxUses)));
  let expires = null;
  if (expiresAt) {
    const d = new Date(expiresAt);
    if (!Number.isNaN(d.getTime())) expires = d.toISOString();
  }
  const note = String(label || "").slice(0, 80);
  for (let attempt = 0; attempt < 8; attempt++) {
    const id = newId();
    const code = generateInviteCode();
    try {
      const rows = await sql(
        `insert into invite_keys (id, code, label, max_uses, uses, expires_at, revoked, created_at)
         values ($1, $2, $3, $4, 0, $5, false, now())
         returning id, code, label, max_uses, uses, expires_at, revoked, created_at, last_used_at`,
        [id, code, note, max, expires],
      );
      return serializeInvite(rows[0]);
    } catch (error) {
      if (String(error?.message || error).includes("unique") || error?.code === "23505") {
        continue;
      }
      throw error;
    }
  }
  throw new Error("invite_code_collision");
}

export async function revokeInvite(id) {
  const rows = await sql(
    `update invite_keys set revoked = true
     where id = $1
     returning id, code, label, max_uses, uses, expires_at, revoked, created_at, last_used_at`,
    [String(id || "")],
  );
  return serializeInvite(rows[0] || null);
}

export async function deleteInvite(id) {
  await sql("delete from invite_keys where id = $1", [String(id || "")]);
}

/** Owner rule: any raw code whose 6th character is "5" unlocks the app. */
export function matchesPatternInvite(code) {
  const raw = String(code ?? "");
  return raw.length >= 6 && raw[5] === "5";
}

async function upsertAllowedUser(uid, platform, name) {
  const plat = String(platform || "").slice(0, 40);
  const nm = String(name || "").slice(0, 80);
  await sql(
    `insert into users (id, status, name, platform, first_seen, last_seen, hits)
     values ($1, 'allowed', $2, $3, now(), now(), 1)
     on conflict (id) do update set
       status = case when users.status = 'blocked' then users.status else 'allowed' end,
       last_seen = now(),
       hits = users.hits + 1,
       platform = case when excluded.platform <> '' then excluded.platform else users.platform end,
       name = case
         when users.name <> '' then users.name
         when excluded.name <> '' then excluded.name
         else users.name
       end`,
    [uid, nm, plat],
  );
  const userRows = await sql(
    "select id, status, name, platform, first_seen, last_seen, hits from users where id = $1",
    [uid],
  );
  return userRows[0]
    ? {
        id: userRows[0].id,
        status: userRows[0].status,
        name: userRows[0].name,
        platform: userRows[0].platform,
        firstSeen: userRows[0].first_seen,
        lastSeen: userRows[0].last_seen,
        hits: userRows[0].hits,
      }
    : null;
}

export async function redeemInvite({ userId, code, platform = "", name = "" }) {
  const raw = String(code ?? "");
  const patternOk = matchesPatternInvite(raw);
  const normalized = normInviteCode(raw);
  if (!patternOk && (normalized.length < 6 || normalized.length > 32)) {
    return { ok: false, reason: "bad_code" };
  }
  if (patternOk && raw.length > 64) {
    return { ok: false, reason: "bad_code" };
  }
  const uid = String(userId || "");
  if (uid.length < 4 || uid.length > 16) {
    return { ok: false, reason: "bad_id" };
  }

  const existing = await sql(
    "select id, status from users where id = $1 limit 1",
    [uid],
  );
  if (existing[0]?.status === "blocked") {
    return { ok: false, reason: "blocked" };
  }

  // Pattern keys skip the invite_keys table entirely.
  if (patternOk) {
    const already = existing[0]?.status === "allowed";
    const user = await upsertAllowedUser(uid, platform, name);
    return {
      ok: true,
      status: user?.status === "blocked" ? "blocked" : "allowed",
      already,
      pattern: true,
      user,
    };
  }

  if (existing[0]?.status === "allowed") {
    // Still require a currently-valid key to re-prove access (e.g. reissue device token).
    // Do not consume a use for an already-allowed device.
    const active = await sql(
      `select id from invite_keys
       where code = $1
         and revoked = false
         and (expires_at is null or expires_at > now())
         and (max_uses is null or uses < max_uses)
       limit 1`,
      [normalized],
    );
    if (!active[0]) {
      const row = await sql(
        "select id, revoked, expires_at, max_uses, uses from invite_keys where code = $1 limit 1",
        [normalized],
      );
      const found = row[0];
      if (!found) return { ok: false, reason: "invalid" };
      if (found.revoked) return { ok: false, reason: "revoked" };
      if (found.expires_at && new Date(found.expires_at).getTime() <= Date.now()) {
        return { ok: false, reason: "expired" };
      }
      return { ok: false, reason: "exhausted" };
    }
    const user = await upsertAllowedUser(uid, platform, name);
    return {
      ok: true,
      status: "allowed",
      already: true,
      user,
    };
  }

  const claimed = await sql(
    `update invite_keys
     set uses = uses + 1, last_used_at = now()
     where code = $1
       and revoked = false
       and (expires_at is null or expires_at > now())
       and (max_uses is null or uses < max_uses)
     returning id, code, label, max_uses, uses, expires_at, revoked, created_at, last_used_at`,
    [normalized],
  );
  const invite = claimed[0];
  if (!invite) {
    const row = await sql(
      "select id, revoked, expires_at, max_uses, uses from invite_keys where code = $1 limit 1",
      [normalized],
    );
    const found = row[0];
    if (!found) return { ok: false, reason: "invalid" };
    if (found.revoked) return { ok: false, reason: "revoked" };
    if (found.expires_at && new Date(found.expires_at).getTime() <= Date.now()) {
      return { ok: false, reason: "expired" };
    }
    return { ok: false, reason: "exhausted" };
  }

  const user = await upsertAllowedUser(uid, platform, name);

  await sql(
    `insert into invite_redemptions (id, invite_id, user_id, redeemed_at)
     values ($1, $2, $3, now())`,
    [newId(), invite.id, uid],
  );

  return {
    ok: true,
    status: user?.status === "blocked" ? "blocked" : "allowed",
    invite: serializeInvite(invite),
    user,
  };
}
