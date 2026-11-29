"use client";

import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { useCallback, useEffect, useState } from "react";

function fmt(ts) {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" });
  } catch {
    return String(ts);
  }
}

function ago(ts) {
  if (!ts) return "";
  const ms = Date.now() - new Date(ts).getTime();
  if (ms < 60_000) return "только что";
  if (ms < 3_600_000) return Math.floor(ms / 60_000) + " мин назад";
  if (ms < 86_400_000) return Math.floor(ms / 3_600_000) + " ч назад";
  return Math.floor(ms / 86_400_000) + " дн назад";
}

export default function AdminPage() {
  const [pin, setPin] = useState("");
  const [mode, setMode] = useState("open");
  const [users, setUsers] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [newId, setNewId] = useState("");
  const [newName, setNewName] = useState("");
  const [toast, setToast] = useState("");
  const [authenticated, setAuthenticated] = useState(false);
  const [bootstrap, setBootstrap] = useState(false);

  const showToast = (msg) => {
    setToast(msg);
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => setToast(""), 2400);
  };

  const loadSession = useCallback(async () => {
    const res = await fetch("/api/admin/session", { cache: "no-store" });
    const data = await res.json();
    setAuthenticated(!!data.authenticated);
    setBootstrap(!!data.bootstrap);
  }, []);

  const loadUsers = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/users", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error === "unauthorized" ? "Нужен вход" : (data.error || res.status));
      setMode(data.mode || "open");
      setUsers(data.users || []);
    } catch (e) {
      setError(e.message || String(e));
    }
    setBusy(false);
  }, []);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  useEffect(() => {
    if (authenticated) loadUsers();
  }, [authenticated, loadUsers]);

  const setupPasskey = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/register/options", {
        method: "POST",
        headers: { "content-type": "application/json", "x-admin-pin": pin },
      });
      const data = await res.json();
      if (!res.ok) {
        const msg =
          data.error === "rate_limited" ? "Слишком много попыток, попробуйте позже" :
          data.error === "unauthorized" ? "Неверный PIN" :
          data.error || res.status;
        throw new Error(msg);
      }
      const response = await startRegistration({ optionsJSON: data });
      const verify = await fetch("/api/admin/register/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ challengeKey: data.challengeKey, response }),
      });
      const out = await verify.json().catch(() => ({}));
      if (!verify.ok) throw new Error(out.error || verify.status);
      setAuthenticated(true);
      setBootstrap(false);
      showToast("Passkey добавлен");
      await loadUsers();
    } catch (e) {
      setError(e.message || String(e));
    }
    setBusy(false);
  };

  const loginPasskey = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/login/options", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || res.status);
      const response = await startAuthentication({ optionsJSON: data });
      const verify = await fetch("/api/admin/login/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ challengeKey: data.challengeKey, response }),
      });
      const out = await verify.json().catch(() => ({}));
      if (!verify.ok) throw new Error(out.error || verify.status);
      setAuthenticated(true);
      showToast("Вход выполнен");
      await loadUsers();
    } catch (e) {
      setError(e.message || String(e));
    }
    setBusy(false);
  };

  const logout = async () => {
    await fetch("/api/admin/logout", { method: "POST" });
    setAuthenticated(false);
    setUsers([]);
    await loadSession();
  };

  const setUser = async (id, status, name) => {
    setBusy(true);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, status, name }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || res.status);
      showToast(status === "allowed" ? "Разрешён" : status === "blocked" ? "Заблокирован" : "Обновлено");
      await loadUsers();
    } catch (e) {
      showToast(e.message || String(e));
    }
    setBusy(false);
  };

  const removeUser = async (id) => {
    setBusy(true);
    try {
      const res = await fetch("/api/users?id=" + encodeURIComponent(id), { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || res.status);
      showToast("Удалён");
      await loadUsers();
    } catch (e) {
      showToast(e.message || String(e));
    }
    setBusy(false);
  };

  const saveMode = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || res.status);
      showToast("Режим сохранён");
    } catch (e) {
      showToast(e.message || String(e));
    }
    setBusy(false);
  };

  return (
    <main
      style={{
        maxWidth: 820,
        margin: "0 auto",
        padding: "28px 18px 72px",
        fontFamily: 'Segoe UI, Helvetica Neue, sans-serif',
        color: "#f4f7fb",
        background:
          "radial-gradient(1200px 600px at 10% -10%, #1a2a40 0%, #0f141c 55%)",
        minHeight: "100vh",
        boxSizing: "border-box",
      }}
    >
      <h1 style={{ margin: "0 0 6px", fontSize: 28, letterSpacing: "-0.02em" }}>Кто пользуется Keeprs</h1>
      <p style={{ margin: "0 0 22px", color: "#8b97a8" }}>
        Список устройств и доступ к ним. Для входа используйте passkey на вашем устройстве.
      </p>

      {!authenticated ? (
        <section style={card}>
          <h2 style={h2}>{bootstrap ? "Первичная настройка" : "Вход в админку"}</h2>
          {bootstrap ? (
            <>
              <input
                type="password"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="ADMIN_PIN"
                style={input}
              />
              <p style={hint}>Один раз подтвердите ADMIN_PIN и привяжите passkey к вашему устройству.</p>
              <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                <button type="button" onClick={setupPasskey} style={btn} disabled={busy || !pin}>
                  Привязать устройство
                </button>
              </div>
            </>
          ) : (
            <>
              <p style={hint}>Войдите через passkey. После входа откроется список пользователей.</p>
              <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                <button type="button" onClick={loginPasskey} style={btn} disabled={busy}>
                  Войти через passkey
                </button>
              </div>
            </>
          )}
          {error ? <p style={{ ...hint, color: "#ff4766" }}>{error}</p> : null}
        </section>
      ) : (
        <>
          <section style={card}>
            <h2 style={h2}>Админка</h2>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" onClick={loadUsers} style={btnSecondary} disabled={busy}>
                Обновить список
              </button>
              <button type="button" onClick={logout} style={btnDanger}>
                Выйти
              </button>
            </div>
            {error ? <p style={{ ...hint, color: "#ff4766" }}>{error}</p> : null}
          </section>

          <section style={card}>
            <h2 style={h2}>Режим</h2>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <select value={mode} onChange={(e) => setMode(e.target.value)} style={{ ...input, maxWidth: 320 }}>
                <option value="open">Открыто (кроме заблокированных)</option>
                <option value="allowlist">Только разрешённые</option>
              </select>
              <button type="button" onClick={saveMode} style={btn} disabled={busy}>
                Применить
              </button>
            </div>
          </section>

          <section style={card}>
            <h2 style={h2}>Выдать вручную</h2>
            <div style={{ display: "grid", gap: 10, gridTemplateColumns: "1fr 1fr" }}>
              <input value={newId} onChange={(e) => setNewId(e.target.value)} placeholder="ID" style={input} />
              <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Имя" style={input} />
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
              <button type="button" style={btn} disabled={busy} onClick={() => setUser(newId, "allowed", newName)}>
                Разрешить
              </button>
              <button type="button" style={btnDanger} disabled={busy} onClick={() => setUser(newId, "blocked", newName)}>
                Заблокировать
              </button>
            </div>
          </section>

          <section style={card}>
            <h2 style={h2}>Пользователи · {users.length}</h2>
            {!users.length ? (
              <p style={hint}>Пока никто не заходил. Как только откроют приложение — появятся здесь.</p>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      {["ID", "Статус", "Активность", "Платформа", ""].map((t) => (
                        <th key={t} style={th}>
                          {t}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td style={td}>
                          <div style={{ fontFamily: "ui-monospace, Menlo, monospace", fontWeight: 700, letterSpacing: "0.06em" }}>
                            {u.id}
                          </div>
                          <div style={{ color: "#8b97a8", fontSize: 12 }}>{u.name || "без имени"}</div>
                        </td>
                        <td style={td}>
                          <span style={pill(u.status)}>{labelStatus(u.status)}</span>
                        </td>
                        <td style={td}>
                          <div>{ago(u.lastSeen)}</div>
                          <div style={{ color: "#8b97a8", fontSize: 12 }}>
                            {fmt(u.lastSeen)} · заходов {u.hits}
                          </div>
                        </td>
                        <td style={td}>{u.platform || "—"}</td>
                        <td style={td}>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            <button type="button" style={miniBtn} onClick={() => setUser(u.id, "allowed")} disabled={busy}>
                              Разрешить
                            </button>
                            <button type="button" style={miniDanger} onClick={() => setUser(u.id, "blocked")} disabled={busy}>
                              Блок
                            </button>
                            <button type="button" style={miniSecondary} onClick={() => removeUser(u.id)} disabled={busy}>
                              Удалить
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {toast ? (
        <div
          style={{
            position: "fixed",
            left: "50%",
            bottom: 24,
            transform: "translateX(-50%)",
            background: "#fff",
            color: "#111",
            padding: "10px 16px",
            borderRadius: 999,
            fontWeight: 600,
            zIndex: 20,
          }}
        >
          {toast}
        </div>
      ) : null}
    </main>
  );
}

function labelStatus(s) {
  if (s === "allowed") return "разрешён";
  if (s === "blocked") return "блок";
  return "ожидание";
}

function pill(status) {
  const color = status === "allowed" ? "#39cc83" : status === "blocked" ? "#ff4766" : "#8b97a8";
  return {
    display: "inline-block",
    padding: "3px 8px",
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 700,
    color,
    background: color + "33",
  };
}

const card = {
  background: "rgba(26,35,48,0.92)",
  border: "1px solid #2a3545",
  borderRadius: 18,
  padding: 16,
  marginBottom: 14,
};
const h2 = {
  margin: "0 0 12px",
  fontSize: 13,
  textTransform: "uppercase",
  letterSpacing: "0.08em",
  color: "#8b97a8",
};
const input = {
  width: "100%",
  border: "1px solid #2a3545",
  borderRadius: 12,
  background: "#0f141c",
  color: "#f4f7fb",
  font: "inherit",
  padding: "12px 14px",
  outline: "none",
  boxSizing: "border-box",
};
const hint = { margin: "8px 0 0", fontSize: 12, color: "#8b97a8", lineHeight: 1.4 };
const btn = {
  border: 0,
  borderRadius: 12,
  padding: "11px 16px",
  font: "inherit",
  fontWeight: 600,
  background: "#3c95fa",
  color: "#fff",
  cursor: "pointer",
};
const btnSecondary = { ...btn, background: "#273141" };
const btnDanger = { ...btn, background: "#ff4766" };
const miniBtn = { ...btn, padding: "8px 10px", fontSize: 13 };
const miniDanger = { ...btnDanger, padding: "8px 10px", fontSize: 13 };
const miniSecondary = { ...btnSecondary, padding: "8px 10px", fontSize: 13 };
const th = {
  textAlign: "left",
  padding: "10px 8px",
  color: "#8b97a8",
  fontSize: 12,
  fontWeight: 600,
  textTransform: "uppercase",
  letterSpacing: "0.04em",
};
const td = { textAlign: "left", padding: "10px 8px", borderTop: "1px solid #2a3545", verticalAlign: "middle" };
