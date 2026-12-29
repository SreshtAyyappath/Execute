package main

import "strconv"

type userSetting struct {
	ID               int64  `json:"id,string"`
	Username         string `json:"username"`
	Enabled          bool   `json:"enabled"`
	CompletionSalute bool   `json:"completionSalute"`
	Owner            bool   `json:"owner"`
}

func (h handler) users() {
	if !h.requireOwner() {
		return
	}
	rows, err := h.db.QueryContext(h.Context(), "SELECT id, username, modi_mode, modi_fight, can_approve FROM users ORDER BY can_approve DESC, lower(username), id")
	if !h.check(err) {
		return
	}
	defer rows.Close()
	users := []userSetting{}
	for rows.Next() {
		var u userSetting
		if !h.check(rows.Scan(&u.ID, &u.Username, &u.Enabled, &u.CompletionSalute, &u.Owner)) {
			return
		}
		users = append(users, u)
	}
	if h.check(rows.Err()) {
		h.send(200, users)
	}
}

func (h handler) setModiMode() {
	if !h.requireOwner() {
		return
	}
	id, err := strconv.ParseInt(h.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		h.fail(400, "Invalid user")
		return
	}
	var input struct {
		Enabled          *bool `json:"enabled"`
		CompletionSalute bool  `json:"completionSalute"`
	}
	if !h.read(&input) {
		return
	}
	if input.Enabled == nil {
		h.fail(400, "Choose on or off.")
		return
	}
	var enabled bool
	if h.check(h.db.QueryRowContext(h.Context(), "UPDATE users SET modi_mode=$1, modi_fight=$3 WHERE id=$2 AND NOT can_approve RETURNING modi_mode", *input.Enabled, id, *input.Enabled && input.CompletionSalute).Scan(&enabled)) {
		h.send(200, map[string]bool{"enabled": enabled})
	}
}
