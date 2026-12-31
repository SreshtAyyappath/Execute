package main

import (
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestApprovalLifecycle(t *testing.T) {
	dsn := os.Getenv("EXECUTE_TEST_URL")
	if dsn == "" {
		t.Skip("needs disposable PostgreSQL")
	}
	db, err := sql.Open("postgres", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var name string
	if err = db.QueryRow("SELECT current_database()").Scan(&name); err != nil || name != "execute_test" {
		t.Fatal("requires execute_test")
	}
	if err = migrate(t.Context(), db); err != nil {
		t.Fatal(err)
	}
	t.Setenv("EXECUTE_PUBLIC_SIGNUP", "1")
	t.Setenv("EXECUTE_REQUIRE_APPROVAL", "1")
	app := routes(db, site)
	call := func(method, path, body string, c *http.Cookie, want int) *httptest.ResponseRecorder {
		w := request(app, method, "/api/"+path, body, c)
		if w.Code != want {
			t.Fatalf("%s: got %d want %d %s", path, w.Code, want, w.Body)
		}
		return w
	}
	username := hex.EncodeToString(randomBytes())
	password := hex.EncodeToString(randomBytes())
	defer db.Exec("DELETE FROM users WHERE username=$1 OR username=$2", username, username+"-owner")
	defer db.Exec("DELETE FROM signup_requests WHERE username=$1", username)
	_, err = db.Exec("INSERT INTO users(username,password_hash,can_approve) VALUES($1,crypt($2,gen_salt('bf',4)),true)", username+"-owner", password)
	if err != nil {
		t.Fatal(err)
	}
	body := `{"username":"` + username + `","password":"` + password + `"}`
	owner := call("POST", "login", strings.Replace(body, username, username+"-owner", 1), nil, 200).Result().Cookies()[0]
	call("GET", "approvals", "", nil, 401)
	call("GET", "approvals/push", "", owner, 200)
	call("POST", "approvals/push", `{"endpoint":"http://localhost","keys":{}}`, owner, 400)
	submit := func() string {
		r := httptest.NewRequest("POST", "/api/signup", strings.NewReader(body))
		r.Header.Set("Origin", site)
		r.Header.Set("X-Execute", "1")
		r.Header.Set("X-Execute-Approval", "1")
		w := httptest.NewRecorder()
		app.ServeHTTP(w, r)
		if w.Code != 202 || len(w.Result().Cookies()) != 0 {
			t.Fatal(w.Code, w.Body)
		}
		var pending []signupRequest
		if err := json.Unmarshal(call("GET", "approvals", "", owner, 200).Body.Bytes(), &pending); err != nil || len(pending) != 1 || pending[0].Remaining <= 0 || pending[0].Remaining > 600000 {
			t.Fatal(err, pending)
		}
		return "approvals/" + strconv.FormatInt(pending[0].ID, 10) + "/"
	}
	first := submit()
	call("POST", "login", body, nil, 403)
	call("POST", "signup", body, nil, 409)
	if _, err = db.Exec("UPDATE signup_requests SET expires_at=now()-interval '1 second' WHERE username=$1", username); err != nil {
		t.Fatal(err)
	}
	call("POST", first+"approve", "", owner, 409)
	if strings.TrimSpace(call("GET", "approvals", "", owner, 200).Body.String()) != "[]" {
		t.Fatal("expired entry visible")
	}
	call("POST", "login", body, nil, 401)
	second := submit()
	call("POST", first+"approve", "", owner, 409)
	call("POST", second+"decline", "", owner, 200)
	call("POST", "login", body, nil, 401)
	third := submit()
	call("POST", third+"approve", "", owner, 200)
	call("POST", third+"approve", "", owner, 409)
	friend := call("POST", "login", body, nil, 200).Result().Cookies()[0]
	call("GET", "approvals", "", friend, 403)
	call("POST", third+"approve", "", friend, 403)
	call("GET", "approvals/push", "", friend, 403)
	call("GET", "users", "", nil, 401)
	call("GET", "users", "", friend, 403)
	var list []userSetting
	data := call("GET", "users", "", owner, 200).Body.Bytes()
	if err := json.Unmarshal(data, &list); err != nil || len(list) != 2 || !list[0].Owner || list[1].Username != username || list[1].Enabled || strings.Contains(string(data), "password") {
		t.Fatal("unexpected user list")
	}
	path := "users/" + strconv.FormatInt(list[1].ID, 10) + "/modi-mode"
	call("PUT", path, `{"enabled":true}`, friend, 403)
	call("PUT", "users/"+strconv.FormatInt(list[0].ID, 10)+"/modi-mode", `{"enabled":true}`, owner, 404)
	for _, value := range []string{"true", "false"} {
		call("PUT", path, `{"completionSalute":true,"enabled":`+value+"}", owner, 200)
		if prefs := call("GET", "preferences", "", friend, 200).Body.String(); !strings.Contains(prefs, `"completionSalute":`+value) || !strings.Contains(prefs, `"modiMode":`+value) {
			t.Fatal("toggle not reflected")
		}
	}
	call("PUT", "preferences", `{"modiMode":true}`, owner, 200)
	if prefs := call("GET", "preferences", "", owner, 200).Body.String(); !strings.Contains(prefs, `"modiMode":true`) {
		t.Fatal("owner cannot choose their own mode")
	}
	if prefs := call("GET", "preferences", "", friend, 200).Body.String(); !strings.Contains(prefs, `"modiMode":false`) {
		t.Fatal("owner preference changed another user")
	}
	var expired int64
	if err := db.QueryRow("INSERT INTO signup_requests(username,password_hash,expires_at) VALUES($1,'expired',now()) RETURNING id", username).Scan(&expired); err != nil {
		t.Fatal(err)
	}
	a := api{db: db}
	a.resumeExpirations()
	time.Sleep(1500 * time.Millisecond)
	var count int
	if db.QueryRow("SELECT count(*) FROM signup_requests WHERE id=$1", expired).Scan(&count) != nil || count != 0 {
		t.Fatal("expired entry not deleted")
	}
}
