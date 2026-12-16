package main

import (
	"context"
	"database/sql"
	"embed"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
)

//go:embed migrations/*.sql
var migrations embed.FS

func migrate(ctx context.Context, db *sql.DB) error {
	tx, e := db.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(87129); CREATE TABLE IF NOT EXISTS migrations(name text PRIMARY KEY)"); e != nil {
		return e
	}
	files, e := migrations.ReadDir("migrations")
	if e != nil {
		return e
	}
	for _, f := range files {
		res, e := tx.ExecContext(ctx, "INSERT INTO migrations VALUES($1) ON CONFLICT DO NOTHING", f.Name())
		if e != nil {
			return e
		}
		if n, _ := res.RowsAffected(); n == 0 {
			continue
		}
		body, e := migrations.ReadFile("migrations/" + f.Name())
		if e != nil {
			return e
		}
		if _, e = tx.ExecContext(ctx, string(body)); e != nil {
			return e
		}
	}
	return tx.Commit()
}

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)))
	if err := run(); err != nil {
		slog.Error("execute stopped", "reason", err)
		os.Exit(1)
	}
}
func run() error {
	if len(os.Args) == 2 && os.Args[1] == "health" {
		resp, e := (&http.Client{Timeout: 3 * time.Second}).Get("http://127.0.0.1:8080/health")
		if e != nil {
			return e
		}
		defer resp.Body.Close()
		if resp.StatusCode != 200 {
			return errors.New("unhealthy")
		}
		return nil
	}
	if os.Getenv("DATABASE_URL") == "" {
		return errors.New("missing DATABASE_URL")
	}
	db, e := sql.Open("postgres", os.Getenv("DATABASE_URL"))
	if e != nil {
		return errors.New("invalid database configuration")
	}
	defer db.Close()
	db.SetMaxOpenConns(10)
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if len(os.Args) > 1 {
		if os.Args[1] == "migrate" {
			return migrate(ctx, db)
		}
		if len(os.Args) != 3 || os.Args[1] != "account" {
			return errors.New("usage: execute migrate | account USER (password via stdin)")
		}
		data, e := io.ReadAll(io.LimitReader(os.Stdin, 80))
		pwd := strings.TrimSuffix(string(data), "\n")
		if e != nil || len(pwd) < 12 || len(pwd) > 72 || len(os.Args[2]) > 256 || strings.TrimSpace(os.Args[2]) == "" || strings.ContainsAny(pwd, "\x00\r\n") {
			return errors.New("username and 12–72 byte password required")
		}
		_, e = db.ExecContext(ctx, "INSERT INTO users(username,password_hash) VALUES($1,crypt($2,gen_salt('bf',12)))", os.Args[2], pwd)
		return e
	}
	origin := os.Getenv("ORIGIN")
	u, e := url.Parse(origin)
	if e != nil || u.Host == "" || u.Path != "" || u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1")) {
		return errors.New("set ORIGIN to HTTPS origin or HTTP loopback")
	}
	addr := os.Getenv("LISTEN")
	if addr == "" {
		addr = "127.0.0.1:8080"
	}
	srv := http.Server{Addr: addr, Handler: routes(db, origin), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 15 * time.Second, IdleTimeout: 60 * time.Second}
	done := make(chan struct{})
	go func() {
		defer close(done)
		<-ctx.Done()
		timeout, cancel := context.WithTimeout(context.Background(), 12*time.Second)
		defer cancel()
		if srv.Shutdown(timeout) != nil {
			srv.Close()
		}
	}()
	slog.Info("listening", "address", addr)
	if e = srv.ListenAndServe(); e != http.ErrServerClosed {
		return fmt.Errorf("serve: %w", e)
	}
	<-done
	return nil
}
