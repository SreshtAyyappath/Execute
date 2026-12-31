package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

type api struct {
	expiryTimers            sync.Map
	origin                  string
	approval                bool
	db                      *sql.DB
	secure                  bool
	registration            bool
	loginLimit, signupLimit attemptLimit
}
type attemptLimit struct {
	mu       sync.Mutex
	window   time.Time
	attempts int
}
type handler struct {
	http.ResponseWriter
	*http.Request
	*api
	uid int64
}

func (h handler) send(status int, v any) {
	h.WriteHeader(status)
	json.NewEncoder(h.ResponseWriter).Encode(v)
}
func (h handler) fail(code int, msg string) { h.send(code, map[string]string{"error": msg}) }
func (h handler) check(err error) bool {
	if err == nil {
		return true
	}
	if errors.Is(err, sql.ErrNoRows) {
		h.fail(404, "Not found")
	} else {
		slog.Error("database operation failed", "route", h.Pattern, "type", sqlState(err))
		h.fail(503, "Database unavailable. Refresh and retry.")
	}
	return false
}
func sqlState(e error) string {
	var s interface{ SQLState() string }
	if errors.As(e, &s) {
		return s.SQLState()
	}
	return "connection or query error"
}
func (h handler) read(v any) bool {
	d := json.NewDecoder(http.MaxBytesReader(h.ResponseWriter, h.Body, 32768))
	d.DisallowUnknownFields()
	if d.Decode(v) != nil || d.Decode(new(any)) != io.EOF {
		h.fail(400, "Invalid JSON or request too large")
		return false
	}
	return true
}
func digest(s string) []byte { b := sha256.Sum256([]byte(s)); return b[:] }
func (a *attemptLimit) allow() bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	if time.Since(a.window) >= time.Minute {
		a.window = time.Now()
		a.attempts = 0
	}
	a.attempts++
	return a.attempts <= 10
}
func (h handler) cookie(value string, age int) {
	http.SetCookie(h.ResponseWriter, &http.Cookie{Name: "execute", Value: value, Path: "/", MaxAge: age, HttpOnly: true, Secure: h.secure, SameSite: http.SameSiteStrictMode})
}

type credentials struct{ Username, Password string }

func (h handler) setupStatus() {
	var available bool
	if !h.secure && !h.check(h.db.QueryRowContext(h.Context(), "SELECT NOT EXISTS(SELECT FROM users)").Scan(&available)) {
		return
	}
	notice := ""
	if h.approval {
		notice = approvalNotice()
	}
	h.send(200, map[string]any{"available": available, "registration": h.registration, "approval": h.approval, "approvalNotice": notice})
}

// Only HTTP loopback origins are accepted without TLS by the server configuration.
// Public registration is a separate opt-in endpoint.
func (h handler) setup() {
	if h.secure {
		h.fail(403, "Browser setup is local only")
		return
	}
	h.createAccount(true)
}

func (h handler) signup() {
	if !h.registration {
		h.fail(403, "Registration is closed.")
		return
	}
	h.createAccount(false)
}

func (h handler) createAccount(firstOnly bool) {
	if !h.signupLimit.allow() {
		h.fail(429, "Too many attempts. Retry in a minute.")
		return
	}
	var input credentials
	if !h.read(&input) {
		return
	}
	if strings.TrimSpace(input.Username) == "" || input.Username != strings.TrimSpace(input.Username) || len(input.Username) > 256 || strings.ContainsAny(input.Username, "\x00\r\n") {
		h.fail(400, "Choose a username without leading or trailing spaces.")
		return
	}
	if len(input.Password) < 12 || len(input.Password) > 72 || strings.ContainsAny(input.Password, "\x00\r\n") {
		h.fail(400, "Use a password of 12–72 bytes.")
		return
	}
	if !firstOnly && h.approval {
		h.requestAccess(input)
		return
	}
	ctx := h.Context()
	tx, err := h.db.BeginTx(ctx, nil)
	if !h.check(err) {
		return
	}
	defer tx.Rollback()
	if firstOnly {
		// Serialize competing setup requests and CLI inserts before checking emptiness.
		_, err = tx.ExecContext(ctx, "LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE")
		if !h.check(err) {
			return
		}
	}
	var id int64
	err = tx.QueryRowContext(ctx, `INSERT INTO users(username,password_hash)
 SELECT $1,crypt($2,gen_salt('bf',12)) WHERE NOT $3 OR NOT EXISTS (SELECT FROM users) ON CONFLICT (username) DO NOTHING RETURNING id`, input.Username, input.Password, firstOnly).Scan(&id)
	if err == sql.ErrNoRows {
		if firstOnly {
			h.fail(409, "Account already created. Please sign in.")
		} else {
			h.fail(409, "That username is taken. Choose another or sign in.")
		}
		return
	}
	if !h.check(err) {
		return
	}
	token := base64.RawURLEncoding.EncodeToString(randomBytes())
	_, err = tx.ExecContext(ctx, insertSession, digest(token), id)
	if !h.check(err) || !h.check(tx.Commit()) {
		return
	}
	h.cookie(token, 30*86400)
	h.send(201, true)
}

