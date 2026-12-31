package main

import (
	"bufio"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	_ "time/tzdata"

	"github.com/charmbracelet/x/ansi"
	"github.com/charmbracelet/x/term"
)

const habitUsage = `execute habits [list|stats]
execute habits show ID [YEAR]
execute habits add [TITLE RULE START ZONE]
execute habits edit ID [TITLE RULE START]
execute habits pause|resume|archive|delete ID
RULE: daily, weekly, biweekly, monthly, weekdays:Mon,Wed,Fri, times:3, interval:10
START: YYYY-MM-DD   ZONE: IANA name e.g. Asia/Kolkata`

type habitSpec struct {
	Today                               string
	Days                                map[string]bool
	ID, Title, Rule, Start, Zone, State string
	Amount, Current, Longest, Percent   int
}

func parseRule(value string) (string, int, error) {
	rule, arg, has := strings.Cut(value, ":")
	switch rule {
	case "daily", "weekly", "biweekly", "monthly":
		if !has {
			return rule, 0, nil
		}
	case "times", "interval":
		n, err := strconv.Atoi(arg)
		if err == nil && n > 0 && n <= 36500 && (rule != "times" || n <= 7) {
			return rule, n, nil
		}
	case "weekdays":
		mask := 0
		for _, day := range strings.Split(arg, ",") {
			found := false
			for i := range 7 {
				if strings.EqualFold(day, time.Weekday(i).String()[:3]) {
					mask |= 1 << i
					found = true
				}
			}
			if !found {
				return "", 0, errors.New(habitUsage)
			}
		}
		return rule, mask, nil
	}
	return "", 0, errors.New(habitUsage)
}

func (h habitSpec) recurrence() string {
	switch h.Rule {
	case "times", "interval":
		return fmt.Sprintf("%s:%d", h.Rule, h.Amount)
	case "weekdays":
		var days []string
		for i := range 7 {
			if h.Amount&(1<<i) != 0 {
				days = append(days, time.Weekday(i).String()[:3])
			}
		}
		return "weekdays:" + strings.Join(days, ",")
	}
	return h.Rule
}

func (a *api) habits(args []string) error {
	if len(args) == 0 {
		args = []string{"list"}
	}
	op := args[0]
	if op == "help" {
		fmt.Println(habitUsage)
		return nil
	}
	if a.token == "" {
		return errors.New("run execute to sign in first")
	}
	width := outputWidth()
	var selected habitSpec
	if op == "list" || op == "stats" || op == "show" || op == "edit" {
		var list []habitSpec
		if err := a.request("GET", "habits", nil, &list); err != nil {
			return err
		}
		if op == "list" || op == "stats" {
			if len(args) != 1 {
				return errors.New(habitUsage)
			}
			if len(list) == 0 {
				fmt.Println("No habits yet. Run execute habits add.")
			}
			for _, h := range list {
				fmt.Println(h.summary(width))
			}
			return nil
		}
		if len(args) < 2 {
			return errors.New(habitUsage)
		}
		for _, h := range list {
			if h.ID == args[1] {
				selected = h
				break
			}
		}
		if selected.ID == "" {
			return errors.New("habit not found")
		}
		if op == "show" {
			if len(args) > 3 {
				return errors.New(habitUsage)
			}
			yearText, _, _ := strings.Cut(selected.Today, "-")
			if len(args) == 3 {
				yearText = args[2]
			}
			year, err := strconv.Atoi(yearText)
			if err != nil || year < 1900 || year > 9999 {
				return errors.New("use a year between 1900 and 9999")
			}
			color := term.IsTerminal(os.Stdout.Fd()) && os.Getenv("NO_COLOR") == "" && os.Getenv("TERM") != "dumb"
			fmt.Println(selected.summary(width))
			fmt.Println(selected.heatmap(year, width, color))
			return nil
		}
	}
	path := "habits"
	if op != "add" {
		if len(args) < 2 {
			return errors.New(habitUsage)
		}
		if id, err := strconv.ParseInt(args[1], 10, 64); err != nil || id <= 0 {
			return errors.New(habitUsage)
		}
		path += "/" + args[1]
	}
	if len(args) == 2 {
		switch op {
		case "delete":
			return a.request("DELETE", path, nil, nil)
		case "pause", "resume", "archive":
			state := map[string]string{"pause": "paused", "resume": "active", "archive": "archived"}[op]
			return a.request("PATCH", path+"/"+state, nil, nil)
		}
	}
	if op != "add" && op != "edit" {
		return errors.New(habitUsage)
	}
	method, fields := "POST", args[1:]
	if op == "edit" {
		method, fields = "PUT", args[2:]
	}
	if len(fields) == 0 {
		var err error
		fields, err = promptHabit(selected)
		if err != nil {
			return err
		}
	}
	if op == "edit" {
		fields = append(fields, selected.Zone)
	}
	if len(fields) != 4 {
		return errors.New(habitUsage)
	}
	rule, amount, err := parseRule(fields[1])
	if err != nil {
		return err
	}
	var result struct{ ID string }
	if err = a.request(method, path, map[string]any{"title": fields[0], "rule": rule, "amount": amount, "start": fields[2], "zone": fields[3]}, &result); err != nil {
		return err
	}
	fmt.Println(result.ID)
	return nil
}

func promptHabit(h habitSpec) ([]string, error) {
	reader := bufio.NewScanner(os.Stdin)
	ask := func(label, value string) (string, error) {
		fmt.Fprint(os.Stderr, label)
		if value != "" {
			fmt.Fprintf(os.Stderr, " [%s]", strings.Join(strings.Fields(ansi.Strip(value)), " "))
		}
		fmt.Fprint(os.Stderr, ": ")
		if !reader.Scan() {
			return "", errors.New("cancelled")
		}
		if answer := strings.TrimSpace(reader.Text()); answer != "" {
			value = answer
		}
		return value, nil
	}
	if h.ID == "" {
		h.Rule = "daily"
		h.Zone = os.Getenv("TZ")
		if h.Zone == "" {
			path, _ := filepath.EvalSymlinks("/etc/localtime")
			_, h.Zone, _ = strings.Cut(path, "/zoneinfo/")
			if h.Zone == "" {
				h.Zone = "UTC"
			}
		}
	}
	title, err := ask("Name", h.Title)
	if err != nil {
		return nil, err
	}
	fmt.Fprintln(os.Stderr, "daily, weekly, biweekly, monthly, weekdays:Mon,Fri, times:3, interval:10")
	rule, err := ask("Repeat", h.recurrence())
	if err != nil {
		return nil, err
	}
	if h.ID == "" {
		h.Zone, err = ask("Time zone", h.Zone)
		if err != nil {
			return nil, err
		}
		zone, err := time.LoadLocation(h.Zone)
		if err != nil {
			return nil, err
		}
		h.Start = time.Now().In(zone).Format(time.DateOnly)
	}
	start, err := ask("Start YYYY-MM-DD", h.Start)
	fields := []string{title, rule, start}
	if h.ID == "" {
		fields = append(fields, h.Zone)
	}
	return fields, err
}
