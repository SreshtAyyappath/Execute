package main

import (
	"os"
	"testing"
	"time"
)

// Run against a disposable local Execute server with the browser test account.
func TestSharedHabit(t *testing.T) {
	origin := os.Getenv("EXECUTE_TEST_ORIGIN")
	if origin == "" {
		t.Skip("requires local Execute test server")
	}
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	a, err := connect(origin)
	if err != nil {
		t.Fatal(err)
	}
	a.file = t.TempDir() + "/session"
	web, err := connect(origin)
	if err != nil {
		t.Fatal(err)
	}
	web.file = t.TempDir() + "/session"
	for _, client := range []*api{a, web} {
		if err = client.request("POST", "login", map[string]string{"username": "testuser", "password": os.Getenv("TEST_PASSWORD")}, nil); err != nil {
			t.Fatal(err)
		}
		defer client.request("POST", "logout", nil, nil)
	}
	start := time.Now().UTC().Format(time.DateOnly)
	title := "CLI shared " + time.Now().UTC().Format(time.RFC3339Nano)
	if err = a.habits([]string{"add", title, "daily", start, "UTC"}); err != nil {
		t.Fatal(err)
	}
	var rows []task
	if err = web.request("GET", "tasks", nil, &rows); err != nil {
		t.Fatal(err)
	}
	var row task
	for _, item := range rows {
		if item.Title == title {
			row = item
		}
	}
	id := row.HabitID
	if id == "" {
		t.Fatal("missing occurrence")
	}
	defer a.habits([]string{"delete", id})
	result := a.sync(change{Before: row, Action: "complete"})
	if result.err != nil {
		t.Fatal(result.err)
	}
	var habits []habitSpec
	if err = web.request("GET", "habits", nil, &habits); err != nil {
		t.Fatal(err)
	}
	completed := false
	for _, h := range habits {
		if h.ID == id {
			completed = h.Days[start] && h.Percent == 100
		}
	}
	if !completed {
		t.Fatal("completion not reflected")
	}
	if err = web.request("PATCH", "tasks/"+row.ID+"/restore", nil, nil); err != nil {
		t.Fatal(err)
	}
	result = a.sync(change{})
	restored := false
	for _, item := range result.rows {
		if item.ID == row.ID {
			restored = item.Completed == nil
		}
	}
	if !restored {
		t.Fatal("restore not reflected", result.err)
	}
	for _, args := range [][]string{{"edit", id, title, "weekly", start}, {"pause", id}, {"archive", id}, {"resume", id}, {"show", id}, {"stats"}} {
		if err = a.habits(args); err != nil {
			t.Fatal(args, err)
		}
	}
}
