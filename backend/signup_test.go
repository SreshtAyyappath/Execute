package main

import (
	"database/sql"
	"encoding/hex"
	"net/http"
	"os"
	"strings"
	"testing"
)

func TestSignupPolicy(t *testing.T) {
	t.Setenv("EXECUTE_PUBLIC_SIGNUP", "0")
	if w := request(routes(nil, site), "POST", "/api/signup", "{}", nil); w.Code != 403 {
		t.Fatal(w.Code)
	}
	t.Setenv("EXECUTE_PUBLIC_SIGNUP", "1")
	app := routes(nil, site)
	if w := request(app, "GET", "/api/setup", "", nil); !strings.Contains(w.Body.String(), `"registration":true`) {
		t.Fatal(w.Body)
	}
	for i := 0; i < 11; i++ {
		w := request(app, "POST", "/api/signup", `{"username":"person","password":"short"}`, nil)
		if (i < 10 && w.Code != 400) || (i == 10 && w.Code != 429) {
			t.Fatal(w.Code)
		}
	}
	if w := request(app, "POST", "/api/login", "{}", nil); w.Code != 401 {
		t.Fatal(w.Code)
	}
}
func TestPublicSignup(t *testing.T) {
	dsn := os.Getenv("EXECUTE_TEST_URL")
	if dsn == "" {
		t.Skip("requires disposable database")
	}
	db, err := sql.Open("postgres", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var name string
	if err = db.QueryRow("SELECT current_database()").Scan(&name); err != nil || name != "execute_test" {
		t.Fatal("expected execute_test")
	}
	if err = migrate(t.Context(), db); err != nil {
		t.Fatal(err)
	}
	t.Setenv("EXECUTE_PUBLIC_SIGNUP", "1")
	t.Setenv("EXECUTE_REQUIRE_APPROVAL", "0")
	app := routes(db, site)
	status := request(app, "GET", "/api/setup", "", nil)
	if !strings.Contains(status.Body.String(), `"approval":false`) || !strings.Contains(status.Body.String(), `"approvalNotice":""`) {
		t.Fatal(status.Body)
	}
	call := func(path, body string, c *http.Cookie, code int) *http.Response {
		w := request(app, "POST", "/api/"+path, body, c)
		if w.Code != code {
			t.Fatal(path, w.Code, w.Body)
		}
		return w.Result()
	}
	for range 2 {
		user := hex.EncodeToString(randomBytes())
		defer db.Exec("DELETE FROM users WHERE username=$1", user)
		body := `{"username":"` + user + `","password":"` + hex.EncodeToString(randomBytes()) + `"}`
		cookie := call("signup", body, nil, 201).Cookies()[0]
		if w := request(app, "GET", "/api/approvals", "", cookie); w.Code != 404 {
			t.Fatal(w.Code)
		}
		var pending bool
		if err := db.QueryRow("SELECT EXISTS(SELECT FROM signup_requests WHERE username=$1)", user).Scan(&pending); err != nil || pending {
			t.Fatal("unexpected signup request", err)
		}
		call("signup", body, nil, 409)
		if w := request(app, "GET", "/api/tasks", "", cookie); w.Code != 200 || strings.TrimSpace(w.Body.String()) != "[]" {
			t.Fatal("expected a private empty list")
		}
		call("tasks", `{"title":"private","request_id":"00000000-0000-4000-8000-000000000001"}`, cookie, 201)
		call("logout", "", cookie, 200)
		call("login", body, nil, 200)
	}
}
