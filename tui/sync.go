package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"slices"
	"time"

	"github.com/charmbracelet/bubbles/textinput"
	tea "github.com/charmbracelet/bubbletea"
	_ "modernc.org/sqlite"
)

// Base is the last server snapshot. Pending is replayed in order over Base.
type snapshot struct {
	Base    []task
	Pending []change
}

type change struct {
	Action, Title, UUID string
	Before              task
}

func openCache(file string) (*sql.DB, error) {
	f, err := os.OpenFile(file, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	f.Close()
	db, err := sql.Open("sqlite", file)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	// One writer per origin prevents two terminal windows losing queued changes.
	_, err = db.Exec(`PRAGMA busy_timeout=100; PRAGMA locking_mode=EXCLUSIVE;
 CREATE TABLE IF NOT EXISTS cache (account TEXT PRIMARY KEY, state BLOB NOT NULL);
 BEGIN EXCLUSIVE; COMMIT;`)
	if err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func (a *api) load() (snapshot, error) {
	var s snapshot
	var data []byte
	err := a.db.QueryRow("SELECT state FROM cache WHERE account=?", a.user).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		return s, nil
	}
	if err != nil {
		return s, err
	}
	err = json.Unmarshal(data, &s)
	return s, err
}

func (a *api) save(s snapshot) error {
	data, err := json.Marshal(s)
	if err != nil {
		return err
	}
	_, err = a.db.Exec("INSERT OR REPLACE INTO cache(account,state) VALUES(?,?)", a.user, data)
	return err
}

func (s snapshot) rows() []task {
	rows := slices.Clone(s.Base)
	for _, c := range s.Pending {
		if c.Action == "add" {
			rows = append(rows, task{ID: c.UUID, Title: c.Title})
			continue
		}
		i := slices.IndexFunc(rows, func(t task) bool { return t.ID == c.Before.ID })
		if i < 0 {
			continue
		}
		switch c.Action {
		case "edit":
			rows[i].Title = c.Title
		case "delete":
			rows = slices.Delete(rows, i, i+1)
		case "complete":
			stamp := "pending"
			t := rows[i]
			t.Completed = &stamp
			rows = append([]task{t}, slices.Delete(rows, i, i+1)...)
		case "restore":
			rows[i].Completed = nil
		}
	}
	return rows
}

type synced struct {
	rows       []task
	err        error
	consumed   bool
	id, notice string
}

func (a *api) sync(c change) synced {
	var r synced
	r.err = a.request("GET", "tasks", nil, &r.rows)
	if r.err != nil || c.Action == "" {
		return r
	}
	r.consumed = true
	path := "tasks/" + c.Before.ID
	i := slices.IndexFunc(r.rows, func(t task) bool { return t.ID == c.Before.ID })
	var current task
	if i >= 0 {
		current = r.rows[i]
	}
	// Preserve competing edits as separate tasks. Never delete a changed task.
	switch c.Action {
	case "edit":
		if current.Title == c.Title {
			return r
		}
		if current.Title != c.Before.Title {
			c.Action = "add"
			r.notice = "Another device changed this task. Saved your edit as a new task."
		}
	case "delete":
		if i < 0 {
			return r
		}
		if current.Title != c.Before.Title || (current.Completed == nil) != (c.Before.Completed == nil) {
			r.notice = "Task changed elsewhere. Delete skipped."
			return r
		}
	case "complete", "restore":
		// A queued habit completion can cross local midnight. Replay against
		// the original occurrence and version even after it leaves the active list.
		if i < 0 && c.Action == "complete" && c.Before.HabitID != "" {
			current = c.Before
		} else if i < 0 || (current.Completed != nil) == (c.Action == "complete") {
			return r
		}
	}
	switch c.Action {
	case "add":
		var created struct{ ID string }
		r.err = a.request("POST", "tasks", map[string]string{"title": c.Title, "request_id": c.UUID}, &created)
		r.id = created.ID
		if r.err == nil && r.id == "" {
			r.err = errors.New("missing task ID")
		}
	case "edit":
		r.err = a.write("PATCH", path, map[string]string{"title": c.Title}, nil, current.Updated)
	case "delete":
		r.err = a.write("DELETE", path, nil, nil, current.Updated)
	default:
		r.err = a.write("PATCH", path+"/"+c.Action, nil, nil, current.Updated)
		var failure *responseError
		if i < 0 && errors.As(r.err, &failure) && (failure.status == 404 || failure.status == 409) {
			r.notice = r.err.Error()
			r.err = nil
		}
	}
	if r.err == nil {
		r.rows = nil
		r.err = a.request("GET", "tasks", nil, &r.rows)
	}
	return r
}

type poll int

func (m *model) refresh() tea.Cmd {
	if m.syncing || m.mode == "Username" || m.mode == "Password" || m.api.user == "" {
		return nil
	}
	m.syncing = true
	m.generation++
	var c change
	if len(m.state.Pending) > 0 {
		c = m.state.Pending[0]
	}
	a := m.api
	return func() tea.Msg { return a.sync(c) }
}

func (m *model) accept(r synced) tea.Cmd {
	m.syncing = false
	if errors.Is(r.err, expired) {
		m.tasks = nil
		m.state = snapshot{}
		m.mode = "Username"
		m.login.EchoMode = textinput.EchoNormal
		m.note = "Session expired. Sign in to resume sync."
		return nil
	}
	if r.err == nil {
		s := snapshot{Base: r.rows, Pending: slices.Clone(m.state.Pending)}
		selected := ""
		if rows := m.visible(); len(rows) > 0 {
			selected = rows[m.pos].ID
		}
		if r.consumed {
			old := s.Pending[0].Before.ID
			if s.Pending[0].Action == "add" {
				old = s.Pending[0].UUID
			}
			s.Pending = s.Pending[1:]
			if r.id != "" {
				if selected == old {
					selected = r.id
				}
				for i := range s.Pending {
					if s.Pending[i].Before.ID == old {
						s.Pending[i].Before.ID = r.id
					}
				}
			}
		}
		if err := m.api.save(s); err != nil {
			r.err = err
		} else {
			m.state = s
			m.tasks = s.rows()
			m.selectTask(selected)
			if r.notice != "" {
				m.note = r.notice
			}
		}
	}
	m.status = ""
	if r.err != nil {
		var network *url.Error
		if errors.As(r.err, &network) {
			m.status = "offline"
		} else {
			m.status = "sync failed"
			m.note = r.err.Error()
		}
	} else if len(m.state.Pending) > 0 {
		return m.refresh()
	}
	generation := m.generation
	return tea.Tick(30*time.Second, func(time.Time) tea.Msg { return poll(generation) })
}
