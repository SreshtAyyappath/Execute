package main

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
)

func validSubscription(s webpush.Subscription) bool {
	u, err := url.Parse(s.Endpoint)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Port() != "" || u.Path == "" || len(s.Endpoint) > 4096 {
		return false
	}
	host := u.Hostname()
	if host != "web.push.apple.com" && !strings.HasSuffix(host, ".push.apple.com") && host != "fcm.googleapis.com" && host != "updates.push.services.mozilla.com" {
		return false
	}
	pub, e1 := base64.RawURLEncoding.DecodeString(s.Keys.P256dh)
	auth, e2 := base64.RawURLEncoding.DecodeString(s.Keys.Auth)
	return e1 == nil && e2 == nil && len(pub) == 65 && pub[0] == 4 && len(auth) == 16
}

// Called only after the owner check in approvals.
func (h handler) pushSettings() {
	ctx := h.Context()
	if h.Method == "GET" {
		var pub string
		var enabled bool
		err := h.db.QueryRowContext(ctx, "SELECT public_key,subscription IS NOT NULL FROM approval_push WHERE owner_id=$1", h.uid).Scan(&pub, &enabled)
		if err == sql.ErrNoRows {
			private, public, e := webpush.GenerateVAPIDKeys()
			if !h.check(e) {
				return
			}
			err = h.db.QueryRowContext(ctx, `INSERT INTO approval_push(owner_id,public_key,private_key) VALUES($1,$2,$3)
 ON CONFLICT(owner_id) DO UPDATE SET owner_id=excluded.owner_id RETURNING public_key`, h.uid, public, private).Scan(&pub)
		}
		if h.check(err) {
			h.send(200, map[string]any{"key": pub, "enabled": enabled})
		}
		return
	}
	var data any
	if h.Method == "POST" {
		var s webpush.Subscription
		if !h.read(&s) {
			return
		}
		if !validSubscription(s) {
			h.fail(400, "Unsupported push subscription.")
			return
		}
		raw, _ := json.Marshal(s)
		data = string(raw)
	}
	result, err := h.db.ExecContext(ctx, "UPDATE approval_push SET subscription=$2 WHERE owner_id=$1", h.uid, data)
	if !h.check(err) {
		return
	}
	if n, _ := result.RowsAffected(); n == 0 {
		h.fail(409, "Open approval settings and retry.")
		return
	}
	h.send(200, true)
}

func (h handler) notifyOwner() {
	db := h.db
	origin := h.origin
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var sub webpush.Subscription
		var raw []byte
		opts := webpush.Options{Subscriber: origin, TTL: 600, HTTPClient: &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
		err := db.QueryRowContext(ctx, `SELECT p.subscription,p.private_key,p.public_key FROM approval_push p JOIN users u ON u.id=p.owner_id WHERE u.can_approve AND p.subscription IS NOT NULL`).Scan(&raw, &opts.VAPIDPrivateKey, &opts.VAPIDPublicKey)
		if err == sql.ErrNoRows {
			return
		}
		if err != nil || json.Unmarshal(raw, &sub) != nil || !validSubscription(sub) {
			slog.Warn("Could not load approval alerts")
			return
		}
		res, err := webpush.SendNotificationWithContext(ctx, []byte("signup"), &sub, &opts)
		if err != nil {
			slog.Warn("Approval alert delivery failed")
			return
		}
		defer res.Body.Close()
		if res.StatusCode == 404 || res.StatusCode == 410 {
			db.ExecContext(ctx, "UPDATE approval_push SET subscription=NULL WHERE subscription->>'endpoint'=$1", sub.Endpoint)
		} else if res.StatusCode >= 300 {
			slog.Warn("Approval alert rejected", "status", res.StatusCode)
		}
	}()
}
