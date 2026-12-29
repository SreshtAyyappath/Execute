import { useState } from "react";
import { api } from "./api";

type User = { id: string; username: string; enabled: boolean; completionSalute: boolean; owner: boolean };

export default function Users() {
  const [users, setUsers] = useState<User[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      setUsers(await api<User[]>("users"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function toggle(user: User, completionSalute = false) {
    setBusy(true);
    setError("");
    try {
      const enabled = completionSalute || !user.enabled;
      const next = { enabled, completionSalute: completionSalute && !user.completionSalute };
      await api(
        `users/${user.id}/modi-mode`, "PUT", next,
      );
      setUsers(list => list.map(u => u.id === user.id ? { ...u, ...next } : u));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="user-list" onToggle={e => { if (e.currentTarget.open) void load(); }}>
      <summary>Users</summary>
      <p>Modi mode adds a sign-in salute and occasional silent Modi or BJP surprises on the task list. Enable Completion salute to celebrate each completed task.</p>
      {users.map(user =>
        <div className="user-setting" key={user.id}>
          <bdi>{user.username}</bdi>
          {user.owner ? <small>Owner</small> : (
            <div>
            <button role="switch" aria-checked={user.enabled}
              aria-label={`Modi mode for ${user.username}`} disabled={busy}
              onClick={() => toggle(user)}>
              Modi mode <span />
            </button>
            {user.enabled && (
              <button role="switch" aria-checked={user.completionSalute}
                aria-label={`Completion salute for ${user.username}`} disabled={busy}
                onClick={() => toggle(user, true)}>
                Completion salute <span />
              </button>
            )}
            </div>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <button disabled={busy} onClick={load}>{busy ? "Updating…" : "Refresh users"}</button>
    </details>
  );
}
