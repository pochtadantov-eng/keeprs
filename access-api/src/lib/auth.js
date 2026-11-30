import crypto from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { getIdentity as getCursorIdentity } from "../../cursor/identity.js";
import { adminAuthorized, json, serverError, sql } from "./db";

export async function getIdentity(request) {
  return getCursorIdentity(request);
}

const SESSION_COOKIE = "keeprs_admin_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;

function rpIdFrom(request) {
  const fwd = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const host = fwd.split(",")[0].trim().split(":")[0];
  if (host) return host;
  return new URL(request.url).hostname;
}

function originFrom(request) {
  const proto = (request.headers.get("x-forwarded-proto") || "https").split(",")[0].trim();
  const fwd = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const host = fwd.split(",")[0].trim();
  if (host) return `${proto}://${host}`;
  return new URL(request.url).origin;
}

function randomId() {
  return crypto.randomBytes(24).toString("base64url");
}

function cookieValue(request, name) {
  const raw = request.headers.get("cookie") || "";
  const match = raw.match(new RegExp(`(?:^|; )${name}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : "";
}

export async function readAdminSession(request) {
  const sid = cookieValue(request, SESSION_COOKIE);
  if (!sid) return null;
  const rows = await sql(
    "select id, user_id, expires_at from admin_sessions where id = $1 limit 1",
    [sid],
  );
  const session = rows[0];
  if (!session) return null;
  if (new Date(session.expires_at).getTime() <= Date.now()) {
    await sql("delete from admin_sessions where id = $1", [sid]);
    return null;
  }
  return session;
}

export async function requireAdminSession(request) {
  const session = await readAdminSession(request);
  if (!session) return { ok: false, response: json(request, { error: "unauthorized" }, 401) };
  return { ok: true, session };
}

function appendSessionCookie(response, id) {
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(id)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    "Secure",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  response.headers.append("set-cookie", attrs.join("; "));
}

export function clearSessionCookie(response) {
  response.headers.append(
    "set-cookie",
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=0`,
  );
}

async function saveChallenge(key, kind, challenge, userId) {
  await sql(
    `insert into auth_challenges (key, kind, challenge, user_id, created_at)
     values ($1, $2, $3, $4, now())
     on conflict (key) do update set kind = excluded.kind, challenge = excluded.challenge, user_id = excluded.user_id, created_at = now()`,
    [key, kind, challenge, userId],
  );
}

async function takeChallenge(key, kind) {
  const rows = await sql(
    "select key, challenge, user_id, created_at from auth_challenges where key = $1 and kind = $2 limit 1",
    [key, kind],
  );
  const row = rows[0];
  if (!row) return null;
  await sql("delete from auth_challenges where key = $1", [key]);
  if (Date.now() - new Date(row.created_at).getTime() > 10 * 60 * 1000) return null;
  return row;
}

export async function registrationOptions(request, userId) {
  const rpID = rpIdFrom(request);
  const challengeKey = randomId();
  const creds = await sql(
    "select credential_id, transports from admin_credentials where user_id = $1",
    [userId],
  );
  const options = await generateRegistrationOptions({
    rpName: "Keeprs Access",
    rpID,
    userName: userId,
    userID: new TextEncoder().encode(userId),
    attestationType: "none",
    excludeCredentials: creds.map((c) => ({
      id: c.credential_id,
      transports: String(c.transports || "").split(",").filter(Boolean),
    })),
    authenticatorSelection: {
      residentKey: "preferred",
      userVerification: "required",
    },
  });
  await saveChallenge(challengeKey, "register", options.challenge, userId);
  return { ...options, challengeKey };
}

export async function verifyRegistration(request, body) {
  const record = await takeChallenge(String(body.challengeKey || ""), "register");
  if (!record) return { ok: false, reason: "bad_challenge" };
  if (!(await bootstrapAllowed())) return { ok: false, reason: "bootstrap_closed" };
  const verification = await verifyRegistrationResponse({
    response: body.response,
    expectedChallenge: record.challenge,
    expectedOrigin: originFrom(request),
    expectedRPID: rpIdFrom(request),
    requireUserVerification: true,
  });
  if (!verification.verified || !verification.registrationInfo) {
    return { ok: false, reason: "registration_failed" };
  }
  const { credential } = verification.registrationInfo;
  const inserted = await sql(
    `insert into admin_credentials (id, user_id, credential_id, public_key, counter, transports)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (user_id) do nothing
     returning id`,
    [
      randomId(),
      record.user_id,
      credential.id,
      Buffer.from(credential.publicKey).toString("base64url"),
      Number(credential.counter || 0),
      Array.isArray(body.response?.response?.transports)
        ? body.response.response.transports.join(",")
        : "",
    ],
  );
  if (!inserted.length) return { ok: false, reason: "bootstrap_closed" };
  return { ok: true, userId: record.user_id };
}

export async function authenticationOptions(request) {
  const challengeKey = randomId();
  const creds = await sql(
    "select credential_id, transports from admin_credentials order by created_at asc",
  );
  const options = await generateAuthenticationOptions({
    rpID: rpIdFrom(request),
    allowCredentials: creds.map((c) => ({
      id: c.credential_id,
      transports: String(c.transports || "").split(",").filter(Boolean),
    })),
    userVerification: "required",
  });
  await saveChallenge(challengeKey, "login", options.challenge, "owner");
  return { ...options, challengeKey };
}

export async function verifyAuthentication(request, body) {
  const record = await takeChallenge(String(body.challengeKey || ""), "login");
  if (!record) return { ok: false, reason: "bad_challenge" };
  const id = body.response?.id || body.response?.rawId;
  const rows = await sql(
    "select id, credential_id, public_key, counter from admin_credentials where credential_id = $1 limit 1",
    [id],
  );
  const cred = rows[0];
  if (!cred) return { ok: false, reason: "unknown_credential" };
  const verification = await verifyAuthenticationResponse({
    response: body.response,
    expectedChallenge: record.challenge,
    expectedOrigin: originFrom(request),
    expectedRPID: rpIdFrom(request),
    requireUserVerification: true,
    credential: {
      id: cred.credential_id,
      publicKey: Buffer.from(cred.public_key, "base64url"),
      counter: Number(cred.counter || 0),
    },
  });
  if (!verification.verified) return { ok: false, reason: "login_failed" };
  await sql("update admin_credentials set counter = $2 where id = $1", [
    cred.id,
    Number(verification.authenticationInfo.newCounter || 0),
  ]);
  return { ok: true, userId: "owner" };
}

export async function createAdminSession(request, userId) {
  const id = randomId();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  await sql(
    "insert into admin_sessions (id, user_id, expires_at) values ($1, $2, $3)",
    [id, userId, expiresAt],
  );
  const response = json(request, { ok: true });
  appendSessionCookie(response, id);
  return response;
}

export async function logoutAdminSession(request) {
  const sid = cookieValue(request, SESSION_COOKIE);
  if (sid) await sql("delete from admin_sessions where id = $1", [sid]);
  const response = json(request, { ok: true });
  clearSessionCookie(response);
  return response;
}

export async function bootstrapAllowed() {
  const rows = await sql("select count(*)::int as n from admin_credentials");
  return Number(rows[0]?.n || 0) === 0;
}

function ownerEmails() {
  return String(process.env.ADMIN_OWNER_EMAIL || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function isOwnerIdentity(identity) {
  const allowed = ownerEmails();
  if (!allowed.length) return false;
  const email = String(identity?.email || "").trim().toLowerCase();
  return !!email && allowed.includes(email);
}

/**
 * Admin APIs: owner Cursor identity, passkey/PIN session, or ADMIN_PIN header.
 * Random signed-in Cursor users are never admin. PIN is for in-app owner tools
 * (Capacitor) where browser cookies/passkeys are unavailable.
 */
export async function requireAdminAccess(request) {
  const identity = await getCursorIdentity(request);
  if (identity.verified && isOwnerIdentity(identity)) {
    return { ok: true, via: identity.simulated ? "cursor-dev" : "cursor", identity };
  }
  // Local-only: allow simulated viewer when owner email is unset.
  if (
    identity.verified &&
    identity.simulated &&
    !process.env.CURSOR_APP_ID &&
    !process.env.VERCEL &&
    ownerEmails().length === 0
  ) {
    return { ok: true, via: "cursor-dev", identity };
  }
  const session = await requireAdminSession(request);
  if (session.ok) return { ...session, via: "session" };

  const pinHeader =
    request.headers.get("x-admin-pin") || request.headers.get("x-admin-token");
  if (pinHeader) {
    const pin = await adminAuthorized(request);
    if (pin.ok) return { ok: true, via: "pin" };
    const status =
      pin.reason === "rate_limited" ? 429 :
      pin.reason === "admin_pin_unset" ? 503 :
      401;
    return { ok: false, response: json(request, { error: pin.reason || "unauthorized" }, status) };
  }

  return { ok: false, response: json(request, { error: "unauthorized" }, 401) };
}

export function authServerError(request) {
  return serverError(request);
}
