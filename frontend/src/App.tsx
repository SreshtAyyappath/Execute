import { prepareImpact } from "./impact";
import Habits from "./Habits";
import Users from "./Users";
import ModiMode, { useSurprisePreference } from "./ModiMode";
import Approvals from "./Approvals";
import { warmCampfire } from "./fireAtlas";
import { useState, useRef, useEffect, useCallback } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { Task, Effect, Change } from "./types/task";
import { api, Unauthorized } from "./api";
import TaskRow from "./TaskRow";
import CompletionPreview from "./CompletionPreview";
import { useCompletionMotion } from "./useCompletionMotion";
import "./App.css";

import SignupDance from "./SignupDance";
import SignInSalute from "./SignInSalute";

function Login({
  setup,
  registration,
  approval,
  approvalNotice,
  clearError,
  submit,
  busy,
}: {
  setup: boolean;
  registration: boolean;
  approval: boolean;
  approvalNotice: string;
  clearError: () => void;
  submit: (data: FormData, signup: boolean) => Promise<boolean>;
  busy: boolean;
}) {
  const [signup, setSignup] = useState(false);
  const [sent, setSent] = useState(false);
  const creating = setup || (registration && signup);
  const [dancing, setDancing] = useState(false);
  useEffect(() => {
    if (!sent) return;
    const dismiss = () => {
      setDancing(false);
      setSent(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", dismiss);
    const start = window.setTimeout(() => setDancing(true), 4000);
    const finish = window.setTimeout(dismiss, 4000 + 2980);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", dismiss);
      window.clearTimeout(start);
      window.clearTimeout(finish);
    };
  }, [sent]);

  if (sent) {
    return (
      <section className="approval-popup" role="status">
        <motion.div
          key={dancing ? "exit" : "enter"}
          initial={{ opacity: 1 }}
          animate={dancing ? { opacity: 0, transition: { delay: 2.7, duration: 0.22 } } : { opacity: 1 }}
        >
          <span>
            {dancing
              ? <SignupDance text={approvalNotice} />
              : <strong>{approvalNotice}</strong>}
            <br />
            Request sent. It expires in 10 minutes.
          </span>
        </motion.div>
      </section>
    );
  }
  return (
    <form
      className="login"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        setSent(false);
        void submit(new FormData(form), creating && !setup).then(ok => {
          if (ok && signup && approval) {
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            setSent(true);
            setSignup(false);
            form.reset();
          }
        });
      }}
    >
      <h1>execute.</h1>
      {creating && (
        <p>{approval && signup ? (
          <><strong className="approval-notice">{approvalNotice}</strong><br />Requests expire after 10 minutes.</>
        ) : "Create your account to get started."}</p>
      )}
      <label>
        Username
        <input name="username" autoComplete="username" required />
      </label>
      <label>
        Password
        <input
          type="password"
          name="password"
          autoComplete={creating ? "new-password" : "current-password"}
          aria-describedby={creating ? "password-help" : undefined}
          required
        />
      </label>
      {creating && (
        <small id="password-help">
          12–72 bytes. Most letters count as one byte.
        </small>
      )}
      <button className="primary" disabled={busy}>
        {creating ? (approval && signup ? "Request access" : "Create account") : "Sign in"}
      </button>
      {registration && !setup && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setSent(false);
            clearError();
            setSignup(!signup);
          }}
        >
          {signup ? "Back to sign in" : "Sign up"}
        </button>
      )}
    </form>
  );
}

