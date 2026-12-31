package main

import (
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/charmbracelet/bubbles/textarea"
	"github.com/charmbracelet/bubbles/textinput"
	tea "github.com/charmbracelet/bubbletea"
	"github.com/charmbracelet/lipgloss"
	"github.com/charmbracelet/x/ansi"
	"github.com/google/uuid"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

// Installations can set a server with -ldflags "-X main.defaultOrigin=...".
var version = "dev"
var defaultOrigin = "http://localhost:8088"

func run() error {
	origin := os.Getenv("EXECUTE_URL")
	if origin == "" {
		origin = defaultOrigin
	}
	showVersion := flag.Bool("version", false, "print version and server")
	logout := flag.Bool("logout", false, "sign out of Execute")
	flag.Parse()
	if *showVersion {
		fmt.Println("execute", version, origin)
		return nil
	}
	a, err := connect(origin)
	if err != nil {
		return err
	}
	if flag.Arg(0) == "habits" {
		return a.habits(flag.Args()[1:])
	}
	if err = os.MkdirAll(filepath.Dir(a.file), 0700); err != nil {
		return err
	}
	a.db, err = openCache(a.file + ".sqlite")
	if err != nil {
		return fmt.Errorf("open local cache (only one window per server): %w", err)
	}
	defer a.db.Close()
	if *logout {
		if a.token == "" {
			return nil
		}
		s, err := a.load()
		if err != nil {
			return err
		}
		if len(s.Pending) > 0 {
			return errors.New("sync queued changes before signing out")
		}
		err = a.request("POST", "logout", nil, nil)
		if err != nil && !errors.Is(err, expired) {
			return err
		}
		if _, err = a.db.Exec("DELETE FROM cache WHERE account=?", a.user); err != nil {
			return err
		}
		err = os.Remove(a.file)
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	m := newModel(a)
	if a.token != "" {
		if err = m.restore(); err != nil {
			return err
		}
	}
	_, err = tea.NewProgram(m, tea.WithAltScreen()).Run()
	return err
}

type model struct {
	api                      *api
	tasks                    []task
	done, busy, signup       bool
	pos, width, height       int
	mode, user, note, status string
	state                    snapshot
	syncing                  bool
	generation               int
	deferred                 *synced
	login                    textinput.Model
	editor                   textarea.Model
	flash                    bool
}

func newModel(a *api) *model {
	m := &model{api: a, width: 80, height: 24, login: textinput.New(), editor: textarea.New()}
	m.login.Prompt = ""
	m.login.Focus()
	m.editor.Prompt = ""
	m.editor.ShowLineNumbers = false
	m.editor.EndOfBufferCharacter = ' '
	m.editor.MaxHeight = 0
	m.editor.CharLimit = 0
	m.editor.FocusedStyle = textarea.Style{}
	m.editor.KeyMap.InsertNewline.SetKeys("ctrl+j")
	m.editor.SetHeight(3)
	if a.token == "" {
		m.mode = "Username"
	}
	return m
}
func (m *model) Init() tea.Cmd {
	if m.mode != "" {
		return textinput.Blink
	}
	return m.refresh()
}

type loginResult struct{ err error }
type finish struct{}

func (m *model) restore() error {
	s, err := m.api.load()
	if err != nil {
		return err
	}
	m.state = s
	m.tasks = s.rows()
	m.pos = 0
	return nil
}

func (m *model) resume() tea.Cmd {
	m.mode = ""
	if m.deferred != nil {
		r := *m.deferred
		m.deferred = nil
		return m.accept(r)
	}
	return m.refresh()
}

func (m *model) queue(action, title string) tea.Cmd {
	c := change{Action: action, Title: title, UUID: uuid.NewString()}
	if action != "add" {
		c.Before = m.visible()[m.pos]
	}
	s := m.state
	s.Pending = append(s.Pending, c)
	if err := m.api.save(s); err != nil {
		m.note = err.Error()
		return nil
	}
	m.state = s
	if action == "complete" {
		m.flash = true
		m.busy = true
		return tea.Tick(260*time.Millisecond, func(time.Time) tea.Msg { return finish{} })
	}
	m.tasks = s.rows()
	if action == "add" {
		m.done = false
	}
	m.selectTask(c.UUID)
	return m.resume()
}

func (m *model) visible() []task {
	var rows []task
	for _, t := range m.tasks {
		if (t.Completed != nil) == m.done {
			rows = append(rows, t)
		}
	}
	return rows
}

func (m *model) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
	switch v := msg.(type) {
	case tea.WindowSizeMsg:
		m.width, m.height = v.Width, v.Height
		m.login.Width = max(5, v.Width-8)
		m.editor.SetWidth(max(5, v.Width-8))
		return m, nil
	case loginResult:
		m.busy = false
		if v.err == nil {
			v.err = m.restore()
		}
		if v.err != nil {
			m.note = v.err.Error()
			m.mode = "Username"
			m.login.EchoMode = textinput.EchoNormal
			return m, nil
		}
		m.mode = ""
		m.status = ""
		m.signup = false
		return m, m.refresh()
	case poll:
		if int(v) == m.generation {
			return m, m.refresh()
		}
		return m, nil
	case synced:
		if m.mode != "" || m.flash {
			m.deferred = &v
			return m, nil
		}
		return m, m.accept(v)
	case finish:
		m.flash = false
		m.busy = false
		m.tasks = m.state.rows()
		m.selectTask("")
		return m, m.resume()
	case tea.KeyMsg:
		k := v.String()
		if k == "ctrl+c" {
			return m, tea.Quit
		}
		if m.busy {
			return m, nil
		}
		m.note = ""
		switch m.mode {
		case "Username", "Password":
			if k == "tab" {
				m.signup = !m.signup
				m.login.Reset()
				m.login.EchoMode = textinput.EchoNormal
				m.mode = "Username"
				return m, nil
			}
			if k == "esc" {
				return m, tea.Quit
			}
			if k == "enter" {
				value := m.login.Value()
				if value == "" {
					return m, nil
				}
				m.login.Reset()
				if m.mode == "Username" {
					m.user = value
					m.mode = "Password"
					m.login.EchoMode = textinput.EchoPassword
					return m, nil
				}
				m.busy = true
				a, user := m.api, m.user
				path := "login"
				if m.signup {
					path = "signup"
				}
				return m, func() tea.Msg {
					return loginResult{a.request("POST", path, map[string]string{"username": user, "password": value}, nil)}
				}
			}
		case "Add", "Edit":
			if k == "esc" {
				return m, m.resume()
			}
			if k == "enter" {
				title := strings.TrimSpace(m.editor.Value())
				if title == "" || utf8.RuneCountInString(title) > 2000 || strings.ContainsRune(title, 0) {
					m.note = "Use 1–2000 characters"
					return m, nil
				}
				if m.mode == "Add" {
					return m, m.queue("add", title)
				}
				return m, m.queue("edit", title)
			}
		case "Delete":
			if k == "y" {
				return m, m.queue("delete", "")
			}
			return m, m.resume()
		default:
			return m, m.key(k)
		}
	}
	var cmd tea.Cmd
	if !m.busy {
		switch m.mode {
		case "Username", "Password":
			m.login, cmd = m.login.Update(msg)
		case "Add", "Edit":
			m.editor, cmd = m.editor.Update(msg)
		}
	}
	return m, cmd
}

func (m *model) selectTask(id string) {
	rows := m.visible()
	m.pos = max(0, min(m.pos, len(rows)-1))
	for i, t := range rows {
		if t.ID == id {
			m.pos = i
			break
		}
	}
}

func (m *model) key(k string) tea.Cmd {
	rows := m.visible()
	switch k {
	case "q":
		return tea.Quit
	case "r":
		return m.refresh()
	case "tab", "h", "l":
		m.done = k == "l" || k == "tab" && !m.done
		m.pos = 0
	case "a", "n":
		m.mode = "Add"

		m.editor.Reset()
		return m.editor.Focus()
	}
	if len(rows) == 0 {
		return nil
	}
	t := rows[m.pos]
	if t.HabitID != "" && (k == "e" || k == "d") {
		m.status = "Manage with execute habits help"
		return nil
	}
	switch k {
	case "j", "down":
		m.pos = min(len(rows)-1, m.pos+1)
	case "k", "up":
		m.pos = max(0, m.pos-1)
	case "g":
		m.pos = 0
	case "G":
		m.pos = len(rows) - 1
	case "e":
		m.mode = "Edit"
		m.editor.SetValue(t.Title)
		return m.editor.Focus()
	case "d":
		m.mode = "Delete"
	case " ", "enter":
		action := "restore"
		if !m.done {
			action = "complete"

		}
		return m.queue(action, "")
	}
	return nil
}

var bold = lipgloss.NewStyle().Bold(true)
var dim = lipgloss.NewStyle().Faint(true)
var habitGrey = lipgloss.NewStyle().Foreground(lipgloss.Color("245"))

func (m *model) View() string {
	w := max(1, m.width-6)
	clip := func(s string) string { return ansi.Truncate(s, w, "…") }
	header := bold.Render("execute.")
	var lines []string
	hint := "enter save   esc cancel"
	switch m.mode {
	case "Username", "Password":
		lines = []string{clip(m.api.origin), "", m.mode, m.login.View()}
		hint = "enter continue   tab sign up   esc quit"
		if m.signup {
			header += "    Sign up"
			hint = "enter continue   tab sign in   esc quit"
			if m.mode == "Password" {
				hint = "12–72 bytes   enter create account   tab sign in   esc quit"
			}
		}
	case "Add", "Edit":
		lines = []string{m.mode + " task", "", m.editor.View()}
		hint = "enter save   ctrl+j newline   esc cancel"
	default:
		rows := m.visible()
		tab, action := "Pending", "complete"
		if m.done {
			tab, action = "Completed", "restore"
		}
		header += dim.Render(fmt.Sprintf("    %s  %d", tab, len(rows)))
		if n := len(m.state.Pending); n > 0 {
			header += dim.Render(fmt.Sprintf("    %d queued", n))
		}
		if m.status != "" {
			header += dim.Render("   " + m.status)
		} else if m.syncing {
			header += dim.Render("   ↻")
		}
		count := max(1, (m.height-8)/2)
		start := max(0, min(m.pos-count/2, len(rows)-count))
		for i := start; i < min(start+count, len(rows)); i++ {
			title := strings.Join(strings.Fields(ansi.Strip(rows[i].Title)), " ")
			line := clip(fmt.Sprintf("  %2d   %s", i+1, title))
			if i == m.pos {
				line = bold.Render("›" + strings.TrimPrefix(line, " "))
				if m.flash {
					line = dim.Strikethrough(true).Render(clip("✓    " + title))
				}
			}
			if rows[i].HabitID != "" {
				line = habitGrey.Render(line)
			}
			lines = append(lines, line, "")
		}
		if len(rows) == 0 && !m.busy {
			lines = []string{"No " + strings.ToLower(tab) + " tasks", ""}
		}
		hint = "j/k move   tab switch   a add   e edit   space " + action + "   d delete   r refresh   q quit"
		if m.mode == "Delete" {
			hint = "Delete selected task?   y confirm   any other key cancels"
		}
	}
	if m.busy && !m.flash {
		hint = "Working…"
	}
	if m.note != "" {
		hint = ansi.Strip(m.note)
	}
	return lipgloss.NewStyle().Padding(1, 2).Render(clip(header) + "\n\n" + strings.Join(lines, "\n") + "\n" + dim.Render(ansi.Wordwrap(hint, w, "")))
}
