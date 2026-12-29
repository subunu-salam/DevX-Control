# DevX Harbor

DevX Harbor is its own setup, separate from DevX Control: own branch (`fleet`), own Vercel project, own keys, own private storage and own users. Nothing you change in one shows up in the other.

**Keys.** `.env.example` lists every setting with dummy values. `npm run keys` makes a private `.env` from it with new random keys. Never commit that file: this repo is public. On Vercel the same names go under Settings, Environment Variables.

## What Harbor adds

**Harbormaster (always-on watch).** Checks every live project around the clock. When one goes down it looks again after 20 seconds to be sure, then sends everyone on call a WhatsApp message (free, through CallMeBot) with the likely cause and a personal "I am on it" link. Critical projects (LocaLink by default) repeat every 10 minutes until someone taps the link or the project recovers, and everyone gets a message when it is back. Keys are stored encrypted with `VAULT_KEY`; numbers are only shown masked. The outside schedule lives in a tiny public repo (see `ops/harbor-watch/`), so this repo can stay private: GitHub runs it free every 5 minutes and it also warns on WhatsApp directly if Harbor itself stops answering.

**Team chat (Telegram).** Harbor joins the team's Telegram group as a bot (set up on the Harbormaster page: BotFather token, Connect, then `/link <code>` in the group). Each confirmed outage becomes its own thread with the likely cause, an "I'm on it" button and a "Last time" note from the previous outage of the same project; recovery is posted in the thread with a short write-up. The morning briefing and Autopilot changes waiting for review are posted there too (approving stays in Harbor, behind sign-in). Commands: `/status [name]`, `/incidents`, `/briefing`, `/ack`, `/oncall`; mentioning the bot with a question uses the AI model if one is connected. Only the linked group is heard, and Telegram proves each call with a secret header.

The Harbor section in the menu also has:

- **Briefing.** Every morning at about 8:00 IST (a Vercel cron on `/cron/daily`) Harbor sends one message to Telegram or a webhook: what is down, what is slow, certificates running out, updates waiting. The page can also read it aloud.
- **Incidents.** When a live project stops answering, Harbor opens an incident, works out a likely cause (a plan limit, a crash, a recent commit, DNS, an expired certificate, a sleeping free server) and puts the cause and what to do in the alert. Recovery closes it.
- **Health score.** One grade per project from uptime, speed, certificate, incidents and open code findings. Parts with no data are left out.
- **Plan limits.** Reads each repo to find the outside services it depends on (Turso, Atlas, Neon, Supabase, Upstash and others), links to their usage pages, and flags the one that is breaking a site.
- **Settings check.** Lists environment variables the code reads but the host is missing, using a read-only Vercel token or Render key saved (encrypted) on the page.
- **Client pages.** A public status page per client at `/status/<code>` with only their projects, a monthly report to save as PDF, and a view-only demo login.
- **TV wall.** A full-screen office view: harbour, big tiles, IST clock and a red ticker when something breaks.

Checks run when someone has Harbor open. For alerts within minutes at other times, point a free uptime pinger at `/cron/check` with `Authorization: Bearer <CRON_SECRET>`.

**Look.** "Bridge at night" (`public/css/ops.css`, loaded last): sea-ink consoles with depth, brass for what is selected, signal-flag colours only for status, a faint chart grid behind everything. Barlow and Barlow Condensed (port-signage type). A layered 3D sign-in console that tilts with the pointer and swings away as the camera sails into the port; pages swing in from a tilted plane.

**The port view.** `public/js/port.js` draws a container terminal at blue hour (golden afternoon in the light theme), entirely in code (no images): water with sun glints, gantry cranes, a container yard, the city and hills. Each live project is a container ship, and its distance from the berth is its real answer time; a project that is down lies at anchor with a red beacon. `public/js/stage.js` decides when it draws. It stops drawing when off screen, lowers its resolution on slow devices, then falls back to a still picture, or to the original radar without WebGL.

One dashboard for every DevX app: live status, start/stop/restart, logs, database browser and editor, GitHub updates with optional auto-pull, encrypted credential vault, backups, TLS/DNS checks and alerts.

**Native iOS client (DevX Infrastructure OS):** see [`ios/`](ios/) — open `ios/DevXInfra.xcodeproj` on macOS with Xcode.

## Install (any OS)

DevX Harbor has no npm dependencies. It needs **Node 20+** and, to manage containers, **Docker** (Docker Desktop on Windows and macOS).

| System | Command |
|---|---|
| **Windows** (PowerShell) | `git clone https://github.com/anaannnnnn/devxcontrol; cd devxcontrol; .\install.ps1` |
| **macOS / Ubuntu / any Linux**, native | `git clone https://github.com/anaannnnnn/devxcontrol && cd devxcontrol && npm run setup && npm start` |
| **macOS / Linux**, in Docker | `git clone https://github.com/anaannnnnn/devxcontrol && cd devxcontrol && bash install.sh` |
| **Try it with fake data** | `npm run demo` then sign in as `admin` / `Demo@12345` |

Then open http://localhost:3000. Setup creates a `.env` with fresh secrets and prints a first-time admin password once. Change it on the Account page and turn on two-step sign-in. This dashboard controls Docker on the machine, so do not expose it to the internet without HTTPS.