export default function App() {
  const [approvalNotice, setApprovalNotice] = useState("");
  const [approval, setApproval] = useState(false);
  const [username, setUsername] = useState("");
  const signedIn = useRef(false);
  const [salute, setSalute] = useState(false);
  const finishSalute = useCallback(() => setSalute(false), []);
  const [owner, setOwner] = useState(false);
  const [completionSalute, setCompletionSalute] = useState(false);
  const [completion, setCompletion] = useState(0);
  const [modiMode, setModiMode] = useState(false);
  const { muted, mute } = useSurprisePreference();
  const [registration, setRegistration] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [effect, setEffect] = useState<Effect>("strike");
  const { reduced, override, setAllowed } = useCompletionMotion();
  const activeEffect =
    reduced && !override && effect !== "instant" ? "stationary" : effect;
  useEffect(() => {
    if (activeEffect === "fire") warmCampfire();
  }, [activeEffect]);
  const [status, setStatus] = useState<"loading" | "login" | "setup" | "ready">(
    "loading",
  );
  const [error, setError] = useState("");
  const [online, setOnline] = useState(navigator.onLine);
  const [pending, setPending] = useState(false);
  const [habits, setHabits] = useState(false);
  const [history, setHistory] = useState(false);
  const [search, setSearch] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [undo, setUndo] = useState<string>();
  const [removed, setRemoved] = useState<string>();
  const request = useRef<string | undefined>(undefined);
  const input = useRef<HTMLTextAreaElement>(null);
  const settings = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const generation = useRef(0);
  const [refreshing, setRefreshing] = useState(false);
  const busy = pending || !online;
  const failure = useCallback((err: unknown) => {
    if (err instanceof Unauthorized) {
      setStatus("login");
      setTasks([]);
      setUndo(undefined);
    }
    setError(
      err instanceof TypeError || err instanceof DOMException
        ? "Connection lost. Refresh to check what was saved."
        : String((err as Error).message),
    );
  }, []);
  const refresh = useCallback(async () => {
    if (lock.current) return;
    const n = ++generation.current;
    setRefreshing(true);
    try {
      const [list, prefs] = await Promise.all([
        api<Task[]>("tasks"),
        api<{ approval?: boolean; canApprove?: boolean; modiMode?: boolean; completionSalute?: boolean; username: string; effect: Effect }>("preferences"),
      ]);
      if (n !== generation.current) return;
      setUndo((id) =>
        list.some((t) => t.id === id && t.completed_at) ? id : undefined,
      );
      setTasks(list);
      setEffect(prefs.effect);
      setUsername(prefs.username);
      if (signedIn.current) {
        signedIn.current = false;
        setSalute(!!prefs.modiMode);
      }
      setOwner(!!prefs.canApprove);
      setApproval(!!prefs.approval);
      setCompletionSalute(!!prefs.completionSalute);
      setModiMode(!!prefs.modiMode);
      setStatus("ready");
      setError("");
    } catch (err) {
      if (n !== generation.current) return;
      if (!(err instanceof Unauthorized)) return failure(err);
      signedIn.current = false;
      setSalute(false);
      setTasks([]);
      setUndo(undefined);
      try {
        const { available, registration, approval, approvalNotice } = await api<{
          available: boolean;
          registration?: boolean;
          approval?: boolean;
          approvalNotice?: string;
        }>("setup");
        if (n !== generation.current) return;
        setRegistration(!!registration);
        setApproval(!!approval);
        setApprovalNotice(approvalNotice ?? "");
        setStatus(available ? "setup" : "login");
        setError("");
      } catch (error) {
        if (n === generation.current) {
          setStatus("loading");
          failure(error);
        }
      }
    } finally {
      if (n === generation.current) setRefreshing(false);
    }
  }, [failure]);
  useEffect(() => {
    function sync() {
      setOnline(navigator.onLine);
      if (navigator.onLine && !document.querySelector("li dialog[open]"))
        void refresh();
    }
    function keys(e: KeyboardEvent) {
      if (
        document.querySelector("dialog[open]") ||
        /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName) ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return;
      if (e.key === "/") {
        e.preventDefault();
        setHabits(false);
        setSearch("");
      }
      if (e.key === "n") {
        e.preventDefault();
        input.current?.focus();
      }
    }
    function resume() {
      if (document.visibilityState === "visible") sync();
    }
    const timer = window.setInterval(resume, 60000);
    document.addEventListener("visibilitychange", resume);
    sync();
    window.addEventListener("focus", sync);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    window.addEventListener("keydown", keys);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("focus", sync);
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
      window.removeEventListener("keydown", keys);
    };
  }, [refresh]);
  useEffect(() => {
    if (undo) {
      const timer = setTimeout(() => setUndo(undefined), 9000);
      return () => clearTimeout(timer);
    }
  }, [undo]);

  useEffect(() => {
    if (!draft) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [draft]);

  async function mutate(
    save: () => Promise<unknown>,
    success: () => void = () => {},
    reload = true,
  ) {
    if (lock.current || pending || !navigator.onLine) return false;
    generation.current++;
    setRefreshing(false);
    lock.current = true;
    setPending(true);
    setError("");
    try {
      await save();
      success();
    } catch (err) {
      failure(err);
      setPending(false);
      return false;
    } finally {
      lock.current = false;
    }
    if (reload) await refresh();
    setPending(false);
    return true;
  }
  function create() {
    if (!draft.trim()) return;
    request.current ??= crypto.randomUUID();
    return mutate(
      () => api("tasks", "POST", { title: draft, request_id: request.current }),
      () => {
        request.current = undefined;
        setDraft("");
        setRemoved(undefined);
        if (input.current) input.current.style.height = "";
      },
    );
  }
  function change(id: string, action: Change, title?: string) {
    if (action === "complete" && activeEffect === "explosion") prepareImpact();
    const path =
      "tasks/" + id + (["edit", "delete"].includes(action) ? "" : "/" + action);
    return mutate(
      () =>
        api(
          path,
          action === "delete" ? "DELETE" : "PATCH",
          action === "edit" ? { title } : undefined,
        ),
      () => {
        setRemoved(action === "complete" ? id : undefined);
        if (action === "complete") {
          setUndo(id);
          if (completionSalute && modiMode && !muted) setCompletion(n => n + 1);
        } else if (undo === id) setUndo(undefined);
      },
    );
  }
  const visible = tasks.filter(
    (t) =>
      !!t.completed_at === history &&
      t.title.toLowerCase().includes(search?.trim().toLowerCase() || ""),
  );
  const alert = !online ? "Offline · Changes cannot be saved" : error;
  return (
    <main>
      {status === "loading" && <p>{!alert && "Loading…"}</p>}
      {(status === "login" || status === "setup") && (
        <Login
          setup={status === "setup"}
          busy={busy}
          registration={registration}
          approval={approval}
          approvalNotice={approvalNotice}
          clearError={() => setError("")}
          submit={(data, signup) =>
            mutate(
              () => api(signup ? "signup" : status, "POST", Object.fromEntries(data)),
              () => { signedIn.current = !signup && status === "login"; },
              !(signup && approval),
            )
          }
        />
      )}
      {status === "ready" && salute && <SignInSalute onFinish={finishSalute} />}
      {status === "ready" && !salute && (
        <>
          {modiMode && !muted && <ModiMode completion={completion} />}
          <header className="line">
            <h1>execute.</h1>
            <div>
              <button
                aria-label="Refresh tasks"
                title="Refresh tasks"
                disabled={busy || refreshing}
                aria-busy={refreshing}
                onClick={() => refresh()}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M20 10a8 8 0 1 0-.7 6M20 4v6h-6"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              <button
                aria-label="Search"
                onClick={() => {setHabits(false);setSearch(search === null ? "" : null)}}
              >
                <svg viewBox="0 0 24 24">
                  <circle cx="10" cy="10" r="7" />
                  <path d="m15 15 6 6" />
                </svg>
              </button>
              <button
                aria-label="Settings"
                onClick={() => settings.current?.showModal()}
              >
                <svg viewBox="0 0 24 24">
                  <path d="M2 7h5m4 0h11M2 17h11m4 0h5" />
                  <circle cx="9" cy="7" r="2.3" />
                  <circle cx="15" cy="17" r="2.3" />
                </svg>
              </button>
            </div>
          </header>
          <nav>
            {["Active", "Completed"].map((name, i) => (
              <button
                key={name}
                aria-pressed={!habits && history === !!i}
                onClick={() => {
                  setHabits(false);
                  setHistory(!!i);
                  setRemoved(undefined);
                }}
              >
                {name}
                <sup>
                  {tasks.filter((t) => !!t.completed_at === !!i).length}
                </sup>
              </button>
            ))}
            <button aria-pressed={habits} onClick={()=>{setHabits(true);setSearch(null)}}>Habits</button>
          </nav>
          {habits ? <Habits tasks={tasks} busy={busy} mutate={mutate}/> : <>
          {search !== null ? (
            <div className="line search">
              <input
                type="search"
                aria-label="Search tasks"
                placeholder="Search tasks"
                autoFocus
                value={search}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setSearch(null);
                }}
                onChange={(e) => setSearch(e.target.value)}
              />
              <button onClick={() => setSearch(null)}>Close</button>
            </div>
          ) : (
            !history && (
              <form
                className="composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  create();
                }}
              >
                <button aria-label="Add task" disabled={busy || !draft.trim()}>
                  +
                </button>
                <textarea
                  rows={1}
                  ref={input}
                  aria-label="New task"
                  placeholder="Add a task"
                  maxLength={2000}
                  readOnly={pending}
                  value={draft}
                  onChange={(e) => {
                    request.current = undefined;
                    setDraft(e.target.value);
                    e.target.style.height = "auto";
                    e.target.style.height = e.target.scrollHeight + "px";
                  }}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      create();
                    }
                  }}
                />
                {draft.trim() && <button disabled={busy}>Add</button>}
              </form>
            )
          )}
          <ol>
            <AnimatePresence
              initial={false}
              custom={{ id: removed, effect: activeEffect }}
            >
              {visible.map((task, index) => (
                <TaskRow
                  reduced={reduced}
                  alert={alert}
                  key={task.id}
                  task={task}
                  index={index}
                  count={visible.length}
                  busy={busy}
                  searching={!!search}
                  onChange={(a, v) => change(task.id, a, v)}
                />
              ))}
            </AnimatePresence>
          </ol>
          {!visible.length && (
            <p>
              {search
                ? "No matches here."
                : history
                  ? "No completed tasks yet."
                  : "Nothing on your list."}
            </p>
          )}
          </>}
          <dialog ref={settings} aria-label="Settings">
            <div className="line">
              <strong>Settings</strong>
              <button onClick={() => settings.current?.close()}>Close</button>
            </div>
            <p className="account-name">Signed in as <bdi>{username}</bdi></p>
            {owner && approval && <Approvals />}
            {owner && <Users />}
            <label className="motion-choice">
              <input type="checkbox" checked={modiMode} disabled={busy}
                onChange={e => {
                  const enabled = e.target.checked;
                  void mutate(() => api("preferences", "PUT", { modiMode: enabled }));
                }} />
              Modi Mode
            </label>
            {modiMode && (
              <label className="motion-choice">
                <input type="checkbox" checked={completionSalute} disabled={busy}
                  onChange={e => {
                    const enabled = e.target.checked;
                    void mutate(() => api("preferences", "PUT", { completionSalute: enabled }));
                  }} />
                Completion salute
              </label>
            )}
            {modiMode && (
              <label className="motion-choice">
                <input type="checkbox" checked={muted} onChange={e => mute(e.target.checked)} />
                Disable surprises on this device
              </label>
            )}
            {alert && <p role="alert">{alert}</p>}
            <label>
              Completion effect
              <select
                disabled={busy}
                value={effect}
                onChange={(e) => {
                  const next = e.target.value;
                  mutate(() => api("preferences", "PUT", { effect: next }));
                }}
              >
                <option value="explosion">Explosion</option>
                <option value="fire">Fire</option>
                <option value="strike">Strike through</option>
                <option value="fade">Fade out</option>
                <option value="instant">Instant</option>
              </select>
            </label>
            {(reduced || override) && (
              <>
                {reduced && (
                  <small>
                    Reduced motion uses a stationary strike-through.
                  </small>
                )}
                <label className="motion-choice">
                  <input
                    type="checkbox"
                    checked={override}
                    onChange={(e) => setAllowed(e.target.checked)}
                  />
                  Use full animations on this device
                </label>
              </>
            )}
            {effect === "explosion" && <small>Plays a sound on impact.</small>}
            <CompletionPreview key={activeEffect} effect={activeEffect} />
            <p>
              Swipe right or tap a number to complete. Use ··· to edit or
              reorder.
            </p>
            <p>Press N to add, / to search, Shift + Enter for a new line.</p>
            <button
              disabled={busy}
              onClick={() =>
                (!draft ||
                  confirm("Discard your unsaved draft and sign out?")) &&
                mutate(
                  () => api("logout", "POST"),
                  () => {
                    setStatus("login");
                    setUsername("");
                    setTasks([]);
                    setDraft("");
                    setSearch(null);
                    setUndo(undefined);
                    setHabits(false);
                    setHistory(false);
                  },
                )
              }
            >
              Sign out
            </button>
          </dialog>
        </>
      )}
      {alert ? (
        <aside role="alert">
          {alert === approvalNotice ? <strong>{alert}</strong> : alert} {online && <button onClick={() => refresh()}>Refresh</button>}
        </aside>
      ) : (
        undo && (
          <aside role="status">
            Completed{" "}
            <button disabled={busy} onClick={() => change(undo, "restore")}>
              Undo
            </button>
          </aside>
        )
      )}
    </main>
  );
}
