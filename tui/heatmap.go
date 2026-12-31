package main

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/charmbracelet/x/ansi"
	"github.com/charmbracelet/x/term"
)

func outputWidth() int {
	w, _, err := term.GetSize(os.Stdout.Fd())
	if err != nil || w <= 0 {
		w, _ = strconv.Atoi(os.Getenv("COLUMNS"))
	}
	if w <= 0 {
		return 80
	}
	return w
}

func (h habitSpec) summary(width int) string {
	title := strings.Join(strings.Fields(ansi.Strip(h.Title)), " ")
	return ansi.Wrap(fmt.Sprintf("%s  %s  %s  %s  %s  %s\nCurrent %d · Longest %d · %d%% completed", h.ID, title, h.State, h.recurrence(), h.Start, h.Zone, h.Current, h.Longest, h.Percent), width, "")
}

type shade struct {
	block string
	grey  int
	label string
}

var shades = []shade{{"█", 255, "done"}, {"▓", 242, "missed"}, {"▒", 250, "due"}, {"░", 238, "off"}, {"·", 236, "future"}}

func (s shade) render(color bool) string {
	if !color {
		return s.block
	}
	return fmt.Sprintf("\033[38;5;%dm%s\033[0m", s.grey, s.block)
}

func (h habitSpec) cell(date string) shade {
	done, due := h.Days[date]
	switch {
	case date > h.Today:
		return shades[4]
	case done:
		return shades[0]
	case !due:
		return shades[3]
	case date == h.Today:
		return shades[2]
	default:
		return shades[1]
	}
}

// Split at week boundaries so narrow terminals retain every date and
// the same Sunday-first rows as the browser.
func (h habitSpec) heatmap(year, width int, color bool) string {
	first := time.Date(year, 1, 1, 0, 0, 0, 0, time.UTC)
	last := first.AddDate(1, 0, -1)
	start := first.AddDate(0, 0, -int(first.Weekday()))
	weeks := int(last.Sub(start).Hours()/168) + 1
	prefix := 4
	if width < 12 {
		prefix = 2
	}
	if width < 3 {
		prefix = 0
	}
	capacity := max(1, width-prefix)
	panels := (weeks + capacity - 1) / capacity
	span := (weeks + panels - 1) / panels
	var out strings.Builder
	for base := 0; base < weeks; base += span {
		end := min(weeks, base+span)
		from, to := start.AddDate(0, 0, base*7), start.AddDate(0, 0, end*7-1)
		if from.Before(first) {
			from = first
		}
		if to.After(last) {
			to = last
		}
		if base > 0 {
			out.WriteByte('\n')
		}
		heading := fmt.Sprintf("%d  %s – %s", year, from.Format("Jan 2"), to.Format("Jan 2"))
		fmt.Fprintln(&out, ansi.Wrap(heading, width, ""))
		for row := range 7 {
			if prefix > 0 {
				out.WriteString(time.Weekday(row).String()[:prefix-1] + " ")
			}
			for week := base; week < end; week++ {
				day := start.AddDate(0, 0, 7*week+row)
				if day.Year() != year {
					out.WriteByte(' ')
					continue
				}
				out.WriteString(h.cell(day.Format(time.DateOnly)).render(color))
			}
			out.WriteByte('\n')
		}
	}
	var legend []string
	for _, s := range shades {
		legend = append(legend, s.render(color)+" "+s.label)
	}
	out.WriteString(ansi.Wrap(strings.Join(legend, "  "), width, ""))
	return out.String()
}
