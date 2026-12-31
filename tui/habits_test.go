package main

import (
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"
)

func TestHabitRules(t *testing.T) {
	for _, s := range []string{"weekly", "times:3", "interval:20", "weekdays:Sun,Wed,Sat"} {
		rule, n, err := parseRule(s)
		if err != nil || (habitSpec{Rule: rule, Amount: n}).recurrence() != s {
			t.Fatal(s)
		}
	}
	for _, s := range []string{"times:8", "interval:0", "weekdays:foo", "weekly:3"} {
		if _, _, err := parseRule(s); err == nil {
			t.Fatal(s)
		}
	}
}

func TestHeatmapWidths(t *testing.T) {
	h := habitSpec{Today: "2024-07-01", Days: map[string]bool{"2024-01-01": true, "2024-01-02": false, "2024-07-01": false}}
	for _, width := range []int{8, 16, 24, 32, 40, 57, 80} {
		for _, color := range []bool{true, false} {
			grid := h.heatmap(2024, width, color)
			if strings.Contains(grid, "\x1b[38;5;") != color {
				t.Fatal("color", width)
			}
			for _, line := range strings.Split(grid, "\n") {
				if ansi.StringWidth(line) > width {
					t.Fatalf("width %d overflow %q", width, line)
				}
			}
			for i, n := range []int{1, 1, 1, 180, 183} {
				if actual := strings.Count(grid, shades[i].block) - 1; actual != n {
					t.Fatalf("width %d %s got %d, want %d", width, shades[i].label, actual, n)
				}
			}
		}
	}
}