- **Windows in Docker:** use the native route above, or run `install.sh` inside WSL2.
- **Public HTTPS:** `DOMAIN=panel.example.com bash install.sh` adds the site to an existing Caddy container named `caddy`; point the domain's DNS A record at the machine.
- **Keep it running:** Linux, a systemd unit or the Docker install (`restart: unless-stopped`); macOS, launchd; Windows, a Task Scheduler task running `node server.js`.
- **Settings** (all optional, in `.env`): `PORT`, `APPS_DIR` (default `~/devx-apps`), `DATA_DIR`, `BACKUP_DIR`, `CADDYFILE`, `INIT_USERS`, `GITHUB_TOKEN`.
- **Apps:** none are registered at first. Add them from the dashboard (Create or Onboard), or list them in `apps.json`.

## Deploy on Vercel (demo only)
Vercel has no Docker, so the panel always runs there with the sample apps in `apps.demo.json` and simulated containers. To manage real apps, use one of the installs above.

1. Import the repo in Vercel. `vercel.json` handles the build.
2. Set `INIT_USERS`, `INIT_PASSWORD`, `SESSION_SECRET` and `VAULT_KEY`.
3. Connect a **private** Blob store to the project. It keeps settings, users, saved logins, themes, drafts and job logs. Without it, changes are lost whenever Vercel restarts the app.

4. Optional: `LIVE_APPS`, a JSON list like `[{"name":"My shop","url":"https://my-shop.vercel.app","repo":"owner/repo"}]`. These real apps are watched for uptime, speed, certificates and commits. After the first start, edit the list in the panel (Onboard repo, Watch a live app).

What works there without a server: public repos (Studio, repo scans, Autopilot's secret and dependency checks), watched apps, Ledger with sample data, and the assistant in basic mode. Connect a GitHub App for private repos and pull requests, and an AI model for full answers and fixes (or add a card in Vercel to use its free AI Gateway credit).

`/healthz` shows `"storage":"ok"` when saving works. Changing `INIT_PASSWORD` and redeploying resets the first admin's password. Keep `VAULT_KEY` the same, or saved logins and connections can no longer be read.
Anything that runs `git` or `docker` (onboarding a repo, Autopilot fixes, real deploys) needs a server.

## Features
- **Overview:** radar, health, CPU/memory, response history, start/stop/restart per app.
- **Database tab:** tables, search, sort, edit cells (double-click), add/edit/delete rows, CSV export, SQL console (read-only unless you turn on "Allow changes"). Postgres and SQLite apps. Tables without a primary key are read-only in the grid.
- **Updates:** latest GitHub commit per app (newest first), what is pending, Pull and deploy, Pull all. **Auto-pull is off for every app** until you switch it on; it only fast-forwards and skips an app with uncommitted changes on the server. GitHub is checked every `GIT_CHECK_MIN` minutes (default 5).
- **Vault:** save your own logins and API keys per app, encrypted (AES-256-GCM) with `VAULT_KEY`. Each reveal is logged.
- **Account:** change password, two-step sign-in (authenticator app).

## Operating notes
- Accounts live in the `control-data` volume (`users.json`, scrypt hashes). The first-time password is removed from `.env` after the first successful start.
- Keep `VAULT_KEY` (and `SESSION_SECRET` if no VAULT_KEY) stable, or saved credentials cannot be decrypted.
- Alerts: set `ALERT_WEBHOOK`, or `TELEGRAM_TOKEN` + `TELEGRAM_CHAT`, in `.env`, then `docker compose up -d`.
- Backups: nightly at `BACKUP_HOUR` (default 3), last 14 kept per app, in `~/backups`. Back up before editing production data.
- Adding an app: edit `apps.json`, then `docker compose up -d --build`.
- The Docker socket is root-equivalent on the host. Keep the password strong and two-step on.
- SQLite editing uses a small helper image (`devx-sqlite:1`, built on first use) that mounts the app's volume.
- Demo: `npm run demo` (sign in as admin / Demo@12345). Tests: `npm test`. Smoke test: `bash test/api.smoke.sh`. API: `/openapi.yaml`.
- Not yet run against a real Docker daemon, a real Postgres or a real SQLite volume. Try the database tab on a small app first.

## Autopilot, Studio, Onboard (real data)
- Connections page: GitHub App (App ID + .pem) and a free AI (Ollama install button, or Groq/Gemini/OpenRouter key).
- Autopilot only drafts fixes. Nothing is pushed, merged or deployed until you approve the review.
- Env: `CADDYFILE` (path to host Caddyfile, mounted in docker-compose.yml), `DOMAIN_SUFFIX` (optional).
- New endpoints under `/api/v1`: connections/*, github/*, autopilot/*, reviews/*, studio/:id/*, onboard/*.

## Orbit
Twelve optional features (design debt, business DNA, proving ground, visitor ghosts, universes, revenue, competitor mirror, fleet brain, weekly gift, talk, client rooms, orbit view). Every switch is **off** until you turn it on under Automation. See [docs/ORBIT.md](docs/ORBIT.md). Nothing pushes, merges or deploys without a review, except a design-debt stylesheet you explicitly whitelist, which can be undone.