const insertSession = "INSERT INTO sessions VALUES($1,$2,now()+interval '30 days')"

func (h handler) login() {
	if !h.loginLimit.allow() {
		h.fail(429, "Too many attempts. Retry in a minute.")
		return
	}
	var input credentials
	if !h.read(&input) {
		return
	}
	if len(input.Password) > 72 || len(input.Password) < 12 || len(input.Username) > 256 || strings.ContainsRune(input.Password, 0) {
		h.fail(401, "Invalid credentials")
		return
	}
	token := base64.RawURLEncoding.EncodeToString(randomBytes())
	ctx := h.Context()
	var id int64
	err := h.db.QueryRowContext(ctx, `SELECT id FROM users WHERE username=$1 AND password_hash=crypt($2,password_hash)`, input.Username, input.Password).Scan(&id)
	if err == sql.ErrNoRows {
		if h.approval {
			var waiting bool
			if !h.check(h.db.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM signup_requests WHERE username=$1 AND expires_at>clock_timestamp() AND password_hash=crypt($2,password_hash))", input.Username, input.Password).Scan(&waiting)) {
				return
			}
			if waiting {
				h.fail(403, approvalNotice())
				return
			}
		}
		h.fail(401, "Invalid credentials")
		return
	}
	if !h.check(err) {
		return
	}
	_, err = h.db.ExecContext(ctx, "DELETE FROM sessions WHERE expires<=now()")
	if !h.check(err) {
		return
	}
	_, err = h.db.ExecContext(ctx, insertSession, digest(token), id)
	if h.check(err) {
		h.cookie(token, 30*86400)
		h.send(200, true)
	}
}
func randomBytes() []byte { b := make([]byte, 32); rand.Read(b); return b }
func routes(db *sql.DB, origin string) http.Handler {
	a := &api{db: db, origin: origin, approval: os.Getenv("EXECUTE_REQUIRE_APPROVAL") == "1", registration: os.Getenv("EXECUTE_PUBLIC_SIGNUP") == "1", secure: strings.HasPrefix(origin, "https://")}
	// Requests made before a registration policy change still need to expire.
	if db != nil {
		go a.resumeExpirations()
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		var ok bool
		if db.QueryRowContext(r.Context(), "SELECT to_regclass('tasks') IS NOT NULL").Scan(&ok) != nil || !ok {
			w.WriteHeader(503)
		} else {
			io.WriteString(w, "true")
		}
	})
	for pattern, action := range map[string]func(handler){
		"GET /api/users":                      handler.users,
		"PUT /api/users/{id}/modi-mode":       handler.setModiMode,
		"GET /api/approvals":                  handler.approvals,
		"POST /api/approvals/{id}/{decision}": handler.approvals,
		"GET /api/approvals/push":             handler.approvals,
		"POST /api/approvals/push":            handler.approvals,
		"DELETE /api/approvals/push":          handler.approvals,
		"POST /api/login":                     handler.login,
		"POST /api/signup":                    handler.signup,
		"GET /api/setup":                      handler.setupStatus,
		"POST /api/setup":                     handler.setup,
		"POST /api/logout": func(h handler) {
			c, _ := h.Cookie("execute")
			_, e := db.ExecContext(h.Context(), "DELETE FROM sessions WHERE token=$1", digest(c.Value))
			if h.check(e) {
				h.cookie("", -1)
				h.send(200, true)
			}
		},
		"GET /api/habits": handler.habits, "POST /api/habits": handler.habits,
		"PUT /api/habits/{id}": handler.habits, "DELETE /api/habits/{id}": handler.habits,
		"PATCH /api/habits/{id}/{state}": handler.habits,
		"GET /api/tasks":                 handler.list, "POST /api/tasks": handler.create,
		"PATCH /api/tasks/{id}": handler.change, "DELETE /api/tasks/{id}": handler.change,
		"PATCH /api/tasks/{id}/{action}": handler.change,
		"GET /api/preferences":           handler.preferences, "PUT /api/preferences": handler.preferences,
	} {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			h := handler{w, r, a, 0}
			if pattern != "POST /api/signup" && pattern != "POST /api/login" && pattern != "GET /api/setup" && pattern != "POST /api/setup" {
				c, e := r.Cookie("execute")
				if e != nil {
					h.fail(401, "Sign in required")
					return
				}
				e = db.QueryRowContext(r.Context(), "SELECT user_id FROM sessions WHERE token=$1 AND expires>now()", digest(c.Value)).Scan(&h.uid)
				if e == sql.ErrNoRows {
					h.fail(401, "Session expired")
					return
				}
				if !h.check(e) {
					return
				}
			}
			action(h)
		})
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
		defer cancel()
		h := handler{w, r, a, 0}
		if r.Method != "GET" && r.Method != "HEAD" && (r.Header.Get("Origin") != origin || r.Header.Get("X-Execute") != "1") {
			h.fail(403, "Origin rejected")
			return
		}
		if _, p := mux.Handler(r); p == "" {
			h.fail(404, "Unknown endpoint")
			return
		}
		mux.ServeHTTP(w, r.WithContext(ctx))
	})
}
