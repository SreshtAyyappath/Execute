import Explosion from "./Explosion";
import Campfire from "./Campfire";
import { useRef, useState } from "react";
import { motion, useIsPresent, usePresenceData } from "motion/react";
import type { Task, Change } from "./types/task";
import {
  effects,
  isSwipe,
  completionClass,
  type DisplayEffect,
} from "./effects";
type Props = {
  reduced: boolean;
  alert: string;
  task: Task;
  index: number;
  count: number;
  busy: boolean;
  searching: boolean;
  onChange: (action: Change, title?: string) => Promise<boolean>;
};
function stamp(date: string) {
  return new Date(date).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
export default function TaskRow({
  reduced,
  alert,
  task,
  index,
  count,
  busy,
  searching,
  onChange,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const [value, setValue] = useState(task.title);
  const [ready, setReady] = useState(false);
  const present = useIsPresent();
  const exit = usePresenceData() as { id?: string; effect: DisplayEffect };
  const done = !!task.completed_at;
  const action = done ? "restore" : "complete";
  async function change(kind: Change) {
    if (
      kind !== "edit" &&
      dialog.current?.open &&
      value !== task.title &&
      !confirm("Discard your unsaved edit?")
    )
      return;
    if (kind === "delete" && !confirm("Permanently delete this task?")) return;
    if (await onChange(kind, value)) dialog.current?.close();
  }
  return (
    <motion.li
      layout={reduced ? false : "position"}
      transition={{ layout: { duration: 0.25 } }}
      exit="removed"
      variants={{
        removed: (data) =>
          effects[
            data.id !== task.id ? "instant" : (data.effect as DisplayEffect)
          ],
      }}
    >
      <button
        className="number"
        disabled={busy || !present}
        aria-label={action + " task " + (index + 1)}
        onClick={() => change(action)}
      >
        <span>
          {ready || (!present && exit?.id === task.id) ? "✓" : index + 1 + "."}
        </span>
      </button>
      <div
        className={
          "title " +
          (task.habit_id ? "habit " : "") +
          (!present && exit?.id === task.id ? completionClass(exit.effect) : "")
        }
        onPointerDown={(e) => {
          if (done || busy || !e.isPrimary || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (s?.id !== e.pointerId) return;
          const dy = e.clientY - s.y;
          if (Math.abs(dy) >= 32) start.current = null;
          setReady(isSwipe(e.clientX - s.x, dy, e.currentTarget.clientWidth));
        }}
        onPointerCancel={() => {
          start.current = null;
          setReady(false);
        }}
        onPointerUp={(e) => {
          const s = start.current;
          start.current = null;
          setReady(false);
          if (
            s?.id === e.pointerId &&
            isSwipe(
              e.clientX - s.x,
              e.clientY - s.y,
              e.currentTarget.clientWidth,
            )
          )
            change("complete");
        }}
      >
        <span>{task.title}</span>
        {!present && exit?.id === task.id && exit.effect === "explosion" && <Explosion />}
        {!present && exit?.id === task.id && exit.effect === "fire" && (
          <Campfire />
        )}
        {task.completed_at && <small>{stamp(task.completed_at)}</small>}
      </div>
      <button
        className="more"
        aria-label={"Options for task " + (index + 1)}
        onClick={() => {
          setValue(task.title);
          dialog.current?.showModal();
        }}
      >
        ···
      </button>
      <dialog
        ref={dialog}
        aria-label="Task options"
        onCancel={(e) => {
          if (value !== task.title && !confirm("Discard your unsaved edit?"))
            e.preventDefault();
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!task.habit_id) change("edit");
          }}
        >
          <div className="line">
            <strong>Task {index + 1}</strong>
            <button
              type="button"
              onClick={() => {
                if (
                  value === task.title ||
                  confirm("Discard your unsaved edit?")
                )
                  dialog.current?.close();
              }}
            >
              Close
            </button>
          </div>
          <textarea
            aria-label="Edit title"
            rows={4}
            readOnly={!!task.habit_id || (busy && navigator.onLine)}
            value={value}
            maxLength={2000}
            onChange={(e) => setValue(e.target.value)}
          />
          {task.habit_id && (
            <small>Habit · {task.due_date} · Manage in Habits</small>
          )}
          <small>Created {stamp(task.created_at)}</small>
          {task.completed_at && (
            <small>Completed {stamp(task.completed_at)}</small>
          )}
          {alert && <p role="alert">{alert}</p>}
          <fieldset disabled={busy}>
            {!task.habit_id && (
              <button className="primary" disabled={!value.trim()}>
                Save title
              </button>
            )}
            <button type="button" onClick={() => change(action)}>
              {done ? "Restore" : "Complete"}
            </button>
            {!done && !searching && (
              <>
                <button
                  type="button"
                  disabled={!index}
                  onClick={() => change("up")}
                >
                  Move up
                </button>
                <button
                  type="button"
                  disabled={index === count - 1}
                  onClick={() => change("down")}
                >
                  Move down
                </button>
              </>
            )}
            {!task.habit_id && (
              <button type="button" onClick={() => change("delete")}>
                Delete
              </button>
            )}
          </fieldset>
        </form>
      </dialog>
    </motion.li>
  );
}
