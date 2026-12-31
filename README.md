# execute.

[Download for Linux, Windows or macOS](https://github.com/SreshtAyyappath/Execute/releases/latest) · [Installation and sync guide](docs/INSTALL.md) · [iPhone without the App Store](docs/INSTALL.md#3-iphone-without-the-app-store)

Self-host one server and sign in on all your devices. The desktop packages require a running server.

A personal task list for laptop and phone. Active tasks stay until you complete or delete them. **Enter** saves, **Shift + Enter** adds a line, **N** focuses the composer and **/** searches the current tab. Swipe right on text or press its number to complete. Use **···** to edit, reorder, restore or delete. Reordering is disabled while filtering. Settings controls the completion effect. Undo is available for nine seconds and Completed retains the full history.

## Start locally

Use Bash, OpenSSL, Docker Engine and Docker Compose 2.24.4+ with access to Docker Hub, npm and the Go module proxy. Run from this directory.

```sh
./scripts/setup.sh
docker compose up -d --build --wait
```

Open [localhost:8088](http://localhost:8088) and choose a username and password. **Create account** signs you in automatically. After setup, the page offers sign-in and signup. Use that exact hostname for origin checks. Startup runs migrations before starting the API. Inspect failures with `docker compose ps -a` and `docker compose logs --tail 100 db migrate api web`. Stop with `docker compose down`. Keep the same project name and never use `down -v` on real data.

The setup script creates a private .env if absent. DB_PASSWORD and ADMIN_PASSWORD are independent hex secrets for the application and Postgres administrator. DOMAIN is the public hostname for production. See [.env.example](.env.example). Database credentials initialize only on first volume creation. Keep .env out of Git, logs and public artifacts. Changing it alone does not rotate existing credentials.

## Architecture and development

Caddy serves the Vite build and proxies /api to Go net/http. Go uses database/sql with lib/pq. PostgreSQL 17 stores tasks, preferences and session digests. The only published local port is 8088 on loopback. Production publishes Caddy alone. Native multi-stage builds target the host architecture (ARM64 or AMD64).

For hot reload, use Node 22.13+ and Go 1.27.2+ with a separate loopback PostgreSQL 17 database owned by the application role. Use a private DATABASE_URL such as `postgres://ROLE:PASSWORD@127.0.0.1:5432/execute?sslmode=disable&timezone=UTC`. The owner needs permission to install pgcrypto. Do not publish PostgreSQL.

```sh
cd backend
read -rs -p 'DATABASE_URL: ' DATABASE_URL; echo
export DATABASE_URL ORIGIN=http://localhost:5173 LISTEN=127.0.0.1:8080
go run . migrate
read -rs -p 'New password: ' password; echo
printf '%s' "$password" | go run . account me
unset password
go run .
# In another terminal from the repository root
cd frontend
npm ci
npm run dev -- --port 5173 --strictPort
```

Use http://localhost:5173. Vite proxies /api. LISTEN defaults to 127.0.0.1:8080. ORIGIN is the exact browser origin without a trailing slash. HTTP is restricted to loopback origins. Production derives it from DOMAIN.

- POST /api/login and /api/logout manage absolute 30-day sessions. Login is limited to ten attempts per minute per process, shared across clients. A burst can temporarily lock out the owner. First-time browser setup is available only on the loopback HTTP configuration with an empty users table. HTTPS deployments use the signup policy or the account CLI. There is no self-service password reset. The CLI reads a 12–72 byte password from stdin. [PostgreSQL pgcrypto](https://www.postgresql.org/docs/17/pgcrypto.html) hashes it with bcrypt cost 12. The database receives the password over the private bridge. Keep application and database on the same trusted server.
- Mutations require the configured Origin and X-Execute header set to 1. Cookies are HttpOnly, SameSite Strict and Secure on HTTPS. Each logout invalidates the current session. To revoke all sessions run `docker compose exec db psql -U postgres -d execute -c 'DELETE FROM sessions'`.
- GET /api/tasks returns all owned tasks. POST accepts title and a fresh request_id UUID, reused for retries. PATCH /api/tasks/{id} edits title. Append /complete, /restore, /up or /down for actions. DELETE removes a task. GET and PUT /api/preferences read and set effect (instant, fade, strike, fire). IDs are decimal strings. Timestamps use timestamptz and the server uses UTC.
- Versioned SQL in backend/migrations is embedded, applied transactionally in filename order and recorded in migrations. Add a new numbered file for each change. Run manually with `docker compose run --rm migrate` against a running database.
- React uses server-confirmed writes and refreshes on demand and on focus, visibility and reconnect. Search runs in memory. Concurrent edits are last-write-wins. There is no offline queue or live push. The service worker caches only build assets and the public app shell. Drafts live in memory, so keep the app open until saved. A first offline launch cannot show private tasks.
- Motion exit variants live in frontend/src/effects.ts. TaskRow handles gesture thresholds and reduced motion. Future disintegration, slicing and ash effects can extend this layer and the preference constraint. FireExperiment.tsx stays outside the production import graph.

### Campfire

[Watch the demo](docs/campfire.mp4). Choose **Settings → Completion effect → Fire**, then **Preview effect**. With reduced motion enabled, the default is a stationary strike-through. Use **Use full animations on this device** to opt in locally.

Campfire.tsx composites the flames over the actual line breaks on a temporary canvas. The source is the rendered video bundled with [JangaFX EmberGen Small Campfire](https://jangafx.com/software/embergen/download/free-vdb-animations/), released under CC0. The app ships a WebP sprite sheet. To regenerate it, put SmallCampfireVDB.zip in the project root and run `./scripts/campfire.sh` with Python 3 and FFmpeg installed. The original archive is unnecessary for deployment.

## Tests

```sh
(cd backend && go test ./...)
(cd frontend && npm ci && npm run lint && npm run build)
(cd tests && npm ci && npm test && npx playwright install chromium)
./scripts/test-stack.sh
```

The component test runs the production bundle in jsdom with a simulated API. The Go PostgreSQL test skips unless EXECUTE_TEST_URL points to a disposable database named execute_test. The stack script uses a randomized project, fresh volumes, port 18088, a separate integration database and generated test credentials. It runs the Go suite, Chromium desktop and mobile emulation, two sessions, API restart and Compose recreation, then restores a backup into a second isolated project and removes both test projects’ volumes. Inspect screenshots under tests/test-results. Run the stack before deployment, including on the target architecture. Emulation cannot validate physical iPhone interaction.

## Oracle Cloud deployment

1. Confirm the selected Ampere A1 shape, boot volume and networking are within your actual allowance before provisioning. Use an ARM64 Ubuntu instance with SSH key access. Install [Docker Engine and Compose](https://docs.docker.com/engine/install/ubuntu/) and run the following commands with Docker access. Docker access grants host privileges.
2. Assign a public IP and point the domain A record to it. Only set AAAA with working IPv6. Configure [OCI security rules](https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/securityrules.htm) and the host firewall for TCP 80 and 443, optionally UDP 443, and TCP 22 only from your administrator IP. Preserve SSH access while testing. Reject other unsolicited inbound traffic, including 5432, 8080 and 2019. Review IPv6 rules too. Docker-published ports can bypass host firewall rules, so enforce the OCI rules independently.
3. Transfer this source tree to a private directory on the VM, excluding .env, .git, node_modules, dist, backups and test output. From the server directory run the commands below with your actual hostname. Use a fresh .env or verify DOMAIN if one already exists.

```sh
./scripts/setup.sh tasks.example.com
export COMPOSE_FILE=compose.yaml:compose.prod.yaml
docker compose config -q
docker compose up -d --build --wait
./scripts/account.sh me
curl -I https://tasks.example.com/
```

Repeat the COMPOSE_FILE export in each production shell. [Caddy](https://caddyserver.com/docs/automatic-https) handles certificates and HTTP redirects. Keep its data volume. Check HTTPS, login, task persistence and logout before use. If transferring existing tasks, restore a backup into the fresh database **before** starting the full stack and skip account creation.

## Backup, recovery and upgrades

Run `./scripts/backup.sh` daily from the project root using cron or a systemd timer. It produces a restricted custom-format dump in backups, checks its table of contents and excludes sessions. It includes password hashes and private titles. Keep encrypted copies off the VM. For example, with age installed and your own recipient and SSH destination configured:

```sh
dump=$(./scripts/backup.sh)
age -r "$AGE_RECIPIENT" -o "$dump.age" "$dump"
scp "$dump.age" "$BACKUP_HOST:execute/"
```

Keep the age identity elsewhere. Monitor job failures, retain several generations and rehearse restoration. Oracle may reclaim the instance. A volume on the same VM is insufficient.

On a clean host or isolated recovery project with free ports, use the matching release, generate fresh credentials and start only the database. Restore exclusively from trusted dumps. For production set COMPOSE_FILE as above.

```sh
umask 077
./scripts/setup.sh tasks.example.com
age -d -i "$AGE_IDENTITY" -o recovered.dump backup.dump.age
docker compose up -d --wait db
./scripts/restore.sh recovered.dump
docker compose up -d --build --wait
```

Sign in with the original account and verify task order, history and preferences. Restore refuses populated public schemas. Preserve the original volume until verification.

Before upgrades, take and transfer a backup, save the old release and .env securely, review migration compatibility and test the new release in isolation. Keep the same Compose project name. Build with `docker compose build --pull`, stop web and api, then run `docker compose up -d --wait`. Check logs and sign in. If migration compatibility is uncertain, recover the old release and backup into a fresh project. PostgreSQL major upgrades require a separate dump and restore or pg_upgrade.

## iPhone

See [installation and private phone access](docs/INSTALL.md#3-iphone-without-the-app-store) to connect to a computer without a public deployment.

Open the production HTTPS URL in Safari. Use Share → Add to Home Screen, enable Open as Web App if shown, and tap Add. Launch the icon and sign in. Verify a test task on both devices. See [Apple’s installation guide](https://support.apple.com/guide/iphone/bookmark-a-website-iph42ab2f3a7/ios). A native wrapper is deferred.

## Desktop

The Electron client opens the same Execute server in a dedicated window. It keeps its own login session. Tasks and preferences stay in PostgreSQL. It needs a reachable server and has no offline write queue.

On Arch Linux, use Node 24 for the desktop build. With the local Docker stack running:

```sh
cd desktop
npm ci
npm test
npm run linux
./install-linux.sh
```

Launch **Execute** from the application menu or run `~/.local/opt/execute/execute`. The installer writes to the current user's local applications and opt directories. Close the app before upgrading. If Docker is stopped after a reboot, start Docker and run `docker compose up -d` from the repository root. The launcher does not change system services.

For development run `npm start` in desktop. For an isolated profile smoke test, install the dependencies in tests, build the Linux app, and run `node smoke.cjs < "$HOME/.local/share/execute/test-password"` in desktop with the local test account provisioned. The smoke test signs in and out without changing tasks.

Use `npm run windows` for Windows x64, `npm run mac` for Apple Silicon, or `npm run build -- darwin x64` for Intel Macs. Outputs are portable folders in desktop/dist. Keep the entire folder together. Builds are unsigned and require native testing and signing before public distribution. The macOS build also needs notarization for distribution.

The default server is http://localhost:8088 on the machine running the client. For a hosted deployment, quit Execute and start the app with the environment variable EXECUTE_URL set to your trusted HTTPS origin. For example, `EXECUTE_URL=https://tasks.example.com ~/.local/opt/execute/execute`. Each computer needs access to the same server to share tasks. The client has no Node.js bridge to web content and blocks additional windows and cross-origin network requests.

## Public registration

On Render and Docker Compose, **Sign up** creates an account and signs you in immediately. Choose a unique username and a password of 12–72 bytes. Anyone with a pending request from the previous approval process can sign up again. Existing accounts keep their passwords and private task lists.

Set `EXECUTE_PUBLIC_SIGNUP=0` and redeploy to close registration. Existing users can still sign in. Local first-account setup remains separate.

### Habits

Apply the standard backend migrations through `006_habits.sql` before starting the updated API.
Open **Habits** to set a start date, recurrence and time zone. The zone defaults to the browser's IANA zone and stays fixed for that habit. Use **Active** to complete today's grey tasks and **Completed** to undo. The [terminal client](https://github.com/SreshtAyyappath/Execute/blob/release/terminal/tui/README.md) uses the same occurrences.

- A backdated start counts past scheduled dates as missed. Only today's open occurrence appears in Active. Reading tasks or habits fills any gaps since the last visit.
- Weeks and custom day intervals start on the chosen date. Multiple times per week spreads 1–7 dates across each seven-day period. Monthly dates clamp to month end without drifting.
- Changes take effect today. Past dates and completed occurrences stay intact. Pausing and archiving stop scheduling until resumed. Deleting removes all history for that habit.
- The web heatmap shows 53 weeks ending with the current week. The arrows move one calendar month at a time. Select Today to return to the current week. Statistics cover the habit's lifetime. Unscheduled dates and today's unfinished occurrence don't count against streaks or completion percentage.
