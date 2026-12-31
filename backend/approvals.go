package main

import (
	"context"
	"database/sql"
	"log/slog"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

// The label is public copy only. Authorization always uses the session and database.
func approvalNotice() string {
	label := os.Getenv("EXECUTE_APPROVER_LABEL")
	if label == "" {
		label = "the owner"
	}
	return strings.ToUpper("Please wait. " + label + " will authenticate your sign-up.")
}

type signupRequest struct {
	ID        int64     `json:"id,string"`
	Username  string    `json:"username"`
	Requested time.Time `json:"requested"`
	Remaining int64     `json:"remaining"`
}

func (h handler) requestAccess(input credentials) {
	var id int64
	tx, err := h.db.BeginTx(h.Context(), nil)
	if !h.check(err) {
		return
	}
	defer tx.Rollback()
	_, err = tx.ExecContext(h.Context(), "DELETE FROM signup_requests WHERE username=$1 AND expires_at<=clock_timestamp()", input.Username)
	if !h.check(err) {
		return
	}
	err = tx.QueryRowContext(h.Context(), `INSERT INTO signup_requests(username,password_hash)
 SELECT $1,crypt($2,gen_salt('bf',12))
 WHERE NOT EXISTS (SELECT FROM users WHERE username=$1)
 ON CONFLICT(username) DO NOTHING RETURNING id`, input.Username, input.Password).Scan(&id)
	if err == sql.ErrNoRows {
		h.fail(409, "Username taken or already awaiting approval.")
		return
	}
	if !h.check(err) {
		return
	}
	if !h.check(tx.Commit()) {
		return
	}
	h.scheduleExpiry(id, 10*time.Minute)
	h.notifyOwner()
	// Older clients expect every successful signup to include a session.
	if h.Request.Header.Get("X-Execute-Approval") != "1" {
		h.fail(403, "Request sent. "+approvalNotice()+" Expires in 10 minutes.")
		return
	}
	h.send(http.StatusAccepted, map[string]bool{"pending": true})
}

func (h handler) requireOwner() bool {
	var owner bool
	if !h.check(h.db.QueryRowContext(h.Context(), "SELECT can_approve FROM users WHERE id=$1", h.uid).Scan(&owner)) {
		return false
	}
	if !owner {
		h.fail(403, "Owner access required")
		return false
	}
	return true
}

func (h handler) approvals() {
	if !h.approval {
		h.fail(404, "Signup approvals are disabled")
		return
	}
	if !h.requireOwner() {
		return
	}
	if h.URL.Path == "/api/approvals/push" {
		h.pushSettings()
		return
	}
	if h.Method == "GET" {
		rows, err := h.db.QueryContext(h.Context(), `SELECT id,username,requested_at,(extract(epoch FROM expires_at-now())*1000)::bigint
 FROM signup_requests WHERE expires_at>now() ORDER BY id`)
		if !h.check(err) {
			return
		}
		defer rows.Close()
		out := []signupRequest{}
		for rows.Next() {
			var item signupRequest
			if !h.check(rows.Scan(&item.ID, &item.Username, &item.Requested, &item.Remaining)) {
				return
			}
			out = append(out, item)
		}
		if h.check(rows.Err()) {
			h.send(200, out)
		}
		return
	}
	id, err := strconv.ParseInt(h.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		h.fail(400, "Invalid request")
		return
	}
	// Approval and removal are atomic. A stale click cannot affect a later
	// request for the same username.
	query := "DELETE FROM signup_requests WHERE id=$1"
	switch h.PathValue("decision") {
	case "approve":
		query = `WITH accepted AS (DELETE FROM signup_requests WHERE id=$1 AND expires_at>clock_timestamp() RETURNING username,password_hash)
 INSERT INTO users(username,password_hash) SELECT username,password_hash FROM accepted`
	case "decline":
	default:
		h.fail(400, "Invalid decision")
		return
	}
	result, err := h.db.ExecContext(h.Context(), query, id)
	if sqlState(err) == "23505" {
		h.fail(409, "Username already exists.")
		return
	}
	if !h.check(err) {
		return
	}
	if n, _ := result.RowsAffected(); n == 0 {
		h.fail(409, "Request expired or already handled.")
		return
	}
	if timer, ok := h.expiryTimers.LoadAndDelete(id); ok {
		timer.(*time.Timer).Stop()
	}
	h.send(200, true)
}

// SQL checks the deadline even if the server was asleep. Timers only remove
// expired rows. There is no background polling when the queue is empty.
func (a *api) scheduleExpiry(id int64, delay time.Duration) {
	timer := time.AfterFunc(max(delay, time.Second), func() {
		defer a.expiryTimers.Delete(id)
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if _, err := a.db.ExecContext(ctx, "DELETE FROM signup_requests WHERE id=$1 AND expires_at<=clock_timestamp()", id); err != nil {
			slog.Warn("Expired request cleanup failed")
		}
	})
	if _, loaded := a.expiryTimers.LoadOrStore(id, timer); loaded {
		timer.Stop()
	}
}

func (a *api) resumeExpirations() {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	rows, err := a.db.QueryContext(ctx, "SELECT id,ceil(extract(epoch FROM expires_at-now()))::bigint FROM signup_requests")
	if err != nil {
		slog.Warn("Could not restore signup timers")
		return
	}
	defer rows.Close()
	for rows.Next() {
		var id, remaining int64
		if rows.Scan(&id, &remaining) == nil {
			a.scheduleExpiry(id, time.Duration(remaining)*time.Second)
		}
	}
}
