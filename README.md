# Infinite

> A browser-based developer tool belt: an OpenCode agent first, with SSH
> terminals, Docker / system-monitor / git / code-editor panels, and project
> context — opening in a distraction-free agent workspace.

## What It Does

- **Agent-first workspace (default)** — OpenCode opens as the primary surface;
  add an SSH terminal from its header, then keep the agent and terminal side by
  side while git, file explorer, Docker, and system monitor stay one tap away
- **SSH terminals** — multi-tab xterm.js with tmux support
- **OpenCode agent** — per-project `opencode serve` sessions (plan/build
  modes, slash commands, model switching, inline permission/Ask prompts,
  voice input)
- **Docker manager** — control containers, images, and volumes over SSH
- **System monitor** — btop-style CPU/memory/net/disk; kill processes or free ports
- **Git view** — status, diff, commit/push/pull, AI commit messages
- **Code editor** — Monaco with git diff overlay
- **Relay agent** — reach private-network, Tailscale, or LAN-only SSH hosts
- **File transfer** — SFTP upload/download over a saved connection (Settings → File Transfer)
- **Usage analytics** — live [9router](https://9router.dev) dashboard (requests, tokens, cost, errors)
- **Projects** — workspace state in a local SQLite file
- **Mobile UX** — quick bar, tmux keypad, voice input, shortcuts
- **Docker deploy** — nginx frontend + Node.js backend

## Stack

- Vite 8
- React 19
- Tailwind CSS v4
- Express + WebSocket
- Prisma + SQLite
- xterm.js
- ssh2
- Zustand (state management)
- Nginx (production static serving)

## Features

### Agent-first workspace (default)

**OpenCode is the first view** when the app opens. The workspace panel bar
switches between **Agent**, **Terminal**, **Git**, and **Code**; on wide screens
the selected panel stays beside the agent, while mobile switches the full
viewport to the selected panel. Use **New terminal** in the OpenCode header to
attach an SSH terminal. Docker and system monitor stay one tap (or
`Ctrl+Shift+G/E/B/M/O`) away.

### SSH terminals

xterm.js terminals over WebSocket to a saved SSH connection. Supports multiple
tabs per window, touch scrolling/selection on mobile, tmux helpers, and
terminal buffer caching across project switches.

### Relay agent

For SSH targets not publicly reachable: a small Node.js process (`agent/`)
runs on a machine with access to the target and bridges the session back over
WebSocket. See [Agent Mode](#agent-mode).

### File transfer

SFTP upload/download for a saved SSH connection, opened from **Settings → File
Transfer** (also reachable from the Upload/Download buttons in a terminal
header). Pick a connection, then upload files/folders or browse the remote
filesystem to queue downloads.

### Docker manager

Full Docker control — list/start/stop/restart/pause/remove/prune containers,
images, volumes, and networks, plus logs and inspect — executed **over SSH**
against a saved connection. Live **`docker stats`** (CPU % / memory) stream
alongside each container. Use the Focus Mode Docker toggle
(`Ctrl+Shift+B`) to open the slide-in **Docker panel**.

### System monitor

A btop-style live view of a remote host, over SSH. All metrics are gathered in
a **single SSH round-trip** — `/proc` is sampled twice around a short sleep so
CPU% and network rates are true deltas, not cumulative counters.

- **CPU** — total plus per-core meters, with 1/5/15-min load average
- **Memory & swap** — used/total meters
- **Network** — live rx/tx throughput
- **Disks** — usage per mount point
- **Processes** — top 20, sortable by **CPU** or **memory** (real RSS shown in
  MB/GB, sort runs server-side so the memory list is accurate). Kill any
  process with a graceful **SIGTERM** or a forced **SIGKILL (-9)**.
- **Listening ports** — every TCP/UDP listener (`ss`, falling back to
  `netstat`) with its owning process; kill a process to free a stuck port.
- **Disk cleanup** — scan what is reclaimable, then delete only what you tick:
  the user's freedesktop **Trash**, `/tmp` + `/var/tmp` files **older than 7
  days**, the **package-manager cache** (`apt`/`dnf`/`yum`/`pacman`, whichever
  the host has), and **logs** (journal vacuum to 50M plus truncated *rotated*
  logs — an active `*.log` is never touched). Every row shows its size, the
  "Clean" button turns into an explicit delete confirmation, and each target
  then reports **what it actually did** (`4 item(s) removed`, `no Trash
  directory at …`, apt's own permission error) alongside `before → after` and
  the freed amount, which is **measured by re-scanning**, not predicted. A
  target that had nothing to give says so instead of claiming success. Nothing
  is deleted before you select it.

Use the Focus Mode monitor toggle (`Ctrl+Shift+M`) to open the slide-in panel.
Process/port ownership for other users' sockets requires privileges on the host.
The package cache and journal entries usually need root, so those two report a
permission error instead of failing silently.

### Git view

Per active project: working-tree status (staged / unstaged / untracked), a diff
viewer, and stage / unstage / discard / commit / branch / push / pull / stash
actions. Reached via the Focus Mode git toggle.

- **Commit file tree** — click any commit in the history to inspect the
  files it touched; picking a file jumps to the diff for that exact path
- **GitHub redirect** — one-click buttons to open the current repo /
  branch / file on GitHub
- **AI commit messages** — when an AI API key is configured, the commit
  dialog drafts a Conventional-Commits-style message from the staged
  diff (settings pick the model and style)

### Code editor

A Monaco-based editor for the active project's directory:

- **Syntax highlighting**, autocomplete, multi-cursor, and standard Monaco
  keybindings
- **Save** (`⌘S` / `Ctrl+S`) writes back to the remote host over SSH/SFTP
- **Git diff overlay** — toggle a side-by-side diff against `HEAD` to review
  unsaved changes
- **Recursive file filter** — the tree's search box matches file paths inside
  any already-expanded subfolder; when a query is active, matches render as a
  flat list with the full path
- **Persistent session** — open file, unsaved content, expanded folders, and
  cached directory listings survive reloads

### Voice input (local tinyasr)

Voice input records raw PCM in the browser (16 kHz mono, 100 ms AudioWorklet
chunks) and streams it over `/ws/voice` to a local
[tinyasr](https://github.com/dkaraush/tinyasr) engine. The server runs
`id-ms.tzf` (Indonesian + Malay, ~35 MiB) with leading and trailing silence
trimmed, the keyboard dictionary's 520+ coding terms fed as tinyasr context
biasing plus transcript normalization, streams live partial transcripts while
recording, and commits 10s chunks with 1s audio overlap deduped at word
boundaries. Nothing is sent to Google or a cloud STT provider.

- **Dev setup**: `npm run setup` prepares `.env`, installs dependencies,
  downloads `id-ms.tzf` and `silero_vad.onnx` (~37 MiB total) into
  `server/models/`, builds the vendored engine from `vendor/tinyasr` into
  `.tinyasr-build/tinyasr-serve`, and applies migrations; `npm run doctor`
  checks the result. Both files are SHA-256 verified, gitignored, and local
  runtime assets — not committed to git. (`npm run setup:whisper` still builds
  and downloads just the voice pieces; it needs a Rust toolchain.)
- **Docker**: `Dockerfile.server` ships only the engine binary; the models are
  not baked into the image. On first container start the entrypoint downloads
  them into the mounted `./server/models` directory (or reuses existing files)
  there), so the image stays small. Voice input is disabled until the model is
  available (`GET /api/voice/status`).
- **Desktop shortcut**: `Ctrl/Cmd+Shift+Space` toggles voice recording for the
  active Agent or Terminal panel.
- **Env overrides**: `WHISPER_SERVER_BIN`, `WHISPER_MODEL_PATH`,
  `WHISPER_THREADS` (default half the cores),
  `WHISPER_BEAM_SIZE` (default `2`; set `1` for fastest final decodes),
  `WHISPER_TENTATIVE_BEAM_SIZE` (default `1`; live partial decodes),
  `WHISPER_LANGUAGE` (default `id`), `WHISPER_IDLE_TIMEOUT_MS` (default
  `600000`; `0` keeps the model loaded).
- The browser needs `https://` or `localhost` for microphone access. Recording
  is capped at 5 minutes.

### Usage analytics (9router)

A read-only dashboard of AI/LLM API traffic. Infinite does not store
usage itself — it fetches summaries from a running
[9router](https://9router.dev) instance (default
`http://127.0.0.1:20128`, configurable in Settings → **9router usage
source**).

The Usage panel (sidebar → **Usage**) shows:

- totals for the selected period (today / 24h / 7d / 30d / 60d):
  requests, prompt tokens, completion tokens, cached tokens, and
  estimated cost
- a breakdown table grouped by **model**, **provider**, or **API key**
  (plus **endpoint** when present)
- the most recent requests
- an **Error Log** of the most recent failed requests (status, error
  message, model, provider) for quick triage

The same "today" summary also appears at a glance in the Projects
switcher. Point the endpoint at your 9router base URL; Infinite only
reads the summary — the source of truth stays in 9router.

### Terminal customization

In Settings → **Terminal** you can tune the terminal appearance and
mobile UX:

- **terminal font size** (8–24px)
- **chat font size** — OpenCode conversation text (10–24px)
- **background color** (8 presets + custom)
- **terminal button shortcuts** toggle (on-screen control keys, arrows,
  enter/tab)
- **quick bar buttons** — pick which terminal and tmux shortcuts
  (up to 9) show in the mobile quick bar
- **auto tmux session** — automatically attach to a persistent tmux
  session when opening an SSH terminal so reconnecting doesn't lose
  running processes

The mobile **Shortcut drawer** adds a dedicated **Tmux** tab with a full
keypad: next/prev window, new window, split vertical/horizontal, zoom
pane, kill pane.

### Recommended tmux config

For the best experience with Infinite's tmux integration, add this to
`~/.tmux.conf` on the remote host:

```tmux
# Enable mouse (scroll, select panes, resize)
set -g mouse on

# Start windows/panes at 1 (easier for keypad)
set -g base-index 1
setw -g pane-base-index 1

# Renumber windows when one is closed
set -g renumber-windows on

# Increase history limit
set -g history-limit 50000

# Faster escape sequence (helps with vim/nvim)
set -sg escape-time 10

# Better prefix (Ctrl-a instead of Ctrl-b)
unbind C-b
set -g prefix C-a
bind C-a send-prefix

# Split bindings that match Infinite's keypad
bind | split-window -h -c "#{pane_current_path}"
bind - split-window -v -c "#{pane_current_path}"

# Pane navigation (vim-style)
bind h select-pane -L
bind j select-pane -D
bind k select-pane -U
bind l select-pane -R

# Reload config
bind r source-file ~/.tmux.conf \; display "Config reloaded"
```

**Why these settings matter for Infinite:**

| Setting | Purpose |
|---------|---------|
| `mouse on` | Touch scroll/selection works in xterm.js |
| `base-index 1` | Window numbers match keypad (1-9) |
| `renumber-windows on` | No gaps after killing windows |
| `escape-time 10` | No delay when pressing Escape in vim |
| `split -c "#{pane_current_path}"` | New panes open in same directory |

The on-screen tmux keypad in Infinite sends these default bindings:
- `Ctrl-a n` / `Ctrl-a p` — next/prev window
- `Ctrl-a c` — new window
- `Ctrl-a |` — split horizontal
- `Ctrl-a -` — split vertical
- `Ctrl-a z` — zoom pane
- `Ctrl-a x` — kill pane

If you change the prefix in tmux, update **Settings → Terminal → Quick bar buttons** accordingly.

### Projects

- **Projects** group workspace state (directory + connection) and can be switched
  with Cmd+Shift+P.

### Task isolation (worktree per task)

`POST /api/projects/:id/tasks` creates a task: a new branch
(`infinite/<slug>-xxxx`) plus a git worktree at
`../.infinite-worktrees/<project>/<slug>` (a sibling of the project — never
inside it, so the worktree does not pollute git status). The worktree path is
stored on the task, and every agent/workspace route accepts a **task id
wherever it took a project id**: OpenCode (`/api/harness/opencode/:id/{start,stop,
status,proxy,history}`), threads (`/api/projects/:id/threads`), files
(`/api/projects/:id/files*`), and git (`/api/projects/:id/git*`) all resolve the
task directory. Because OpenCode sessions are keyed by directory, each task
gets its own session list and its own `opencode serve` for free; Claude/Codex
threads record `taskId` so they run and list inside the worktree too.

- **UI** — the task switcher next to the project tabs picks the project root or
  a task worktree; the agent, Git, and Code panels follow the selected scope.
  "New task" creates the branch + worktree; deleting a task removes its
  worktree (uncommitted changes prompt for force).
- **Worktree bootstrap** — creating a task copies the project's ignored env
  files (`.env`, `.env.local`, …) into the worktree and symlinks
  `node_modules` when present, so the task can run the project's tooling
  immediately. Ignored files keep `git status` clean. On an SSH project this
  runs over SSH on the remote host.
- **Per-task port** — each task reserves a free port in `3100-3999` (stored on
  the task, shown in the switcher). Agent runs in the task receive `PORT` plus
  `INFINITE_TASK_ID` / `INFINITE_TASK_NAME` / `INFINITE_TASK_BRANCH` /
  `INFINITE_TASK_DIR`; project-root runs get none of these and never inherit
  the backend's own `PORT`. The host daemon allowlists these keys, so arbitrary
  env cannot reach host-spawned processes.
- Works for local projects (`git worktree add` on the backend host) and POSIX
  SSH projects (`git worktree add` over SSH on the remote host); Windows SSH
  hosts are not supported for task worktrees
- Agents still run on the backend host, so an SSH-only worktree is for Git,
  files, and the code editor; use an SSH terminal on that host to run agents
  there
- `DELETE /api/projects/:id/tasks/:taskId` removes the worktree; a dirty
  worktree returns `409` and needs `?force=1`
- `git worktree prune` runs on create and delete, so worktrees left by a crash
  are reclaimed
- `npx tsx server/lib/task-worktree.check.ts` covers isolation, force-delete,
  duplicate-branch rejection, bootstrap, and port allocation; `task-env.check.ts`
  covers env injection; `node hostd/opencode-hostd.mjs --selfcheck` covers the
  env allowlist

### Agent-first focus mode & mobile UX

- **Focus mode** opens OpenCode first; the panel bar switches
  Terminal, Git, and Code beside the agent. Terminals are opened from the agent
  header and can be hidden without leaving the agent.
- **Quick bar** and **shortcut drawer** surface copy/paste and terminal/tmux/nav
  key pads for touch devices.
- **`j` / `k` history navigation** in Focus Mode steps through the terminal
  scrollback one line at a time and auto-follows the latest output;
  **`Ctrl+Shift+K`** snaps back to live tail.
- **Voice input** in the quick bar transcribes speech into the terminal with
  local tinyasr (via the server; HTTPS or localhost required).
- **Mobile file search** opens a touch-friendly file picker for the active
  project's working directory.
- A global **keyboard shortcut palette** (Cmd palette) lists every shortcut
  and surfaces rarely-used actions on demand.

### Notifications

Two independent paths, and you may want both:

**Terminal bell — works out of the box.** Claude Code rings the bell (`\x07`)
when it finishes a turn. Infinite forwards that to an OS notification whenever
the tab is in the background. Nothing to configure; just allow notifications
when the browser asks. Only works while a tab is still open.

**Web push — survives a closed tab.** Needs a one-time setup on the server plus
a Stop hook in your own Claude Code config.

1. Generate a VAPID keypair and a shared token:

   ```bash
   npx web-push generate-vapid-keys
   openssl rand -hex 32          # for PUSH_TOKEN
   ```

2. Put them in the server `.env` and restart:

   ```env
   VAPID_PUBLIC_KEY=<public key>
   VAPID_PRIVATE_KEY=<private key>
   VAPID_SUBJECT=mailto:you@example.com
   PUSH_TOKEN=<the hex token>
   ```

   Without `VAPID_*` the push routes stay up but report `enabled: false`, and the
   toggle in Settings reports the missing key instead of failing silently.

3. Open **Settings → Push notifications** and turn it on. This needs a secure
   context: `https://` or `localhost`. On plain HTTP over a LAN IP the browser
   does not expose `PushManager` at all.

4. Add a Stop hook to `~/.claude/settings.json` **on the machine where you run
   `claude`** — that is the SSH remote, not your laptop, so the URL has to be
   reachable from there:

   ```json
   {
     "hooks": {
       "Stop": [
         {
           "hooks": [
             {
               "type": "command",
               "command": "jq -c '{title: (\"Claude Code — \" + (.cwd | split(\"/\") | last)), body: ((.last_assistant_message // \"Turn finished\")[0:300])}' | curl -sS -m 5 -X POST http://localhost:7891/api/push/notify -H 'Authorization: Bearer <PUSH_TOKEN>' -H 'Content-Type: application/json' -d @-"
             }
           ]
         }
       ]
     }
   }
   ```

   Claude Code pipes the hook a JSON object on stdin; `jq` turns it into the
   notification payload. `.cwd` becomes the project name (last path segment) and
   `.last_assistant_message` — the final assistant text of the turn — becomes the
   body, so you see *what* was done, not just *that* something finished. The
   `// "Turn finished"` fallback covers Claude Code versions that don't send that
   field. Requires `jq` on the remote.

Both paths use the notification tag `claude-code`, so if a tab happens to be
open you get one notification, not two.

## Quick Start (Docker — recommended)

The fastest way to run Infinite. Two containers: nginx (frontend) + Node.js
(server), sharing a SQLite database on a Docker volume.

### Requirements

- Docker 24+
- Docker Compose v2

### 1. Clone & configure

```bash
git clone https://github.com/your-user/infinite.git
cd infinite
```

Copy the Docker env template and fill in `ENCRYPTION_SECRET`:

```bash
cp .env.docker .env
```

Generate the secret (required — encrypts saved SSH credentials):

```bash
openssl rand -hex 32
```

Paste the output into `.env` as `ENCRYPTION_SECRET`. The file looks like:

```env
# Required — used to encrypt SSH passwords & private keys
ENCRYPTION_SECRET=<paste-here>

# Server
DATABASE_URL=file:/data/infinite.db
WS_PORT=7891
ALLOWED_ORIGINS=http://localhost:9871

# Frontend (build-time, leave empty for local)
VITE_WS_URL=
```

> **Do not lose `ENCRYPTION_SECRET`** — saved SSH credentials cannot be
> recovered without it.

### 2. Build & start

```bash
docker compose up -d --build
```

Open: <http://localhost:9871>

The server container runs `prisma migrate deploy` on start to apply the
committed migrations and create/upgrade the SQLite schema automatically. No
manual database setup needed.

### 3. Verify

```bash
# Check containers are running
docker compose ps

# Check logs
docker compose logs -f server
docker compose logs -f frontend
```

### 4. Access from other devices (LAN, Tailscale, phone, mobile app)

Both ports are published on all interfaces: `9871` (web UI) and `7891` (API +
WebSocket). No extra configuration is needed to reach the web UI from another
device:

- **Same-host origins are accepted automatically.** A request is allowed when
  its `Origin` host matches the `Host` the browser used, so the UI works from
  `http://localhost:9871`, `http://<LAN-IP>:9871`, `http://<tailscale-ip>:9871`,
  or `https://<machine>.<tailnet>.ts.net` (e.g. `tailscale serve`) without
  adding each address to `ALLOWED_ORIGINS`. nginx forwards the original `Host`
  header to the backend; keep that behaviour if you put another reverse proxy
  in front.
- **Mobile app:** the React Native client sends no `Origin` header and talks
  straight to `:7891`. In the app's Settings → **Server API URL**, enter
  `http://<LAN-IP>:7891` or `http://<tailscale-ip>:7891` (or a MagicDNS name).
- **Only list origins when needed:** set `ALLOWED_ORIGINS` (comma-separated
  exact origins) when the frontend is served from a **different** origin than
  the server (split-host deploy with `VITE_WS_URL`) or when a proxy rewrites the
  `Host` header. `*` allows every origin — avoid it on shared networks. A
  rejected request logs `Origin not allowed by CORS: <origin>` and WebSocket
  upgrades get `403`.
- The app has no built-in auth. Expose it only on a trusted network (LAN /
  Tailscale) or behind an authenticating proxy.

### Fresh-install checklist (Docker)

Beyond copying `.env.docker` to `.env` and setting `ENCRYPTION_SECRET`:

- Set `PUID` / `PGID` to `id -u` / `id -g` so files written into mounted
  project directories are owned by your user, not root.
- `PROJECTS_ROOT` defaults to `$HOME`. Narrow it on a shared server; it is
  mounted at the same path inside the container.
- `docker-compose.yml` bind-mounts `${HOME}/.local/share/opencode`,
  `${HOME}/.claude`, and `${HOME}/.codex` read-only for OpenCode history and
  config. Create them on the host if they do not exist yet (Docker would
  otherwise create them as root).
- **OpenCode agent (optional):** Docker containers cannot launch host binaries.
  On a Linux host with a systemd user session, Node.js, and the `opencode` CLI
  installed, run `npm run setup:opencode` once from the repo root, then
  `docker compose up -d --force-recreate server`. It writes
  `OPENCODE_HOSTD_URL` / `OPENCODE_HOSTD_TOKEN` into `.env` and starts a user
  daemon the container reaches via `host.docker.internal`. The daemon binds
  `0.0.0.0`; narrow it with `OPENCODE_HOSTD_BIND` / `OPENCODE_SERVE_HOST` on
  untrusted networks.
- **Voice input:** tinyasr and its models are built into the server image —
  nothing to install. The browser needs `https://` or `localhost` for the
  microphone.
- Changes to `.env` are only picked up when the container is recreated:
  `docker compose up -d --force-recreate server`.

### Architecture

```
┌──────────────────┐       ┌──────────────────┐
│    frontend      │──────▶│     server       │
│  nginx:alpine    │       │  node:22-alpine  │
│  :9871           │       │  :7891           │
└──────────────────┘       └────────┬─────────┘
                                    │
                             ┌──────▼───────┐
                             │  SQLite DB   │
                             │  /data/      │
                             │  (volume)    │
                             └──────────────┘
```

| Container  | Image          | Port  | Role                                    |
| ---------- | -------------- | ----- | --------------------------------------- |
| `frontend` | nginx:alpine   | 9871  | Static files, proxy `/api` & `/ws`      |
| `server`   | node:22-alpine | 7891  | API, WebSocket, SSH, Docker, Git        |
| —          | SQLite volume  | —     | Persistent data (`infinite-data`)       |

### Stop & cleanup

```bash
# Stop containers (data preserved)
docker compose down

# Stop and wipe database
docker compose down -v
```

## Manual Install (local development)

Use this path if you want to run the app directly with Node.js instead of
Docker.

### Requirements

- Node.js 20+
- npm

### One-command setup (recommended)

```bash
npm run setup    # install deps, create .env + secret, download tinyasr models, build voice engine, apply DB migrations
npm run doctor   # verify everything is ready
npm run dev
```

`npm run setup -- --docker` prepares `.env` from `.env.docker` and prefetches the
tinyasr models for Docker (`docker compose up -d --build` after that).

### 1. Configure environment

```bash
cp .env.example .env
```

Generate a 64-character hex secret for encrypting saved SSH credentials:

```bash
openssl rand -hex 32
```

Put the output in `.env` as `ENCRYPTION_SECRET`. A complete `.env` looks
like:

```env
DATABASE_URL=file:./infinite.db
ENCRYPTION_SECRET=<paste-your-generated-secret-here>
VITE_WS_URL=
ALLOWED_ORIGINS=http://localhost:9871
```

Variable reference:

- `DATABASE_URL`: path to the SQLite database file
- `ENCRYPTION_SECRET`: encrypts saved SSH passwords and private keys
  — **if you lose this, saved credentials cannot be recovered**
- `VITE_WS_URL`: leave empty for local dev; set to your server
  URL when the frontend and WS server run on different origins
- `ALLOWED_ORIGINS`: extra origins allowed to call the Express/WebSocket
  server. Same-host origins (whatever host you opened the UI on, including LAN
  IP and Tailscale) and non-browser clients (mobile app, no `Origin`) are
  already allowed; list origins only for split-host or Host-rewriting proxies.
  See [Access from other devices](#4-access-from-other-devices-lan-tailscale-phone-mobile-app)
- `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` / `PUSH_TOKEN`:
  optional, only for web push — see [Notifications](#notifications)

### 2. Set up the database

Infinite uses a local SQLite file (default `./infinite.db`, created next to
the Prisma schema). No external database server is required — the committed
migrations create the schema. To use a different location, set
`DATABASE_URL=file:/path/to/infinite.db` in `.env`.

### 3. Install dependencies and apply migrations

```bash
npm install
npm run db:deploy
```

After editing `server/prisma/schema.prisma`, run `npm run db:migrate` to
generate a new migration and commit it — production applies migrations
(`db:deploy`), not `db push`.

`npm install` also runs `patch-package` and `prisma generate` via
`postinstall`, so you don't need to run them manually.

### 4. Run the app

```bash
npm run dev
```

That starts the Vite dev server on `http://localhost:9871` and the
Express/WebSocket server on `http://localhost:7891`. Open
`http://localhost:9871`.

For local voice input, run `npm run setup:whisper` once to build the engine
(needs `cargo` and a C++ compiler) and download the models
(see [Voice input](#voice-input-local-tinyasr)).

### OpenCode integration (optional)

The OpenCode panel embeds an [`opencode serve`](https://opencode.ai) process
per project — a full chat UI over the opencode HTTP API:

- **Sessions** — create, list, and switch sessions per project
- **Plan / build modes** — a toolbar toggle; plan is read-only, build can edit
- **Slash commands** — autocompleted from the server's command list, with
  inline `/model` suggestions
- **Model picker** — reads the live catalog of providers opencode is
  authenticated for; switch model per session, including model variants such
  as reasoning effort levels
- **Permission prompts** — approve once / always / reject inline when
  opencode asks to run a tool
- **Ask prompts** — answer opencode's `question` prompts inline (single or
  multi-select, with a free-text option)
- **Tool + reasoning views** — collapsible tool calls with status and
  input/output, plus reasoning blocks
- **Attachments** — attach files or paste images; sent to opencode as file parts
- **@ file mentions** — fuzzy file picker (opencode `/find/file`); picked paths
  ship as `file://` parts alongside the prompt
- **Plan checklist** — the session's `todowrite` progress renders as a live
  checklist above the composer (survives reloads via history replay)
- **Syntax-highlighted code blocks** — highlight.js + one-click copy button
- **Voice input** — dictate a message with local tinyasr: 16 kHz AudioWorklet
  capture → `/ws/voice` → `tinyasr-serve`, live committed/tentative transcript,
  5 minute max (HTTPS or localhost required)
- **Live streaming** — SSE event stream updates the thread as parts arrive
- **Chat font size** — adjustable in Settings → Terminal (10–24px)
- **New terminal** — opens a saved SSH connection in the workspace without
  leaving the agent session
- **Idle release** — an `opencode serve` with no session busy for 10 minutes is
  shut down to free RAM, then re-spawned on the next message; opencode persists
  sessions per directory, so the conversation resumes. Tune with
  `OPENCODE_IDLE_TIMEOUT_MS` (ms, `0` disables). Under the host daemon path
  (Docker) set it in `~/.config/infinite/opencode-hostd.env` instead.

#### Host setup

A native backend spawns `opencode serve` directly if `opencode` is on `PATH`.
Under Docker the container can't launch host binaries, so a small host daemon
(`hostd/`) does it over a loopback API instead.

Requirements for the daemon path: Linux with a systemd user session, Node.js,
and the opencode CLI (`curl -fsSL https://opencode.ai/install | bash`).

One-time setup, from the repo root:

```bash
npm run setup:opencode
```

This renders and enables the `infinite-opencode-hostd` systemd user service
(with this checkout's paths), generates a token to
`~/.config/infinite/opencode-hostd.env`, writes `OPENCODE_HOSTD_URL` /
`OPENCODE_HOSTD_TOKEN` into `.env`, and runs a self-check. It is idempotent —
re-run it after moving the repo. Then let the backend pick up the keys:

```bash
docker compose up -d --force-recreate server   # Docker deploy
# or just restart the dev server process       # native dev
```

The daemon and the `opencode serve` processes it spawns bind `0.0.0.0` so a
containerised backend can reach them through `host.docker.internal`. The
loopback URL the setup writes into `.env` is translated to `host.docker.internal`
automatically inside the container, so the same `.env` works for both Docker and
native dev with no edits. On an untrusted network, narrow the exposure with
`OPENCODE_HOSTD_BIND` / `OPENCODE_SERVE_HOST` (e.g. the `docker0` bridge IP).

Without the keys the panel falls back to local spawn; if `opencode` is missing
there too, the start button reports exactly what is missing.

## Build and Lint

```bash
npm run build
npm run lint
```

## Database

Main models in [server/prisma/schema.prisma](/home/rey/project/infinite/server/prisma/schema.prisma:1):

- `Connection`: saved SSH targets and encrypted credentials
- `Project`: project workspace state (directory, connection, saved terminal windows)
- `PushSubscription`: web-push subscriptions
- `VpnProfile`: OpenVPN profiles for a connection

For local development this app uses a fixed local user id, so no auth setup
is currently required.

Infinite was migrated from Postgres to **SQLite** (Prisma + the
`better-sqlite3` driver adapter) — no external database server is needed
and state lives in a single file. A `scripts/migrate-pg-to-sqlite.mjs`
helper exists for moving an existing Postgres dump into the SQLite schema.

## How To Use

### 1. Add an SSH connection

In the SSH panel:

1. Click `Add Connection`
2. Fill in:
   - name
   - host
   - port
   - username
   - auth method: password or private key
3. Leave the route as `Via relay server (public IP)` if the target is publicly
   reachable from the relay server
4. Save and click `Connect`

This opens an SSH terminal beside OpenCode. You can also start from **New
terminal** in the OpenCode header.

### 2. Transfer files

Open **Settings → File Transfer**, pick a saved connection, then upload or
download. Transfers run over SFTP on that SSH connection. The Upload/Download
buttons in a terminal header jump straight here with the connection selected.

### 3. Manage Docker

Open the Docker manager from the Docker toggle in Focus Mode (`Ctrl+Shift+B`).
It runs Docker commands **over SSH** against the selected connection — start,
stop, restart, pause, remove, or prune containers, plus images, volumes,
networks, logs, and inspect.

### 4. Use Git

Focus mode is on by default, so open the git sidebar (git icon or
`Ctrl+Shift+G`). For the active project you can view the status tree, open a
diff, and stage / unstage / discard / commit / branch / push / pull / stash.

### 5. Projects

- Create and switch **Projects** from the Projects panel or Cmd+Shift+P; each
  project stores its own working directory and saved terminal windows.

## Agent Mode

The agent exists for SSH targets that are not publicly reachable.

Examples:

- a machine on your home LAN
- a private cloud VM
- a host only reachable through Tailscale or another VPN

### How Agent Mode Works

Without an agent:

- the server connects directly to `host:port`

With an agent:

- a small Node.js process runs on a machine that can reach the private host
- that process connects back to Infinite over WebSocket
- Infinite tells that process to open the SSH session on its behalf

### When To Use It

Use an agent when the SSH target is reachable from your machine or private
network, but not reachable from the public server.

### Create an Agent

In the Agent panel:

1. Click `Create Agent`
2. Copy the generated command
3. Run that command on the machine that has network access to the target
   host

The command looks like:

```bash
INFINITE_TOKEN=... INFINITE_SERVER=ws://localhost:7891 node agent/index.js
```

When connected successfully, the agent will show as `online`.

### Run the Agent Manually

You can also run it yourself from this repo:

```bash
cd agent
npm install
INFINITE_TOKEN=your-token INFINITE_SERVER=ws://localhost:7891 node index.js
```

Required environment variables:

- `INFINITE_TOKEN`: generated by the app when you create the agent
- `INFINITE_SERVER`: WebSocket base URL for the server, for example
  `ws://localhost:7891` or `wss://your-domain`

### Use an Agent for a Connection

When creating an SSH connection, choose:

```text
Via agent: <agent name>
```

instead of the default direct route.

Important:

- the `host` field must be resolvable from the machine running the agent
- the agent machine must itself be able to reach the SSH target

## Architecture

This repo runs two app processes in development:

- Next.js frontend on `http://localhost:3000`
- Express/WebSocket server on `http://localhost:7891`

The frontend (Vite + nginx) serves static files and proxies API/WS requests to the server. The Express server handles:

- SSH WebSocket sessions
- localhost tunnels
- agent relay connections
- online agent status checks
- Docker control over SSH
- Git operations for projects

## Scripts

```bash
npm run dev
npm run build
npm run start
npm run lint
npm run setup            # one-command local setup
npm run doctor           # verify prerequisites and installation
npm run db:deploy
npm run db:migrate
npm run db:studio
npm run setup:opencode   # optional: one-time OpenCode host daemon setup
```

## Important Files

- [src/App.tsx](/home/rey/project/infinite/src/App.tsx:1): top-level workspace layout
- [src/apps/registry.tsx](/home/rey/project/infinite/src/apps/registry.tsx:1): app registry including SSH terminal wiring
- [src/components/FocusModeLayout.tsx](/home/rey/project/infinite/src/components/FocusModeLayout.tsx:1): agent-first workspace layout
- [src/components/SSHPanel.tsx](/home/rey/project/infinite/src/components/SSHPanel.tsx:1): saved SSH connections UI
- [src/components/SettingsPanel.tsx](/home/rey/project/infinite/src/components/SettingsPanel.tsx:1): settings, file transfer, and terminal options
- [src/components/FileTransferPanel.tsx](/home/rey/project/infinite/src/components/FileTransferPanel.tsx:1): SFTP transfer UI
- [server/index.ts](/home/rey/project/infinite/server/index.ts:1): Express + WebSocket server
- [server/lib/ssh.ts](/home/rey/project/infinite/server/lib/ssh.ts:1): SSH session handling and agent proxy logic
- [server/lib/docker.ts](/home/rey/project/infinite/server/lib/docker.ts:1): Docker-over-SSH control
- [agent/index.js](/home/rey/project/infinite/agent/index.js:1): relay agent process

## Deployment

Infinite has three components, plus an optional agent:

| Component  | Process                | Default port | Role                                                              |
| ---------- | ---------------------- | ------------ | ----------------------------------------------------------------- |
| `frontend` | Vite (dev) / Nginx (prod) | `9871`   | UI, static files, API/WS proxy                                    |
| `server`   | Express + WebSocket    | `7891`       | SSH sessions, agent relay, Docker, Git                            |
| `db`       | SQLite file            | n/a          | Persisted state (connections, projects, push, VPN)                |
| `agent`    | Standalone Node.js     | outbound WS  | Optional proxy that runs where the SSH target is reachable        |

The `frontend` and `server` can run on the same host or different hosts.
The `server` is the only component that needs direct network access to
SSH targets. The `frontend` (nginx) serves static files and proxies
`/api` and `/ws` to the server automatically.

For local single-host Docker, see [Quick Start](#quick-start-docker--recommended).
For local single-host Node.js, see [Manual Install](#manual-install-local-development).

### Split Host (frontend and server on different machines)

The frontend and server are independent processes and can run on
separate hosts. Point `VITE_WS_URL` at the public URL of the server.
Run the server on a host that:

- has a stable public address (or is reachable through Tailscale, Cloudflare
  Tunnel, WireGuard, etc.)
- can reach the SSH targets you want to expose

Run the server on a separate machine (VPS, home lab, etc.) with
`Dockerfile.server`. The example runs on port `7891`:

```bash
docker build -f Dockerfile.server -t infinite-server .
docker run -d \
  --name infinite-server \
  -p 7891:7891 \
  -v "$PWD/server/models:/app/tinyasr/models" \
  -e DATABASE_URL=file:/data/infinite.db \
  -e ENCRYPTION_SECRET=... \
  -e PORT=7891 \
  -e ALLOWED_ORIGINS=https://your-frontend.example.com \
  infinite-server
```

Set `VITE_WS_URL` in the frontend environment to
`wss://server.example.com`. If the server host is behind Tailscale, use the
Tailscale hostname so both ends speak over the tailnet.

> Note: in a split-host setup each host gets its own SQLite file unless they
> share a disk or volume. For a single-host Docker Compose deploy the file is
> shared automatically via the `sqlite_data` volume.

### Reverse Proxy (nginx example)

A minimal nginx config that fronts the frontend on `443` and proxies
WebSocket upgrades to the server on `7891`:

```nginx
server {
  listen 443 ssl http2;
  server_name infinite.example.com;

  ssl_certificate     /etc/letsencrypt/live/infinite.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/infinite.example.com/privkey.pem;

  location / {
    proxy_pass http://127.0.0.1:9871;
  }

  location /ws/ {
    proxy_pass http://127.0.0.1:7891;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 86400;
  }
}
```

Adapt the WebSocket path prefix to whatever `server/index.ts` listens on.

### Systemd (single host)

`infinite.service` and `ecosystem.config.cjs` are provided for running
`vite preview` and the server under PM2 or systemd on a single host. Edit
`infinite.service` to match your install path and user before enabling it:

```bash
sudo cp infinite.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now infinite
```

## Security Notes

- Infinite is currently a single-user app. There is no auth flow; it
  assumes it is running on a trusted network or behind a reverse proxy that
  handles authentication.
- SSH credentials (passwords and private keys) are encrypted at rest with
  `ENCRYPTION_SECRET`. Treat that secret like a database password: if you
  lose it, saved credentials cannot be recovered.
- The relay server can open arbitrary TCP connections to any host you
  configure. Restrict network access to the relay (firewall, Tailscale
  ACL, Cloudflare Tunnel policy) so only trusted clients can reach it.
