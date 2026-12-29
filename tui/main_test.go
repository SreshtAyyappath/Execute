package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	tea "github.com/charmbracelet/bubbletea"
	"github.com/google/uuid"
)

func TestWorkflow(t *testing.T) {
	var rows []task
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Origin") != "http://"+r.Host || r.Header.Get("X-Execute") != "1" {
			t.Error("missing origin headers")
		}
		if r.URL.Path != "/api/login" && r.Header.Get("Cookie") != "execute=test" {
			t.Error("missing cookie")
		}
		switch r.Method + " " + r.URL.Path {
		case "POST /api/login":
			http.SetCookie(w, &http.Cookie{Name: "execute", Value: "test"})
		case "GET /api/tasks":
			json.NewEncoder(w).Encode(rows)
		case "POST /api/tasks":
			var in map[string]string
			json.NewDecoder(r.Body).Decode(&in)
			if uuid.Validate(in["request_id"]) != nil || in["title"] != "write" {
				t.Error(in)
			}
			rows = []task{{ID: "42", Title: in["title"]}}
			w.Write([]byte(`{"id":"42"}`))
		case "PATCH /api/tasks/42":
			json.NewDecoder(r.Body).Decode(&rows[0])
		case "PATCH /api/tasks/42/complete":
			stamp := "now"
			rows[0].Completed = &stamp
		case "PATCH /api/tasks/42/restore":
			rows[0].Completed = nil
		case "DELETE /api/tasks/42":
			rows = nil
		default:
			t.Error(r.URL)
		}
	}))
	defer server.Close()
	a, err := connect(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	a.file = filepath.Join(t.TempDir(), "session")
	a.token = ""
	a.db, err = openCache(a.file + ".sqlite")
	if err != nil {
		t.Fatal(err)
	}
	defer a.db.Close()
	m := newModel(a)
	m.Update(tea.WindowSizeMsg{Width: 80, Height: 24})
	press := func(keys string) {
		for _, k := range keys {
			key := tea.KeyMsg{Type: tea.KeyRunes, Runes: []rune{k}}
			if k == '\n' {
				key = tea.KeyMsg{Type: tea.KeyEnter}
			}
			_, cmd := m.Update(key)
			for m.busy || m.syncing {
				_, cmd = m.Update(cmd())
			}
			if m.note != "" {
				t.Fatal(m.note)
			}
		}
	}
	press("me\nsecret")
	if strings.Contains(m.View(), "secret") {
		t.Fatal("password visible")
	}
	press("\nawrite\ne more\n")
	if !strings.Contains(m.View(), "write more") {
		t.Fatal(m.View())
	}
	press("\nl")
	if len(m.visible()) != 1 {
		t.Fatal(m.View())
	}
	press("\nhdn")
	if len(m.visible()) != 1 {
		t.Fatal("delete not cancelled")
	}
	press("dy")
	if len(m.visible()) != 0 {
		t.Fatal(m.View())
	}
}

func TestSignup(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/signup":
			http.SetCookie(w, &http.Cookie{Name: "execute", Value: "test"})
			w.WriteHeader(201)
		case "/api/tasks":
			if r.Header.Get("Cookie") != "execute=test" {
				t.Error("session missing")
			}
			w.Write([]byte("[]"))
		default:
			t.Error("unexpected path", r.URL.Path)
		}
	}))
	defer server.Close()
	a, err := connect(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	a.file = filepath.Join(t.TempDir(), "session")
	a.db, err = openCache(a.file + ".sqlite")
	if err != nil {
		t.Fatal(err)
	}
	defer a.db.Close()
	m := newModel(a)
	for _, key := range []tea.KeyMsg{{Type: tea.KeyTab}, {Type: tea.KeyRunes, Runes: []rune("friend")}, {Type: tea.KeyEnter}, {Type: tea.KeyRunes, Runes: []rune("testing-password")}, {Type: tea.KeyEnter}} {
		_, cmd := m.Update(key)
		for m.busy || m.syncing {
			_, cmd = m.Update(cmd())
		}
	}
	if a.user != "friend" || m.signup || m.mode != "" || a.token == "" {
		t.Fatal("signup failed", m.mode, m.note)
	}
}
