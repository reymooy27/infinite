# Harness-agnostic agent API — plan

Status: in progress — task scoping (#112), server harness registry + `GET /api/harnesses` (#114), frontend route migration to `/api/harness/opencode/...` (#116), and three additional thread harnesses (`agy`/Antigravity, `omp`/Oh My Pi, `dsh`/DeepSeek Harness via the generic NDJSON CLI adapter) landed. Legacy `/api/opencode` alias stays until installed mobile APKs are rebuilt; then remove it. Deferred: `HarnessServerDriver` (wait for a second persistent harness) and event unification (wait for a third harness).
Date: 2026-12-22

## Problem

The agent API is OpenCode-shaped in two different ways:

1. **Naming/routes** — `/api/opencode/:scopeId/{start,stop,status,proxy}` looks
   like an OpenCode-only API, but the scope half of it (resolve an id to a
   working directory) is harness-agnostic. The harness half is an OpenCode
   server driver.
2. **Execution model** — OpenCode is a long-lived `opencode serve` process per
   directory with its own session store; Claude and Codex are one-shot CLI
   processes driven by `runHarnessStream` with sessions in Prisma
   (`AgentThread`/`ThreadEvent`). `if (harnessId === "opencode")` and
   `isOpencode` branches in the UI are a symptom of this split, not just missing
   generalization.

## What already exists

- `packages/shared/src/harness.ts` — `HarnessId`, labels, capabilities, static
  model tables (source of truth for the client).
- `server/lib/harness/adapter.ts` + `index.ts` — adapter contract for CLI
  harnesses (`claude`, `codex`).
- `server/routes/harness.ts` — mounts `opencode`, `claude`, `codex` under
  `/api/harness/:harnessId` (currently unused by the frontend).
- `server/lib/scope.ts` — resolves a project **or** task id to a working
  directory/connection. Used by all agent routes for task isolation.

Still hardcoded: `HARNESSES` and error strings in `server/routes/threads.ts`,
`AgentKind` in `server/lib/agent-preflight.ts`, `HARNESS_BINS` allowlist in
`hostd/opencode-hostd.mjs`, and `isOpencode` conditionals in
`src/apps/AgentChat.tsx`.

## Design decision

Do **not** build a generic plugin system yet. Model two explicit harness
classes behind one registry:

1. **CLI harness** (`claude`, `codex`, future CLIs): add an adapter with
   `buildArgs` + `run`, a shared metadata entry, and a hostd bin allowlist entry.
   This is close to drop-in today.
2. **Server harness** (`opencode`): long-lived process + HTTP proxy + on-disk
   session store. Keep it as its own driver. If a second persistent server
   harness appears, extract a `HarnessServerDriver` (`start/stop/status/proxy`)
   from the existing `opencode.ts` code then — not earlier.

Do not merge OpenCode's event/message/todo/question shapes with `HarnessEvent`
yet. The chat UI already normalizes both lanes; keep the two lanes until a
third harness forces a unified shape.

## API shape

- Make `/api/harness/:harnessId/...` the canonical surface; keep the legacy
  `/api/opencode` alias until installed mobile APKs are rebuilt, then remove it.
- Scope-scoped routes take a **scope id** (project or task) uniformly, not a
  project id with a special case for tasks.
- `AgentThread` already carries `taskId` after the worktree work; ensure thread
  routes (`/api/projects/:scopeId/threads`, `/api/threads/:id/*`) always resolve
  the directory through `scope.ts`.
- Keep harness-scoped routes (run/compact/permissions/questions/checkpoints)
  and scope-scoped routes conceptually separate: a harness runs in a scope.

## Registry

Add one server registry, e.g. `server/lib/harness-registry.ts`:

```ts
type HarnessEntry = {
  id: HarnessId;
  label: string;
  protocol: "proxy" | "thread";
  capabilities: HarnessCapabilities;
  agentKind: AgentKind;
  bin?: HarnessBin; // for CLI/ACP harnesses
};
```

Read `HARNESSES`, `/api/harness` listing, thread error messages, preflight
labels, and hostd bin allowlist from this registry. On the client, replace
remaining `isOpencode` checks with capability/protocol fields from
`HARNESS_CAPABILITIES` (add `protocol` to the shared contract so adding a
harness does not require touching components).

## Adding a harness (target checklist)

1. Add the id to `HarnessId`/`HARNESS_IDS`, label, capabilities, and static
   model list in `packages/shared/src/harness.ts`.
2. Add `server/lib/harness/<id>.ts` adapter (`buildArgs`/`run`) for a CLI/ACP
   harness, or add a server-driver entry for a persistent harness.
3. Register it in the server harness registry.
4. Add the binary to the hostd allowlist (`hostd/opencode-hostd.mjs`) and
   `server/lib/harness-bin.ts` if it runs on the host.
5. Add its session store reader under `server/lib/harness-sessions.ts` if the
   harness persists sessions on disk; otherwise Prisma threads are the store.
6. UI: no per-harness branches beyond capabilities/protocol; the picker and
   thread list read the registry/shared contract.

## Work items

1. **Task scoping for every harness** (do first, in the worktree feature):
   `AgentThread.taskId`, thread/file/git routes resolve scope, UI scope
   switcher. Closes the gap where Claude/Codex task runs still used the project
   root.
2. **Server harness registry** + `GET /api/harnesses`; replace hardcoded
   `HARNESSES` and labels.
3. **Move frontend to `/api/harness/opencode/...`**, keep `/api/opencode`
   alias/removal plan; document the "add a harness" contract in `AGENTS.md`.
4. **Extract `HarnessServerDriver`** only when a second persistent harness is
   actually added.
5. Consider unifying `HarnessEvent` with OpenCode parts only after a third
   harness needs it; measure UI normalization cost first.

## Non-goals (now)

- No plugin loading, dynamic harness discovery, or remote harness marketplace.
- No rewrite of OpenCode session storage into Prisma.
- No change to model capability normalization until a harness needs fields the
  current contract cannot express.
