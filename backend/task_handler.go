package main

import (
	"database/sql"
	"strconv"
	"time"
)

func (h handler) list() {
	tx := h.locked()
	if tx == nil {
		return
	}
	defer tx.Rollback()
	if _, err := h.generate(tx); !h.check(err) {
		return
	}
	rows, e := tx.QueryContext(h.Context(), `SELECT id,title,position,created_at,updated_at,completed_at,COALESCE(habit_id::text,''),COALESCE(to_char(due_date,'YYYY-MM-DD'),'') FROM listed_tasks WHERE user_id=$1 ORDER BY completed_at DESC NULLS FIRST,position,id`, h.uid)
	if !h.check(e) {
		return
	}
	defer rows.Close()
	out := []Task{}
	for rows.Next() {
		var t Task
		if !h.check(rows.Scan(&t.ID, &t.Title, &t.Position, &t.CreatedAt, &t.UpdatedAt, &t.CompletedAt, &t.HabitID, &t.Due)) {
			return
		}
		out = append(out, t)
	}
	if h.check(rows.Err()) && h.check(tx.Commit()) {
		h.send(200, out)
	}
}
func (h handler) preferences() {
	if h.Method == "PUT" {
		var p struct {
			Effect *string `json:"effect,omitempty"`
			Mode   *bool   `json:"modiMode,omitempty"`
			Salute *bool   `json:"completionSalute,omitempty"`
		}
		if !h.read(&p) {
			return
		}
		if p.Effect == nil && p.Mode == nil && p.Salute == nil {
			h.fail(400, "Choose a preference")
			return
		}
		if p.Effect != nil {
			switch *p.Effect {
			case "instant", "fade", "strike", "fire", "explosion":
			default:
				h.fail(400, "Unknown effect")
				return
			}
		}
		_, err := h.db.ExecContext(h.Context(), `UPDATE users SET effect=COALESCE($1,effect),
 modi_mode=COALESCE($2,modi_mode),modi_fight=COALESCE($3,modi_fight)
 WHERE id=$4`, p.Effect, p.Mode, p.Salute, h.uid)
		if h.check(err) {
			h.send(200, p)
		}
		return
	}
	var username, effect string
	var owner, mode, fight bool
	if h.check(h.db.QueryRowContext(h.Context(), "SELECT effect, username, can_approve, modi_mode, modi_fight FROM users WHERE id=$1", h.uid).Scan(&effect, &username, &owner, &mode, &fight)) {
		h.send(200, map[string]any{"completionSalute": fight && mode, "modiMode": mode, "canApprove": owner, "approval": h.approval, "effect": effect, "username": username})
	}
}

// Serialize order changes and creation per owner.
func (h handler) locked() *sql.Tx {
	tx, e := h.db.BeginTx(h.Context(), nil)
	if !h.check(e) {
		return nil
	}
	_, e = tx.ExecContext(h.Context(), "SELECT id FROM users WHERE id=$1 FOR UPDATE", h.uid)
	if !h.check(e) {
		tx.Rollback()
		return nil
	}
	return tx
}
func (h handler) create() {
	var in struct {
		Title     string
		RequestID string `json:"request_id"`
	}
	if !h.read(&in) {
		return
	}
	s, ok := title(in.Title)
	if !ok || !uuid.MatchString(in.RequestID) {
		h.fail(400, "Supply a valid request ID and 1–2000 character title")
		return
	}
	tx := h.locked()
	if tx == nil {
		return
	}
	defer tx.Rollback()
	var id string
	e := tx.QueryRowContext(h.Context(), `INSERT INTO tasks(user_id,title,request_id,position)
VALUES($1,$2,$3,(SELECT COALESCE(max(position),0)+1 FROM tasks WHERE user_id=$1))
ON CONFLICT(user_id,request_id) DO UPDATE SET request_id=excluded.request_id RETURNING id`, h.uid, s, in.RequestID).Scan(&id)
	if h.check(e) && h.check(tx.Commit()) {
		h.send(201, map[string]string{"id": id})
	}
}
func (h handler) change() {
	id, e := strconv.ParseInt(h.PathValue("id"), 10, 64)
	if e != nil || id <= 0 {
		h.fail(400, "Invalid task ID")
		return
	}
	ctx := h.Context()
	args := []any{h.uid, id}
	q := "UPDATE tasks SET updated_at=now(), "
	switch h.PathValue("action") {
	case "":
		if h.Method == "DELETE" {
			q = "DELETE FROM tasks"
		} else {
			var in struct{ Title string }
			if !h.read(&in) {
				return
			}
			s, ok := title(in.Title)
			if !ok {
				h.fail(400, "Use 1–2000 characters")
				return
			}
			args = append(args, s)
			q += "title=$3"
		}
	case "complete":
		q += "completed_at=COALESCE(completed_at,now())"
	case "restore":
		q += "completed_at=NULL"
	case "up", "down":
		tx := h.locked()
		if tx == nil {
			return
		}
		defer tx.Rollback()
		dir := ">"
		order := "ASC"
		if h.PathValue("action") == "up" {
			dir = "<"
			order = "DESC"
		}
		r, e := tx.ExecContext(ctx, `WITH current_task AS (SELECT id,position FROM listed_tasks WHERE user_id=$1 AND id=$2 AND completed_at IS NULL),
neighbor AS (SELECT t.id,t.position FROM listed_tasks t,current_task c WHERE t.user_id=$1 AND t.completed_at IS NULL AND t.position `+dir+` c.position ORDER BY t.position `+order+` LIMIT 1)
UPDATE tasks t SET position=CASE WHEN t.id=c.id THEN n.position ELSE c.position END,updated_at=now()
FROM current_task c,neighbor n WHERE t.user_id=$1 AND t.id IN(c.id,n.id)`, h.uid, id)
		if !h.check(e) {
			return
		}
		if n, _ := r.RowsAffected(); n != 2 {
			h.fail(409, "Order changed. Refresh and retry.")
			return
		}
		if h.check(tx.Commit()) {
			h.send(200, true)
		}
		return
	default:
		h.fail(404, "Unknown action")
		return
	}
	q += " WHERE user_id=$1 AND id=$2"
	if h.PathValue("action") == "" {
		q += " AND habit_id IS NULL"
	} else if h.PathValue("action") == "complete" {
		q += " AND (NOT cancelled OR completed_at IS NOT NULL)"
	}
	version := h.Request.Header.Get("X-Execute-Updated-At")
	if version != "" {
		stamp, err := time.Parse(time.RFC3339Nano, version)
		if err != nil {
			h.fail(400, "Invalid task version")
			return
		}
		args = append(args, stamp)
		q += " AND updated_at=$" + strconv.Itoa(len(args))
	}
	r, e := h.db.ExecContext(ctx, q, args...)
	if !h.check(e) {
		return
	}
	if n, _ := r.RowsAffected(); n == 0 {
		if version != "" {
			h.fail(409, "Task changed. Refresh and retry.")
			return
		}
		h.fail(404, "Task no longer exists")
		return
	}
	h.send(200, true)
}
