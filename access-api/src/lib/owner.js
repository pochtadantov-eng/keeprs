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

function pepper() {
  return process.env.ADMIN_PIN?.trim() || "keeprs-owner-pepper";
}

export function hashOwnerPin(pin) {
  return crypto
    .createHash("sha256")
    .update(pepper() + "\0" + String(pin || ""), "utf8")
    .digest("hex");
}

export async function getOwnerPinHash() {
  const rows = await sql(
    "select value from settings where key = 'owner_pin_hash' limit 1",
  );
  return rows[0]?.value || "";
}

export async function ownerPinConfigured() {
  return !!(await getOwnerPinHash());
}

export async function setOwnerPin(newPin) {
  const pin = String(newPin || "").trim();
  if (pin.length < 4 || pin.length > 128) {
    throw new Error("bad_pin");
  }
  const hash = hashOwnerPin(pin);
  await sql(
    `insert into settings (key, value) values ('owner_pin_hash', $1)
     on conflict (key) do update set value = excluded.value`,
    [hash],
  );
}

/** True if pin matches env ADMIN_PIN (master) or stored owner pin. */
export async function matchesOwnerPin(pin) {
  const got = String(pin || "").trim();
  if (got.length < 4 || got.length > 128) return false;
  const admin = process.env.ADMIN_PIN?.trim() || "";
  if (admin && timingSafeEqualStr(got, admin)) return true;
  const hash = await getOwnerPinHash();
  if (!hash) return false;
  return timingSafeEqualStr(hashOwnerPin(got), hash);
}

export async function ensureAllowlistMode() {
  await sql(
    `insert into settings (key, value) values ('mode', 'allowlist')
     on conflict (key) do update set value = 'allowlist'`,
  );
}
