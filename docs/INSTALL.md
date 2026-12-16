# Install Execute

Choose **one server** for your account. Every phone, browser and desktop app must connect to that server for your tasks to sync. Starting a separate Docker stack on each computer creates independent lists. GitHub distributes the app and its source. It does not host a shared task database.

## 1. Start the server

If you already have an Execute HTTPS URL and login, skip to step 2. Otherwise install [Docker with Compose](https://docs.docker.com/compose/install/) 2.24.4 or later. Use Linux containers. Download and extract **Source code (zip)** from the [release](https://github.com/SreshtAyyappath/Execute/releases/latest), or clone the repository. Keep the directory name stable across upgrades because Compose derives the volume name from it. Run these commands from the extracted directory containing compose.yaml.

### Linux and macOS

Start Docker Engine or Docker Desktop, then run in Terminal:

```sh
bash scripts/setup.sh
docker compose up -d --build --wait
```

### Windows

Start Docker Desktop with its Linux engine. Open PowerShell in the project directory. This creates a local .env file with random credentials only when missing.

```powershell
if (-not (Test-Path .env)) {
  function New-ExecuteSecret {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return [BitConverter]::ToString($bytes).Replace('-', '')
  }
  @("DOMAIN=localhost", "DB_PASSWORD=$(New-ExecuteSecret)", "ADMIN_PASSWORD=$(New-ExecuteSecret)") | Set-Content -Path .env -Encoding ascii
}
docker compose up -d --build --wait
```

Open **http://localhost:8088** on the server computer. Create the first account and save your password. Other people should run their own instance or ask the server owner for a separate account. On an internet-facing server the administrator uses the [account CLI](../README.md#oracle-cloud-deployment). Keep the .env file private. To stop the server use `docker compose down`. Never add `-v` unless intentionally deleting the database. Use [backups](../README.md#backup-recovery-and-upgrades) before upgrading or moving machines.

## 2. Choose a client

Use the browser directly or download a client from [GitHub Releases](https://github.com/SreshtAyyappath/Execute/releases/latest). The desktop app opens the same interface in a dedicated window. The server must stay running. The archives are unsigned. Check SHA256SUMS before opening them. If your OS blocks an unsigned build, use the browser or build from source. Keep platform security protections enabled.

### Linux x64, including Arch

In the download directory:

```sh
tar -xzf Execute-Linux-x64.tar.gz
cd Execute-Linux-x64
bash install-linux.sh
```

Open **Execute** from your app launcher. The user installation goes in ~/.local/opt/execute. For an existing remote server, fully quit the app and run:

```sh
EXECUTE_URL=https://tasks.example.com ~/.local/opt/execute/execute
```

To make that permanent, change the Exec line in ~/.local/share/applications/app.execute.desktop to start with `Exec=env EXECUTE_URL=https://tasks.example.com ` followed by the original quoted executable path.

### Windows x64

Extract Execute-Windows-x64.zip, keep the folder together and open Execute.exe. For a remote server quit the app and run in PowerShell from the folder containing Execute.exe:

```powershell
$env:EXECUTE_URL = 'https://tasks.example.com'
.\Execute.exe
```

### macOS Apple Silicon

Extract Execute-macOS-arm64.zip and move Execute.app to Applications. For a remote server quit Execute and launch from Terminal:

```sh
EXECUTE_URL=https://tasks.example.com /Applications/Execute.app/Contents/MacOS/Execute
```

Replace the example address with your trusted server origin, with no path or credentials. Windows and macOS archives were cross-packaged on Linux and haven't been signed, notarized or tested on native hardware. The web app works without the desktop package.

## 3. iPhone without the App Store

Use a reachable **HTTPS** address. On the phone, localhost points to the phone itself. A GitHub URL opens the repository. There are two ways to reach your server:

- Use your hosted Execute domain following the [deployment guide](../README.md#oracle-cloud-deployment). This requires Safari only.
- To keep the server on your computer, follow the optional private network steps below. The computer must be awake, online and running Docker.

In Safari open the Execute HTTPS address, tap **Share → Add to Home Screen**, turn on **Open as Web App** if shown and tap **Add**. Launch the new icon and sign in with the same account. See [Apple's instructions](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/27/ios/27). No Mac, Apple Developer membership or App Store submission is required for Execute.

### Optional private access with Tailscale

This route requires the Tailscale client on both devices. Use a private network you control. [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve) provides HTTPS inside that network. Review access rules and the certificate hostname before enabling it. Avoid publishing this endpoint with Funnel. Use a machine without a conflicting Serve route on port 443.

1. Set up the owner on localhost first. Sign both devices into your tailnet and enable MagicDNS and HTTPS. Copy your computer’s full DNS name from Tailscale.
2. Add a line like `PHONE_HOST=mycomputer.example.ts.net` to the existing .env, replacing the example with your machine's DNS name, without https or a trailing slash.
3. From the **same project directory** as your existing local instance run:

```sh
docker compose -f compose.yaml -f compose.phone.yaml up -d --build --wait
tailscale serve --bg http://127.0.0.1:8089
tailscale serve status
```

4. Open the HTTPS URL printed by Serve on your phone with Tailscale connected. Follow step 3 above to install the icon. Continue using localhost:8088 on the desktop. Keep both Compose files in future upgrade commands. Both entry points use the same database and separate session cookies.
5. To stop this Serve route use `tailscale serve --https=443 off`. To stop the extra containers, run `docker compose -f compose.yaml -f compose.phone.yaml stop phone-web phone-api`.

## Check syncing

Create a task on one device and tap the circular **Refresh tasks** arrow beside Search on the other. Complete it there, then refresh the first device and check Completed. Returning to the app or reconnecting also refreshes the list. Sync includes titles, order, history and the completion effect. Motion accessibility overrides stay on each device. Drafts remain local. A task edit dialog pauses automatic refresh to protect unsaved edits. Changes made concurrently use last-write-wins. Offline changes are not queued.
