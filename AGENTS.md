# AGENTS.md

## Project: Infinite — Spatial UI Dev Tool

### Commands

- `npm run dev` — Start dev server
- `npm run build` — Production build
- `npm run lint` — ESLint
- `npx patch-package` — Reapply patches (auto-runs on npm install via postinstall)
- `npm run setup:opencode` — One-time host setup (scripts/install-opencode-hostd.mjs): renders + enables systemd user daemon (127.0.0.1:7890, token auth) so the Docker backend spawns opencode serve on the host; needs `docker compose up -d --force-recreate server` after. Fails with install hint if `opencode` binary missing.
- `npm run setup:whisper` — Build vendored `whisper.cpp` into `.whisper-build/bin/whisper-server` and download pinned `ggml-small-q5_1.bin` + Silero VAD into `server/models/`. Docker builds/bakes these automatically.

### Git

- Commit after EVERY change, no exceptions. No partial or staged commits — commit all changes in one shot.
- Always create feature branch for feature made, push it, and open a PR to `master` (`gh pr create --base master`). Never leave a pushed branch without a PR.
- Commit message: conventional commits format, subject ≤50 chars. PR title must also follow conventional commits (enforced by `.github/workflows/conventional-commits.yml`).

### Release

- Versioning driven by `release-please` from conventional commits on `master`: `fix:` → patch, `feat:` → minor, `feat!:`/`BREAKING CHANGE:` → major.
- Push/merge to `master` triggers release-please → creates Release PR → merge Release PR → GitHub Release + git tag.
- Docker image built & pushed to `ghcr.io/reymooy27/infinite:<tag>` + `latest` only when a new release is created (`.github/workflows/docker-release.yml`).
- Do not bypass release-please for version bumps; let it generate changelog + tag.

### Key Files

- `src/App.jsx` — Main layout: hero + pinned workspace + spacer
- `src/components/Canvas.jsx` — Infinite canvas wrapper
- `src/components/WindowFrame.jsx` — Draggable/resizable window
- `src/apps/registry.tsx` — SSHTerminal component with xterm.js init, touch-to-mouse forwarding, Copy button, tmux shortcuts
- `server/lib/ssh.ts` — SSH server with shell options (TERM type), WebSocket streaming
- `server/lib/task-worktree.ts` + `server/routes/tasks.ts` — per-task git worktree isolation; `server/lib/scope.ts` maps a project **or** task id to the agent's working directory
- `server/lib/harness-registry.ts` — server harness metadata (label, protocol `proxy`/`thread`, capabilities, CLI bin, install hint); `packages/shared/src/harness.ts` mirrors it for the UI (`HARNESS_IDS`, `HARNESS_LABELS`, `HARNESS_PROTOCOLS`, `HARNESS_CAPABILITIES`). Adding a one-shot CLI harness (`claude`, `codex`, `agy`, `omp`, `dsh`): add an adapter under `server/lib/harness/` (use `createCliHarnessAdapter` in `cli.ts` for JSON-lines CLIs), register it in `server/lib/harness/index.ts`, extend the shared contract + registry, add the bin to `server/lib/harness-bin.ts` and `hostd/opencode-hostd.mjs`; keep UI branches on capabilities/protocol — see `docs/plans/harness-agnostic-architecture.md`; proxy harnesses also need an entry in `server/lib/harness-rename.ts` (thread harnesses rename `AgentThread.title` with no extra code)
- `src/hooks/useVoiceToText.ts` — AudioWorklet 16 kHz capture + `/ws/voice` client; `src/components/VoiceInputOverlay.tsx` — voice modal with live committed/tentative transcript
- `server/lib/whisper.ts` — manages the local `whisper-server` process; `server/lib/voice-stream.ts` — `/ws/voice` streaming session; `vendor/whisper.cpp/` — vendored engine source; `scripts/setup-whisper.mjs` — build + pinned model download
- `src/stores/useWindowStore.js` — Zustand z-index store
- `vite.config.js` — Vite config with React + Tailwind plugins
- `hostd/opencode-hostd.mjs` — Loopback daemon (127.0.0.1:7890, token auth) that spawns opencode serve on the host for the containerized backend
- `patches/@xterm+xterm+6.0.0.patch` — Link click offset fix
