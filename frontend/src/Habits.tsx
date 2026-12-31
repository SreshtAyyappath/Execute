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

const dayMs = 86400000;
const weeks = 53;
const monthName = new Intl.DateTimeFormat("en-US", {
  month: "short",
  timeZone: "UTC",
});

// Compute each step from the original date so March 31 → February 28
// → January 31 never drifts to the 28th.
function monthsBefore(today: string, back: number) {
  const anchor = new Date(today + "T00:00:00Z");
  const year = anchor.getUTCFullYear();
  const month = anchor.getUTCMonth() - back;
  const limit = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(anchor.getUTCDate(), limit)));
}

function Heatmap({ h, back }: { h: Habit; back: number }) {
  const [selected, select] = useState("");
  const scroll = useRef<HTMLDivElement>(null);
  const anchor = monthsBefore(h.today, back);
  const first =
    anchor.getTime() - (anchor.getUTCDay() + 7 * (weeks - 1)) * dayMs;
  const dates = Array.from({ length: weeks * 7 }, (_, i) =>
    new Date(first + i * dayMs).toISOString().slice(0, 10),
  );
  const last = dates[dates.length - 1];
  useEffect(() => {
    const el = scroll.current;
    if (!el) return;
    el.scrollLeft = el.scrollWidth;
    const observer = new ResizeObserver(() => {
      el.scrollLeft = el.scrollWidth;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [first]);
  const focusDate = selected || (back ? last : h.today);
  function status(date: string) {
    if (date > h.today) return "Future";
    if (h.days[date]) return "Completed";
    if (h.days[date] === false) return date === h.today ? "Due" : "Missed";
    return "Unscheduled";
  }
  return (
    <>
      <div className="habit-calendar">
        <div className="habit-weekdays" aria-hidden="true">
          {["Mon", "Wed", "Fri"].map((day, i) => (
            <span key={day} style={{ gridRow: 3 + i * 2 }}>
              {day}
            </span>
          ))}
        </div>
        <div className="habit-scroll" ref={scroll}>
          <div className="habit-grid">
            {dates.map((date, i) => {
              if (date > h.today || !date.endsWith("-01")) return null;
              const column = Math.floor(i / 7);
              return (
                <span
                  key={date}
                  style={{
                    gridRow: 1,
                    gridColumn: Math.min(column, weeks - 2) + 1 + " / span 2",
                  }}
                >
                  {monthName.format(new Date(date))}
                </span>
              );
            })}
            {dates.map((date, i) => {
              const label = date + " · " + status(date);
              return (
                <button
                  key={date}
                  style={{
                    gridRow: (i % 7) + 2,
                    gridColumn: Math.floor(i / 7) + 1,
                  }}
                  data-today={date === h.today || undefined}
                  tabIndex={date === focusDate ? 0 : -1}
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
      </div>
      <small aria-live="polite">
        {selected
          ? selected + " · " + status(selected)
          : dates[0] + " – " + last}
      </small>
    </>
  );
}

export default function Habits({ tasks, busy, mutate }: Props) {
  const [items, setItems] = useState<Habit[]>();
  const [error, setError] = useState("");
  const [editing, edit] = useState("");
  const [back, setBack] = useState(0);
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
  const today = items?.[0]?.today ?? new Date().toISOString().slice(0, 10);
  const end = monthsBefore(today, back);
  return (
    <section className="habits">
      <div className="line">
        <div>
          <button
            aria-label="Previous month"
            disabled={end.getTime() <= Date.UTC(1900, 0, 31)}
            onClick={() => setBack(back + 1)}
          >
            ←
          </button>
          <span aria-live="polite">
            {back ? monthName.format(end) + " " + end.getUTCFullYear() : "Last 12 months"}
          </span>
          <button
            aria-label="Next month"
            disabled={!back}
            onClick={() => setBack(back - 1)}
          >
            →
          </button>
          {back > 0 && <button onClick={() => setBack(0)}>Today</button>}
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
            <Heatmap key={back + "-" + h.today} h={h} back={back} />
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
