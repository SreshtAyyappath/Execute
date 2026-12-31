package main

import (
	"database/sql"
	"time"

	"github.com/lib/pq"
)

type schedule struct {
	Title  string `json:"title"`
	Start  string `json:"start"`
	Zone   string `json:"zone"`
	Rule   string `json:"rule"`
	Amount int    `json:"amount"`
}
type habit struct {
	schedule
	ID      string          `json:"id"`
	State   string          `json:"state"`
	Today   string          `json:"today"`
	Days    map[string]bool `json:"days"`
	Current int             `json:"current"`
	Longest int             `json:"longest"`
	Percent int             `json:"percent"`
	through time.Time
}

func (s schedule) valid() bool {
	if _, err := time.Parse(time.DateOnly, s.Start); err != nil || s.Start < "1900-01-01" {
		return false
	}
	switch s.Rule {
	case "daily", "weekly", "biweekly", "monthly":
		return true
	case "weekdays":
		return s.Amount > 0 && s.Amount < 128
	case "times":
		return s.Amount >= 1 && s.Amount <= 7
	case "interval":
		return s.Amount >= 1 && s.Amount <= 36500
	}
	return false
}

// Dates are civil day labels in UTC. PostgreSQL determines today in the habit's zone.
func (s schedule) due(start, d time.Time) bool {
	if d.Before(start) {
		return false
	}
	days := (d.Unix() - start.Unix()) / 86400
	switch s.Rule {
	case "daily":
		return true
	case "weekly":
		return days%7 == 0
	case "biweekly":
		return days%14 == 0
	case "monthly":
		return d.Day() == min(start.Day(), time.Date(d.Year(), d.Month()+1, 0, 0, 0, 0, 0, time.UTC).Day())
	case "weekdays":
		return s.Amount&(1<<d.Weekday()) != 0
	case "times":
		// Spread N occurrences across each seven-day block anchored at start.
		for i := 0; i < s.Amount; i++ {
			if int(days%7) == i*7/s.Amount {
				return true
			}
		}
	case "interval":
		return days%int64(s.Amount) == 0
	}
	return false
}

