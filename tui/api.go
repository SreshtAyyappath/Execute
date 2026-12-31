package main

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type task struct {
	HabitID   string `json:"habit_id,omitempty"`
	ID        string
	Updated   string `json:"updated_at"`
	Title     string
	Completed *string `json:"completed_at"`
}

type api struct {
	origin, file, token, user string
	db                        *sql.DB
	client                    http.Client
}

func connect(origin string) (*api, error) {
	origin = strings.TrimRight(origin, "/")
	u, err := url.Parse(origin)
	if err != nil || u.Hostname() == "" || origin != u.Scheme+"://"+u.Host {
		return nil, errors.New("EXECUTE_URL must contain only the scheme and host, including any port")
	}
	host := u.Hostname()
	local := host == "localhost" || host == "127.0.0.1" || host == "::1"
	if u.Scheme != "https" && !(local && u.Scheme == "http") {
		return nil, errors.New("set EXECUTE_URL to an HTTPS origin or local HTTP origin")
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		return nil, err
	}
	file := filepath.Join(dir, "execute", fmt.Sprintf("session-%x", sha256.Sum256([]byte(origin))))
	data, _ := os.ReadFile(file)
	var session struct{ User, Token string }
	json.Unmarshal(data, &session)
	if session.User == "" {
		session.Token = ""
	}
	return &api{
		origin: origin, file: file, token: session.Token, user: session.User,
		client: http.Client{
			Timeout:       90 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
	}, nil
}

type responseError struct {
	status  int
	message string
}

func (e *responseError) Error() string { return e.message }

var expired = errors.New("sign in required")

func (a *api) request(method, path string, body any, out any) error {
	return a.write(method, path, body, out, "")
}
func (a *api) write(method, path string, body, out any, updated string) error {
	data, err := json.Marshal(body)
	if err != nil {
		return err
	}
	req, err := http.NewRequest(method, a.origin+"/api/"+path, bytes.NewReader(data))
	if err != nil {
		return err
	}
	if updated != "" {
		req.Header.Set("X-Execute-Updated-At", updated)
	}
	req.Header.Set("Origin", a.origin)
	req.Header.Set("X-Execute", "1")
	req.Header.Set("Content-Type", "application/json")
	if a.token != "" {
		req.AddCookie(&http.Cookie{Name: "execute", Value: a.token})
	}
	res, err := a.client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	dec := json.NewDecoder(res.Body)
	if res.StatusCode == 401 && path != "login" && path != "signup" {
		a.token = ""
		_ = os.Remove(a.file)
		return expired
	}
	if res.StatusCode/100 != 2 {
		var failure struct{ Error string }
		if dec.Decode(&failure) == nil && failure.Error != "" {
			return &responseError{res.StatusCode, failure.Error}
		}
		return &responseError{res.StatusCode, res.Status}
	}
	if path == "login" || path == "signup" {
		for _, c := range res.Cookies() {
			if c.Name == "execute" && c.Value != "" {
				a.token = c.Value
				if err := os.MkdirAll(filepath.Dir(a.file), 0700); err != nil {
					return err
				}
				a.user = body.(map[string]string)["username"]
				data, _ := json.Marshal(map[string]string{"User": a.user, "Token": a.token})
				return os.WriteFile(a.file, data, 0600)
			}
		}
		return errors.New("no session cookie from Execute")
	}
	if out != nil {
		return dec.Decode(out)
	}
	return nil
}
