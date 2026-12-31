# Execute terminal

[Download the terminal release](https://github.com/SreshtAyyappath/Execute/releases/tag/cli-v1.1.0). These GitHub packages are distributed separately from the desktop releases and distro repositories.

## Linux and macOS

Download the installer and select **one** installation method. It checks the selected file against its embedded SHA-256 digest.

```sh
curl -fsSL https://execute-nyfl.onrender.com/install.sh -o install.sh
sh install.sh             # user install into ~/.local/bin
sh install.sh --pacman    # Arch x86_64, installs execute-tui
sh install.sh --apk       # Alpine, apk-tools 3, x86, x86_64 or aarch64
```

The user install supports x86_64 and ARM64, plus 32-bit x86 on Linux (i386 through i686). On 32-bit Alpine with apk-tools 2, --apk falls back to the user install. Include `~/.local/bin` in PATH. If you already have a user copy, it can shadow a system package. Use `command -v execute` to check. The Alpine installer verifies the package using a release-specific RSA public key without adding it to system trust. Reinstall to update. Remove the package with `pacman -R execute-tui` or `apk del execute-tui`.

## Windows

Download the amd64 or arm64 Windows executable, verify it with `Get-FileHash` against SHA256SUMS, rename it to `execute.exe` and place it in a directory on PATH. Windows and macOS binaries are unsigned.

## Using Execute

Run `execute`. Press Tab at the login prompt to create an account. Use j/k to move, a to add, e to edit, Space to complete or restore, d then y to delete, Tab to switch lists, r to refresh, and q to quit.

Release binaries connect to https://execute-nyfl.onrender.com by default. Set EXECUTE_URL to override. The first sign-in needs a connection. The terminal stores an unencrypted SQLite cache, session cookie and queued changes under the user configuration directory. Keep the terminal open until queued changes have synced to see them on another device. Run `execute -logout` to revoke the session and clear the account cache.

Build locally with Go 1.27.2+ using `go build -o execute .` in this directory. Local builds default to http://localhost:8088.

### Habits

Sign in with `execute` first. Habit management uses that session and requires a connection.
Use Space or Enter on a grey task to complete it, or on its completed row to undo.

```sh
execute habits list
execute habits add "Read" daily 2026-12-31 Asia/Kolkata
execute habits add "Run" weekdays:Mon,Wed,Fri 2026-12-31 Asia/Kolkata
execute habits edit 1 "Read ten pages" interval:3 2026-12-31
execute habits stats
execute habits pause 1
execute habits resume 1
execute habits archive 1
execute habits delete 1
```

Replace 1 with the ID from the list. Delete permanently removes the habit and all its occurrences.
Other rules include `weekly`, `biweekly`, `monthly` and `times:3` for three evenly spaced dates in each seven-day period. Use `execute habits help` for syntax.

Run `execute habits add` or `execute habits edit 1` for prompts. Press Enter to keep a default.
Use `execute habits show 1` for the current year in the habit's time zone, or `execute habits show 1 2025` for a specific year.
Each column is a week, with Sunday first. Narrow terminals split the year into sections. Redirected output and `NO_COLOR=1` use plain Unicode.
