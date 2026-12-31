import { useEffect, useState, useRef } from "react";
import { api } from "./api";
import type { Task } from "./types/task";
import "./Habits.css";

const rules = {
  daily: "Daily",
  weekly: "Weekly",
  biweekly: "Every two weeks",
  monthly: "Monthly",
  weekdays: "Selected weekdays",
  times: "Times per week",
  interval: "Every N days",
};
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
type Rule = keyof typeof rules;
type Habit = {
  id: string;
  title: string;
  start: string;
  zone: string;
  rule: Rule;
  amount: number;
  state: string;
  days: Record<string, boolean>;
  today: string;
  current: number;
  longest: number;
  percent: number;
};
type Props = {
  tasks: Task[];
  busy: boolean;
  mutate: (save: () => Promise<unknown>) => Promise<boolean>;
};
function description(h: Habit) {
  if (h.rule === "interval") return `Every ${h.amount} days`;
  if (h.rule === "times") return `${h.amount}× per week`;
  if (h.rule === "weekdays")
    return weekdays.filter((_, i) => h.amount & (1 << i)).join(", ");
  return rules[h.rule];
}

function Editor({
  habit: h,
  busy,
  mutate,
  close,
}: Omit<Props, "tasks"> & { habit?: Habit; close: () => void }) {
  const [rule, setRule] = useState<Rule>(h?.rule ?? "daily");
  const [mask, setMask] = useState(h?.rule === "weekdays" ? h.amount : 62);
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
  return (
    <form
      className="habit-editor"
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const body = {
          title: data.get("title"),
          start: data.get("start"),
          zone: h?.zone ?? data.get("zone"),
          rule,
          amount: rule === "weekdays" ? mask : Number(data.get("amount")),
        };
        if (
          await mutate(() =>
            api(h ? "habits/" + h.id : "habits", h ? "PUT" : "POST", body),
          )
        )
          close();
      }}
    >
      <label>
        Name
        <input
          name="title"
          autoFocus
          required
          maxLength={2000}
          defaultValue={h?.title}
        />
      </label>
      <label>
        Starts
        <input
          name="start"
          required
          type="date"
          min="1900-01-01"
          max="9999-12-31"
          defaultValue={h?.start ?? local}
        />
      </label>
      <label>
        Repeat
        <select value={rule} onChange={(e) => setRule(e.target.value as Rule)}>
          {Object.entries(rules).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {rule === "weekdays" && (
        <div className="habit-days">
          {weekdays.map((day, i) => (
            <button
              type="button"
              key={day}
              aria-pressed={!!(mask & (1 << i))}
              onClick={() => setMask(mask ^ (1 << i))}
            >
              {day}
            </button>
          ))}
        </div>
      )}
      {(rule === "interval" || rule === "times") && (
        <label key={rule}>
          {rule === "interval"
            ? "Days between occurrences"
            : "Occurrences per week"}
          <input
            type="number"
            name="amount"
            required
            min={1}
            max={rule === "times" ? 7 : 36500}
            defaultValue={h?.rule === rule ? h.amount : 3}
          />
        </label>
      )}
      {rule === "times" && (
        <small>
          Spread across each seven-day period starting on the start date.
        </small>
      )}
      <label>
        Time zone
        <input
          name="zone"
          required
          readOnly={!!h}
          defaultValue={
            h?.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
          }
        />
      </label>
      <div className="line">
        <button type="button" onClick={close}>
          Cancel
        </button>
        <button
          className="primary"
          disabled={busy || (rule === "weekdays" && !mask)}
        >
          Save habit
        </button>
      </div>
    </form>
  );
}

