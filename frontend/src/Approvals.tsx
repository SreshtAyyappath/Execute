import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";

type Request = { id: string; username: string; requested: string; remaining: number };

export default function Approvals() {
  const [items, setItems] = useState<Request[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState("");
  const [alerts, setAlerts] = useState(false);
  const panel = useRef<HTMLDetailsElement>(null);
  const generation = useRef(0);
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

  const refresh = useCallback(async () => {
    const n = ++generation.current;
    try {
      const list = await api<Request[]>("approvals");
      if (n === generation.current) setItems(list.map(item => ({...item,remaining:Date.now()+item.remaining})));
    } catch {
      if (n === generation.current) setMessage("Could not refresh. Try again.");
    }
  }, []);

  useEffect(() => {
    const review = () => {
      const details = panel.current;
      const dialog = details?.closest("dialog");
      if (!dialog || !details) return;
      if (!dialog.open) dialog.showModal();
      if (details.open) void refresh();
      else details.open = true;
      dialog.scrollTop = 0;
    };
    const visible = () => { if (!document.hidden && panel.current?.open && panel.current.closest("dialog")?.open) void refresh(); };
    const onMessage = (e: MessageEvent) => { if (e.data === "approvals") review(); else if (e.data === "pending") visible(); };
    const onLink = () => { if (location.hash === "#approvals") review(); };
    window.addEventListener("hashchange", onLink);
    if (location.hash === "#approvals") review();
    const dialog = panel.current?.closest("dialog");
    const collapse = () => { if (!dialog?.open && panel.current) panel.current.open = false; };
    dialog?.addEventListener("close", collapse);


    document.addEventListener("visibilitychange", visible);
    navigator.serviceWorker?.addEventListener("message", onMessage);
    if (supported) {
      api<{key: string; enabled:boolean}>("approvals/push").then(r => {setKey(r.key);setAlerts(r.enabled)})
        .catch(() => setMessage("Could not load notification settings."));
    }
    return () => {

      window.removeEventListener("hashchange", onLink);
      dialog?.removeEventListener("close", collapse);
      document.removeEventListener("visibilitychange", visible);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, [refresh, supported]);

  useEffect(() => {
    if (!items.length) return;
    const expires = Math.min(...items.map(item => item.remaining));
    const timer = window.setTimeout(() => {
      setItems(list => list.filter(item => item.remaining > Date.now()));
    }, Math.max(0, expires - Date.now()));
    return () => window.clearTimeout(timer);
  }, [items]);

  async function decide(item: Request, decision: "approve" | "decline") {
    setBusy(true);
    try {
      await api("approvals/" + item.id + "/" + decision, "POST");
      setMessage(decision === "approve" ? "Approved. They can now sign in." : "Request declined.");
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      await refresh();
      setBusy(false);
    }
  }

  async function toggleAlerts() {
    setBusy(true);
    try {
      if (alerts) {
        await api("approvals/push", "DELETE");
        setAlerts(false);
        setMessage("Signup notifications off.");
      } else {
        if (await Notification.requestPermission() !== "granted") {
          setMessage("Allow notifications in your device settings first.");
          return;
        }
        const { pushManager } = await navigator.serviceWorker.ready;
        const sub = await pushManager.getSubscription() ?? await pushManager.subscribe({
          userVisibleOnly: true, applicationServerKey: key,
        });
        const {endpoint, keys} = sub.toJSON();
        await api("approvals/push", "POST", {endpoint, keys});
        setAlerts(true);
        setMessage("Signup notifications enabled on this device.");
      }
    } catch {
      setMessage("Could not update alerts. Open Execute from your Home Screen and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details id="approvals" ref={panel} className="approvals" onToggle={e => {
      if (e.currentTarget.open) void refresh();
    }}>
      <summary>Signup requests{items.length > 0 && ` · ${items.length}`}</summary>
      {items.length === 0 && <p>No pending requests.</p>}
      {items.map(item => (
        <div key={item.id} className="request">
          <strong><bdi>{item.username}</bdi></strong>
          <small>Expires at {new Date(item.remaining).toLocaleTimeString()}</small>
          <button className="primary" disabled={busy} onClick={() => decide(item, "approve")}>Approve</button>
          <button disabled={busy} onClick={() => decide(item, "decline")}>Decline</button>
        </div>
      ))}
      <button onClick={refresh} disabled={busy}>Refresh</button>
      {supported ? (
        <button disabled={busy || !key} onClick={toggleAlerts}>{alerts ? "Turn off alerts" : "Notify me here"}</button>
      ) : <p>On iPhone, add Execute to the Home Screen and open it there for alerts.</p>}
      {message && <p role="status">{message}</p>}
    </details>
  );
}
