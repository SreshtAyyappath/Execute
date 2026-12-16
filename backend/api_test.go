package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

const site = "https://example.test"

func request(app http.Handler, method, path, body string, c *http.Cookie) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Origin", site)
	req.Header.Set("X-Execute", "1")
	if c != nil {
		req.AddCookie(c)
	}
	w := httptest.NewRecorder()
	app.ServeHTTP(w, req)
	return w
}
func TestTitle(t *testing.T) {
	for _, s := range []string{"", " \n", "a\x00", strings.Repeat("a", 2001)} {
		if _, ok := title(s); ok {
			t.Fatal("accepted invalid title")
		}
	}
	if s, ok := title("  one\ntwo  "); !ok || s != "one\ntwo" {
		t.Fatal(s)
	}
}
func TestAccess(t *testing.T) {
	app := routes(nil, site)
	for _, p := range []string{"/api/tasks", "/api/preferences"} {
		if request(app, "GET", p, "", nil).Code != 401 {
			t.Fatal(p)
		}
	}
	for _, origin := range []string{"", site, "https://other.test"} {
		r := httptest.NewRequest("POST", "/api/tasks", nil)
		r.Header.Set("Origin", origin)
		if origin != site {
			r.Header.Set("X-Execute", "1")
		}
		w := httptest.NewRecorder()
		app.ServeHTTP(w, r)
		if w.Code != 403 {
			t.Fatal(origin)
		}
	}
}
func TestValidation(t *testing.T) {
	for _, s := range []string{`{"id":2,"title":"x"}`, `{"title":""}`, `{}{}`, strings.Repeat(" ", 33000) + "{}"} {
		w := httptest.NewRecorder()
		h := handler{w, httptest.NewRequest("POST", "/api/tasks", strings.NewReader(s)), &api{}, 1}
		h.create()
		if w.Code != 400 {
			t.Fatal(w.Code)
		}
	}
}
func TestRate(t *testing.T) {
	app := routes(nil, site)
	for i := 0; i < 11; i++ {
		w := request(app, "POST", "/api/login", "{}", nil)
		if i == 10 && w.Code != 429 {
			t.Fatal(w.Code)
		}
	}
}
func TestCookie(t *testing.T) {
	w := httptest.NewRecorder()
	h := handler{w, nil, &api{secure: true}, 1}
	h.cookie("token", int(time.Hour.Seconds()))
	c := w.Result().Cookies()[0]
	if !c.Secure || !c.HttpOnly || c.SameSite != http.SameSiteStrictMode || c.MaxAge != 3600 {
		t.Fatal(c)
	}
}

func TestPublicSetupDisabled(t *testing.T) {
	app := routes(nil, site)
	if w := request(app, "GET", "/api/setup", "", nil); w.Code != 200 || !strings.Contains(w.Body.String(), `"available":false`) {
		t.Fatal(w.Body)
	}
	if w := request(app, "POST", "/api/setup", "{}", nil); w.Code != 403 {
		t.Fatal(w.Code)
	}
}
