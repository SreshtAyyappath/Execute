package main

import (
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

type Task struct {
	HabitID     string     `json:"habit_id,omitempty"`
	Due         string     `json:"due_date,omitempty"`
	ID          int64      `json:"id,string"`
	Title       string     `json:"title"`
	Position    int64      `json:"position"`
	CreatedAt   time.Time  `json:"created_at"`
	UpdatedAt   time.Time  `json:"updated_at"`
	CompletedAt *time.Time `json:"completed_at"`
}

func title(s string) (string, bool) {
	s = strings.TrimSpace(s)
	return s, s != "" && utf8.RuneCountInString(s) <= 2000 && !strings.ContainsRune(s, 0)
}

var uuid = regexp.MustCompile("^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$")
