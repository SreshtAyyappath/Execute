package main

import (
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestPostgres(t *testing.T) {
	dsn := os.Getenv("EXECUTE_TEST_URL")
	if dsn == "" {
		t.Skip("set EXECUTE_TEST_URL to a disposable execute_test database")
	}
	u, e := url.Parse(dsn)
	if e != nil || u.Path != "/execute_test" || u.Query().Has("dbname") {
		t.Fatal("requires execute_test")
	}
	db, e := sql.Open("postgres", dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	var name string
	if e = db.QueryRow("SELECT current_database()").Scan(&name); e != nil || name != "execute_test" {
		t.Fatal("expected execute_test", e)
	}
	if e = migrate(t.Context(), db); e != nil {
		t.Fatal(e)
	}
	app := routes(db, site)
	password := hex.EncodeToString(randomBytes())
	login := func() *http.Cookie {
		user := hex.EncodeToString(randomBytes())
		if _, e = db.Exec("INSERT INTO users(username,password_hash) VALUES($1,crypt($2,gen_salt('bf',4)))", user, password); e != nil {
			t.Fatal(e)
		}
		t.Cleanup(func() {
			cleanup, _ := sql.Open("postgres", dsn)
			defer cleanup.Close()
			cleanup.Exec("DELETE FROM users WHERE username=$1", user)
		})
		w := request(app, "POST", "/api/login", `{"username":"`+user+`","password":"`+password+`"}`, nil)
		if w.Code != 200 {
			t.Fatal(w.Body)
		}
		return w.Result().Cookies()[0]
	}
	a, b := login(), login()
	call := func(c *http.Cookie, m, p, s string, status int) string {
		w := request(app, m, "/api/"+p, s, c)
		if w.Code != status {
			t.Fatalf("%s %s: got %d %s", m, p, w.Code, w.Body)
		}
		return w.Body.String()
	}
	create := func(n string) string {
		body := call(a, "POST", "tasks", `{"title":"item","request_id":"00000000-0000-4000-8000-00000000000`+n+`"}`, 201)
		var v map[string]string
		json.Unmarshal([]byte(body), &v)
		return v["id"]
	}
	id := create("1")
	if create("1") != id {
		t.Fatal("duplicate")
	}
	second := create("2")
	path := "tasks/" + id
	call(b, "PATCH", path+"/complete", "", 404)
	call(b, "PATCH", path, `{"title":"other"}`, 404)
	call(b, "DELETE", path, "", 404)
	call(b, "PATCH", path+"/down", "", 409)
	if strings.TrimSpace(call(b, "GET", "tasks", "", 200)) != "[]" {
		t.Fatal("leaked task")
	}
	call(a, "PATCH", path+"/down", "", 200)
	call(a, "PATCH", path, `{"title":"changed"}`, 200)
	call(a, "PUT", "preferences", `{"effect":"explosion"}`, 200)
	call(a, "PUT", "preferences", `{"modiMode":true,"completionSalute":true}`, 200)
	prefs := call(a, "GET", "preferences", "", 200)
	for _, field := range []string{`"effect":"explosion"`, `"modiMode":true`, `"completionSalute":true`} {
		if !strings.Contains(prefs, field) || strings.Contains(call(b, "GET", "preferences", "", 200), field) {
			t.Fatal("preferences not isolated", field)
		}
	}
	call(a, "PUT", "preferences", `{"modiMode":false}`, 200)
	if strings.Contains(call(a, "GET", "preferences", "", 200), `"completionSalute":true`) {
		t.Fatal("disabled mode still active")
	}
	call(a, "PUT", "preferences", `{"effect":"fade"}`, 200)
	app = routes(db, site)
	var tasks []Task
	if e = json.Unmarshal([]byte(call(a, "GET", "tasks", "", 200)), &tasks); e != nil || len(tasks) != 2 || tasks[0].ID == tasks[1].ID || tasks[1].Title != "changed" || second == id {
		t.Fatal(tasks, e)
	}
	if !strings.Contains(call(a, "GET", "preferences", "", 200), "fade") {
		t.Fatal("effect")
	}
	stale := httptest.NewRequest("DELETE", "/api/"+path, nil)
	stale.Header.Set("Origin", site)
	stale.Header.Set("X-Execute", "1")
	stale.Header.Set("X-Execute-Updated-At", "2000-01-01T00:00:00Z")
	stale.AddCookie(a)
	response := httptest.NewRecorder()
	app.ServeHTTP(response, stale)
	if response.Code != 409 {
		t.Fatal("stale delete", response.Code)
	}
	call(a, "PATCH", path+"/complete", "", 200)
	call(a, "PATCH", path+"/restore", "", 200)
	call(a, "DELETE", path, "", 200)
	t.Run("habits", func(t *testing.T) {
		today := time.Now().UTC().Add(14 * time.Hour)
		start := today.AddDate(0, 0, -3).Format(time.DateOnly)
		body := `{"title":"walk","zone":"Pacific/Kiritimati","start":"` + start + `","rule":"daily"}`
		var created map[string]string
		json.Unmarshal([]byte(call(a, "POST", "habits", body, 201)), &created)
		hp := "habits/" + created["id"]
		call(b, "DELETE", hp, "", 404)
		get := func() habit {
			var items []habit
			if json.Unmarshal([]byte(call(a, "GET", "habits", "", 200)), &items) != nil || len(items) != 1 {
				t.Fatal(items)
			}
			return items[0]
		}
		var tid string
		for range 2 {
			var rows []Task
			json.Unmarshal([]byte(call(a, "GET", "tasks", "", 200)), &rows)
			count := 0
			for _, row := range rows {
				if row.HabitID == created["id"] {
					count++
					if row.Due != today.Format(time.DateOnly) || tid != "" && tid != strconv.FormatInt(row.ID, 10) {
						t.Fatal(row)
					}
					tid = strconv.FormatInt(row.ID, 10)
				}
			}
			if count != 1 {
				t.Fatal(rows)
			}
		}
		path := "tasks/" + tid
		call(b, "PATCH", path+"/complete", "", 404)
		for range 2 {
			call(a, "PATCH", path+"/complete", "", 200)
		}
		if v := get(); len(v.Days) != 4 || v.Current != 1 || v.Percent != 25 {
			t.Fatal(v)
		}
		call(a, "PATCH", path+"/restore", "", 200)
		if v := get(); v.Current != 0 || v.Percent != 0 {
			t.Fatal(v)
		}
		call(a, "PATCH", path+"/complete", "", 200)
		call(a, "PUT", hp, strings.Replace(body, "daily", "weekly", 1), 200)
		for _, state := range []string{"paused", "archived", "active"} {
			call(a, "PATCH", hp+"/"+state, "", 200)
			if v := get(); v.State != state || len(v.Days) != 4 || v.Longest != 1 || !v.Days[v.Today] {
				t.Fatal(v)
			}
		}
		call(a, "PATCH", path+"/restore", "", 200)
		if v := get(); len(v.Days) != 3 {
			t.Fatal("unscheduled date returned after undo", v)
		}
		call(a, "PATCH", path+"/complete", "", 404)
		call(a, "PUT", hp, body, 200)
		call(a, "PATCH", path+"/complete", "", 200)
		if v := get(); len(v.Days) != 4 || !v.Days[v.Today] {
			t.Fatal(v)
		}
		call(a, "DELETE", hp, "", 200)
		call(a, "PATCH", path+"/restore", "", 404)
	})
	call(a, "POST", "logout", "", 200)
	call(a, "GET", "tasks", "", 401)
	if _, e = db.Exec("UPDATE sessions SET expires=now() WHERE token=$1", digest(b.Value)); e != nil {
		t.Fatal(e)
	}
	call(b, "GET", "tasks", "", 401)
}

func TestConcurrentSetup(t *testing.T) {
	dsn := os.Getenv("EXECUTE_TEST_URL")
	if dsn == "" {
		t.Skip("requires a disposable execute_test database")
	}
	db, err := sql.Open("postgres", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var name string
	if err = db.QueryRow("SELECT current_database()").Scan(&name); err != nil || name != "execute_test" {
		t.Fatal("requires execute_test", err)
	}
	if err = migrate(t.Context(), db); err != nil {
		t.Fatal(err)
	}
	var empty bool
	if err = db.QueryRow("SELECT NOT EXISTS (SELECT FROM users)").Scan(&empty); err != nil || !empty {
		t.Fatal("requires an empty test database", err)
	}
	const origin = "http://localhost:8088"
	app := routes(db, origin)
	results := make(chan int, 2)
	for range 2 {
		user := hex.EncodeToString(randomBytes())
		defer db.Exec("DELETE FROM users WHERE username=$1", user)
		go func() {
			body := `{"username":"` + user + `","password":"` + hex.EncodeToString(randomBytes()) + `"}`
			r := httptest.NewRequest("POST", "/api/setup", strings.NewReader(body))
			r.Header.Set("Origin", origin)
			r.Header.Set("X-Execute", "1")
			w := httptest.NewRecorder()
			app.ServeHTTP(w, r)
			results <- w.Code
		}()
	}
	a, b := <-results, <-results
	if !(a == 201 && b == 409 || a == 409 && b == 201) {
		t.Fatalf("expected one successful setup and one conflict, got %d and %d", a, b)
	}
}
