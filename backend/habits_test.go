package main

import (
	"testing"
	"time"
)

func TestRecurrence(t *testing.T) {
	start := time.Date(2024, 1, 31, 0, 0, 0, 0, time.UTC)
	for _, c := range []struct {
		rule           string
		amount, offset int
		want           bool
	}{
		{"daily", 0, -1, false}, {"daily", 0, 1, true}, {"weekly", 0, 6, false}, {"weekly", 0, 7, true},
		{"biweekly", 0, 7, false}, {"biweekly", 0, 14, true}, {"monthly", 0, 29, true}, {"monthly", 0, 58, false}, {"monthly", 0, 60, true},
		{"weekdays", 9, 0, true}, {"weekdays", 9, 4, true}, {"weekdays", 9, 1, false},
		{"interval", 9, 18, true}, {"interval", 9, 10, false},
	} {
		if (schedule{Rule: c.rule, Amount: c.amount}).due(start, start.AddDate(0, 0, c.offset)) != c.want {
			t.Error(c)
		}
	}
	for n := 1; n <= 7; n++ {
		count := 0
		for d := range 14 {
			if (schedule{Rule: "times", Amount: n}).due(start, start.AddDate(0, 0, d)) {
				count++
			}
		}
		if count != 2*n {
			t.Error(n, count)
		}
	}
}