function Heatmap({ h, year }: { h: Habit; year: number }) {
  const [selected, select] = useState("");
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroll.current;
    const today = el?.querySelector<HTMLElement>("[data-today]");
    if (el && today) el.scrollLeft = today.offsetLeft - el.clientWidth * 0.8;
  }, [year, h.today]);
  const first = Date.UTC(year, 0, 1);
  const offset = new Date(first).getUTCDay();
  const count = (Date.UTC(year + 1, 0, 1) - first) / 86400000;
  function status(date: string) {
    if (date > h.today) return "Future";
    if (h.days[date]) return "Completed";
    if (h.days[date] === false) return date === h.today ? "Due" : "Missed";
    return "Unscheduled";
  }
  return (
    <>
      <div className="habit-scroll" ref={scroll}>
        <div className="habit-grid">
          {[
            "Jan",
            "Feb",
            "Mar",
            "Apr",
            "May",
            "Jun",
            "Jul",
            "Aug",
            "Sep",
            "Oct",
            "Nov",
            "Dec",
          ].map((name, i) => (
            <span
              key={name}
              style={{
                gridRow: 1,
                gridColumn:
                  Math.floor(
                    (offset + (Date.UTC(year, i, 1) - first) / 86400000) / 7,
                  ) + 1,
              }}
            >
              {name}
            </span>
          ))}
          {Array.from({ length: count }, (_, i) => {
            const date = new Date(first + i * 86400000)
              .toISOString()
              .slice(0, 10);
            const label = date + " · " + status(date);
            return (
              <button
                key={date}
                style={{
                  gridRow: ((offset + i) % 7) + 2,
                  gridColumn: Math.floor((offset + i) / 7) + 1,
                }}
                data-today={date === h.today || undefined}
                tabIndex={
                  date ===
                  (selected ||
                    (h.today.startsWith(String(year))
                      ? h.today
                      : year + "-01-01"))
                    ? 0
                    : -1
                }
                onKeyDown={(e) => {
                  const delta: Record<string, number> = {
                    ArrowUp: -1,
                    ArrowDown: 1,
                    ArrowLeft: -7,
                    ArrowRight: 7,
                  };
                  if (!delta[e.key]) return;
                  e.preventDefault();
                  const next =
                    scroll.current?.querySelectorAll("button")[
                      i + delta[e.key]
                    ];
                  if (next) {
                    next.focus();
                    next.click();
                  }
                }}
                data-status={status(date)}
                title={label}
                aria-label={label}
                aria-pressed={date === selected}
                onClick={() => select(date)}
              />
            );
          })}
        </div>
      </div>
      <small aria-live="polite">
        {selected
          ? selected + " · " + status(selected)
          : "Sun – Sat · Select a day for details"}
      </small>
    </>
  );
}

export default function Habits({ tasks, busy, mutate }: Props) {
  const [items, setItems] = useState<Habit[]>();
  const [error, setError] = useState("");
  const [editing, edit] = useState("");
  const [year, setYear] = useState(new Date().getFullYear());
  useEffect(() => {
    let active = true;
    api<Habit[]>("habits")
      .then((list) => {
        if (active) {
          setItems(list);
          setError("");
        }
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [tasks]);
  const close = () => edit("");
  return (
    <section className="habits">
      <div className="line">
        <div>
          <button
            aria-label="Previous year"
            disabled={year <= 1900}
            onClick={() => setYear(year - 1)}
          >
            ←
          </button>
          {year}
          <button
            aria-label="Next year"
            disabled={year >= 9999}
            onClick={() => setYear(year + 1)}
          >
            →
          </button>
        </div>
        <button className="primary" onClick={() => edit("new")}>
          + New habit
        </button>
      </div>
      {editing === "new" && (
        <Editor busy={busy} mutate={mutate} close={close} />
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : !items ? (
        <p>Loading…</p>
      ) : !items.length ? (
        <p>No habits yet.</p>
      ) : (
        <div className="habit-key">
          {["Completed", "Missed", "Due", "Unscheduled", "Future"].map((s) => (
            <span key={s}>
              <i data-status={s} />
              {s}
            </span>
          ))}
        </div>
      )}
      {items?.map((h) => {
        const path = "habits/" + h.id;
        const state = (s: string) => mutate(() => api(path + "/" + s, "PATCH"));
        return (
          <article key={h.id}>
            <strong>{h.title}</strong>
            <small>
              {description(h)} · {h.state} · {h.zone}
            </small>
            <Heatmap key={year} h={h} year={year} />
            <div className="habit-stats">
              <span>Current {h.current}</span>
              <span>Longest {h.longest}</span>
              <span>{h.percent}% completed</span>
            </div>
            {editing === h.id ? (
              <Editor habit={h} busy={busy} mutate={mutate} close={close} />
            ) : (
              <div className="habit-actions">
                <button onClick={() => edit(h.id)}>Edit</button>
                <button
                  disabled={busy}
                  onClick={() =>
                    state(h.state === "active" ? "paused" : "active")
                  }
                >
                  {h.state === "active" ? "Pause" : "Resume"}
                </button>
                {h.state !== "archived" && (
                  <button disabled={busy} onClick={() => state("archived")}>
                    Archive
                  </button>
                )}
                <button
                  disabled={busy}
                  onClick={() => {
                    if (confirm("Delete this habit and its entire history?"))
                      void mutate(() => api(path, "DELETE"));
                  }}
                >
                  Delete
                </button>
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}
