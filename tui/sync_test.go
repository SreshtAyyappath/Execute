package main

import (
	"encoding/json"
	"github.com/google/uuid"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
)

func TestOfflineRestartReplay(t *testing.T) {
	var rows []task
	var first string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method + " " + r.URL.Path {
		case "GET /api/tasks":
			json.NewEncoder(w).Encode(rows)
		case "POST /api/tasks":
			var in map[string]string
			json.NewDecoder(r.Body).Decode(&in)
			if first == "" {
				first = in["request_id"]
				rows = []task{{ID: "7", Title: in["title"], Updated: "v1"}}
				http.Error(w, "response lost", 503)
				return
			}
			if first != in["request_id"] {
				t.Error("duplicate create")
			}
			w.Write([]byte(`{"id":"7"}`))
		case "PATCH /api/tasks/7":
			if r.Header.Get("X-Execute-Updated-At") != "v1" {
				t.Error("missing precondition")
			}
			json.NewDecoder(r.Body).Decode(&rows[0])
		case "PATCH /api/tasks/7/complete":
			stamp := "done"
			rows[0].Completed = &stamp
		default:
			t.Error(r.URL)
		}
	}))
	defer server.Close()
	a, err := connect(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	a.user = "me"
	a.token = "token"
	file := filepath.Join(t.TempDir(), "offline.sqlite")
	a.db, err = openCache(file)
	if err != nil {
		t.Fatal(err)
	}
	m := newModel(a)
	// A slow refresh must never block input or overwrite later local changes.
	slow := m.Init()
	m.queue("add", "draft")
	m.queue("edit", "final")
	m.queue("complete", "")
	m.Update(finish{})
	if len(m.visible()) != 0 || len(m.state.Pending) != 3 {
		t.Fatal(m.state)
	}
	_, send := m.Update(slow())
	m.Update(send())
	if len(m.state.Pending) != 3 || m.status == "" {
		t.Fatal("lost changes after network error")
	}
	a.db.Close()
	a.db, err = openCache(file)
	if err != nil {
		t.Fatal(err)
	}
	defer a.db.Close()
	a.user = "other"
	if s, e := a.load(); e != nil || len(s.Pending) > 0 {
		t.Fatal("account leakage", e)
	}
	a.user = "me"
	m = newModel(a)
	if err = m.restore(); err != nil {
		t.Fatal(err)
	}
	if len(m.tasks) != 1 || m.tasks[0].Title != "final" || m.tasks[0].Completed == nil {
		t.Fatal(m.tasks)
	}
	cmd := m.Init()
	for i := 0; i < 3; i++ {
		_, cmd = m.Update(cmd())
	}
	if len(m.state.Pending) != 0 || len(m.tasks) != 1 || m.tasks[0].ID != "7" || m.tasks[0].Completed == nil || m.tasks[0].Title != "final" {
		t.Fatal(m.state)
	}
}

func TestConflict(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case "GET":
			w.Write([]byte(`[{"id":"1","title":"phone"}]`))
		case "POST":
			w.Write([]byte(`{"id":"2"}`))
		default:
			t.Error("overwrote remote change")
		}
	}))
	defer server.Close()
	a, _ := connect(server.URL)
	c := change{Before: task{ID: "1", Title: "original"}, Title: "local", UUID: uuid.NewString(), Action: "edit"}
	if r := a.sync(c); r.err != nil || r.id != "2" || r.notice == "" {
		t.Fatal(r)
	}
	c.Action = "delete"
	if r := a.sync(c); r.err != nil || r.notice == "" {
		t.Fatal(r)
	}
}

func TestExpiredSessionKeepsQueue(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(401) }))
	defer server.Close()
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	a, err := connect(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	a.file = filepath.Join(t.TempDir(), "session")
	a.token = "old"
	a.user = "user"
	a.db, err = openCache(a.file + ".sqlite")
	if err != nil {
		t.Fatal(err)
	}
	defer a.db.Close()
	m := newModel(a)
	cmd := m.queue("add", "offline")
	m.Update(cmd())
	if m.mode != "Username" || len(m.tasks) != 0 {
		t.Fatal("expired session still open")
	}
	if s, err := a.load(); err != nil || len(s.Pending) != 1 {
		t.Fatal("lost queued changes", err)
	}
}

func TestEditDuringRefresh(t *testing.T) {
	a := &api{token: "test", user: "user"}
	var err error
	a.db, err = openCache(filepath.Join(t.TempDir(), "cache"))
	if err != nil {
		t.Fatal(err)
	}
	defer a.db.Close()
	m := newModel(a)
	m.syncing = true
	m.state.Base = []task{{ID: "1", Title: "first"}}
	m.tasks = m.state.rows()
	m.key("e")
	m.Update(synced{rows: []task{{ID: "2", Title: "new"}, {ID: "1", Title: "first"}}})
	m.queue("edit", "edited")
	if len(m.tasks) != 2 || m.tasks[0].Title != "new" || m.tasks[1].Title != "edited" {
		t.Fatal(m.tasks)
	}
}

func TestHabitReplayAfterMidnight(t *testing.T) {
	patched := false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method + " " + r.URL.Path {
		case "GET /api/tasks":
			w.Write([]byte(`[{"id":"32","habit_id":"7"}]`))
		case "PATCH /api/tasks/31/complete":
			if r.Header.Get("X-Execute-Updated-At") != "v1" {
				t.Error("missing version")
			}
			patched = true
		default:
			t.Error(r.URL)
		}
	}))
	defer server.Close()
	a, err := connect(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	r := a.sync(change{Action: "complete", Before: task{ID: "31", HabitID: "7", Updated: "v1"}})
	if !patched || r.err != nil || !r.consumed {
		t.Fatal(r)
	}
}