// Freeze elapsed dates before any schedule change. The owner lock serializes
// generation with edits and ordering. Only tasks store completion state.
func (h handler) generate(tx *sql.Tx) ([]habit, error) {
	rows, err := tx.QueryContext(h.Context(), `SELECT id,title,to_char(start_date,'YYYY-MM-DD'),zone,rule,amount,state,
 to_char(now() AT TIME ZONE zone,'YYYY-MM-DD'),through_date FROM habits WHERE user_id=$1 ORDER BY id`, h.uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []habit{}
	for rows.Next() {
		var v habit
		if err = rows.Scan(&v.ID, &v.Title, &v.Start, &v.Zone, &v.Rule, &v.Amount, &v.State, &v.Today, &v.through); err != nil {
			return nil, err
		}
		list = append(list, v)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	for _, v := range list {
		if v.State != "active" || v.through.Format(time.DateOnly) >= v.Today {
			continue
		}
		start, _ := time.Parse(time.DateOnly, v.Start)
		today, _ := time.Parse(time.DateOnly, v.Today)
		cursor, _ := time.Parse(time.DateOnly, v.through.Format(time.DateOnly))
		dates := []string{}
		for d := cursor.AddDate(0, 0, 1); !d.After(today); d = d.AddDate(0, 0, 1) {
			if v.due(start, d) {
				dates = append(dates, d.Format(time.DateOnly))
			}
		}
		if len(dates) > 0 {
			_, err = tx.ExecContext(h.Context(), `INSERT INTO tasks(user_id,title,habit_id,due_date,request_id,position)
 SELECT $1,$2,$3,d,gen_random_uuid(),n+(SELECT COALESCE(max(position),0) FROM tasks WHERE user_id=$1)
 FROM unnest($4::date[]) WITH ORDINALITY AS days(d,n) ON CONFLICT DO NOTHING`, h.uid, v.Title, v.ID, pq.Array(dates))
			if err != nil {
				return nil, err
			}
		}
		if _, err = tx.ExecContext(h.Context(), "UPDATE habits SET through_date=$1 WHERE id=$2", v.Today, v.ID); err != nil {
			return nil, err
		}
	}
	return list, nil
}

// Read all schedules in one ordered pass. An unfinished day is still
// open until midnight and doesn't break a streak or lower consistency.
func (h handler) stats(tx *sql.Tx, list []habit) error {
	byID := make(map[string]*habit, len(list))
	for i := range list {
		v := &list[i]
		v.Days = map[string]bool{}
		byID[v.ID] = v
	}
	rows, err := tx.QueryContext(h.Context(), `SELECT habit_id,to_char(due_date,'YYYY-MM-DD'),completed_at IS NOT NULL
 FROM tasks WHERE user_id=$1 AND habit_id IS NOT NULL AND (NOT cancelled OR completed_at IS NOT NULL) ORDER BY habit_id,due_date`, h.uid)
	if err != nil {
		return err
	}
	defer rows.Close()
	var previous string
	total, done := 0, 0
	for rows.Next() {
		var id, day string
		var complete bool
		if err = rows.Scan(&id, &day, &complete); err != nil {
			return err
		}
		if id != previous {
			total, done = 0, 0
			previous = id
		}
		v := byID[id]
		v.Days[day] = complete
		if !complete && day >= v.Today {
			continue
		}
		total++
		if complete {
			done++
			v.Current++
			v.Longest = max(v.Longest, v.Current)
		} else {
			v.Current = 0
		}
		v.Percent = (100*done + total/2) / total
	}
	return rows.Err()
}

func (h handler) habits() {
	var s schedule
	if h.Method == "POST" || h.Method == "PUT" {
		if !h.read(&s) {
			return
		}
		var ok bool
		s.Title, ok = title(s.Title)
		if !ok || !s.valid() {
			h.fail(400, "Invalid title, start date or recurrence")
			return
		}
		if !h.check(h.db.QueryRowContext(h.Context(), "SELECT EXISTS(SELECT FROM pg_timezone_names WHERE name=$1)", s.Zone).Scan(&ok)) {
			return
		}
		if !ok {
			h.fail(400, "Use an IANA time zone")
			return
		}
	}
	tx := h.locked()
	if tx == nil {
		return
	}
	defer tx.Rollback()
	list, err := h.generate(tx)
	if !h.check(err) {
		return
	}
	if h.Method == "GET" {
		if !h.check(h.stats(tx, list)) {
			return
		}
		if h.check(tx.Commit()) {
			h.send(200, list)
		}
		return
	}
	id := h.PathValue("id")
	status := 200
	if h.Method == "POST" {
		status = 201
		err = tx.QueryRowContext(h.Context(), `INSERT INTO habits(user_id,title,start_date,zone,rule,amount,state,through_date)
 VALUES($1,$2,$3,$4,$5,$6,'active',$3::date-1) RETURNING id`, h.uid, s.Title, s.Start, s.Zone, s.Rule, s.Amount).Scan(&id)
	} else {
		var old habit
		for _, v := range list {
			if v.ID == id {
				old = v
			}
		}
		if old.ID == "" {
			h.fail(404, "Habit not found")
			return
		}
		if h.Method == "DELETE" {
			_, err = tx.ExecContext(h.Context(), "DELETE FROM habits WHERE id=$1", id)
		} else {
			state := old.State
			if h.Method == "PATCH" {
				state = h.PathValue("state")
				if state != "active" && state != "paused" && state != "archived" {
					h.fail(400, "Invalid state")
					return
				}
				s = old.schedule
			}
			if s.Zone != old.Zone {
				h.fail(400, "Habit time zone is fixed at creation")
				return
			}
			start, _ := time.Parse(time.DateOnly, s.Start)
			today, _ := time.Parse(time.DateOnly, old.Today)
			// Retain the occurrence ID across same-day edits. A completed
			// date remains history even if the new schedule excludes it.
			cancelled := state != "active" || !s.due(start, today)
			_, err = tx.ExecContext(h.Context(), `UPDATE tasks SET cancelled=$1,
 title=CASE WHEN completed_at IS NULL THEN $2 ELSE title END,updated_at=now()
 WHERE habit_id=$3 AND due_date=$4 AND (cancelled<>$1 OR title<>$2)`, cancelled, s.Title, id, old.Today)
			if !h.check(err) {
				return
			}
			_, err = tx.ExecContext(h.Context(), `UPDATE habits SET title=$1,start_date=$2,rule=$3,amount=$4,state=$5,through_date=$6::date-1 WHERE id=$7`, s.Title, s.Start, s.Rule, s.Amount, state, old.Today, id)
		}
	}
	if !h.check(err) {
		return
	}
	if _, err = h.generate(tx); h.check(err) && h.check(tx.Commit()) {
		h.send(status, map[string]string{"id": id})
	}
}
