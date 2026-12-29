# Agent orchestration — plan

Status: Phase 1 implemented; Phase 2 (UI) and Phase 3 pending
Date: 2026-12-29

## Goal

One **orchestrator agent** (the "lead") is given a goal and can:

- **create workers** (independent agent sessions with their own harness, model,
  prompt and task worktree) and run them in parallel,
- **receive feedback** from workers: lifecycle results/errors and explicit
  progress / blocker / question messages,
- **control workers**: list status, send follow-up instructions, answer worker
  questions/permissions, wait for updates, stop/retry, inspect output and diff.

The user talks to the lead in a chat (and can step in directly on any worker).
The lead delegates; workers report back. This is agent-driven orchestration on
top of the existing thread/task/harness machinery, not a separate workflow
engine.

## What already exists (and is reused)

- `AgentThread` + `ThreadEvent` (Prisma) — persisted agent session per harness.
- `server/lib/thread-runs.ts` — in-memory run registry: one active run per
  thread, `AbortController`, SSE subscribers, pending permission/question
  resolvers, interrupt.
- `server/routes/threads.ts` — `POST /api/threads/:id/run` streams `HarnessEvent`
  and persists events. Logic is inline in the route today.
- `server/lib/harness/` + `harness-registry.ts` — 6 harnesses, thread protocol
  (`claude`, `codex`, `agy`, `omp`, `dsh`) and proxy protocol (`opencode`).
  Claude/Codex default to the ACP transport (`server/lib/harness/acp.ts`), whose
  `session/new` already accepts an `mcpServers` array (currently hardcoded `[]`).
- `Task` + `task-worktree.ts` — isolated git worktree, branch, reserved port per
  task; `scope.ts` resolves a task id to that directory for any harness.
- `TaskDashboardPanel` — git summary, checks, PR per task.
- Removed `ParallelAgentsPanel` (one-shot fan-out, client-owned runs) — UI
  reference only.

## Core mechanism: orchestration MCP server

An external harness CLI can't call our HTTP API by itself. Every harness family
we use speaks **MCP** as a client, so Infinite exposes a small MCP server scoped
to one orchestration and injects it into the lead and (optionally) worker runs.

- `server/lib/orchestration-mcp.ts` — minimal MCP JSON-RPC handler (`initialize`,
  `tools/list`, `tools/call`, `ping`, notifications) served over HTTP at
  `POST /api/orchestrator/mcp` with a per-run bearer token. No SDK dependency;
  the protocol surface we need is small.
- `server/lib/orchestration-mcp-bridge.mjs` — ~50-line stdio bridge spawned by
  CLI harnesses that only accept stdio MCP servers: reads JSON-RPC lines from
  stdin, forwards to the backend endpoint with the token, writes responses.
- `RunHarnessOptions.mcpServers` — new optional field:
  `{ name, command, args, env } | { name, url, headers }`.
  - ACP (`acp.ts`): pass through to `session/new`, `session/load`,
    `session/resume` `mcpServers` (fixes the hardcoded `[]`).
  - Claude CLI (`claude.ts`): `--mcp-config <inline JSON>` (+ allow
    `mcp__infinite__*` tools).
  - Codex CLI (`codex.ts`): `-c mcp_servers.infinite.*` config overrides.
  - OpenCode: config/plugin injection in phase 3.
  - Harness registry gains an `mcp` capability flag; harnesses where it is not
    verified still work as workers via lifecycle feedback (below) and can act
    as the lead only if MCP works — verify `claude`, `codex` first, then the
    rest.

Token scoping: the lead token exposes only lead tools; a worker token exposes
only `feedback_to_orchestrator`. A worker cannot spawn workers.

## MCP tools

### Lead tools (token role = `lead`)

| Tool | Input | Behavior |
|---|---|---|
| `spawn_worker` | `{ name, role?, prompt, harnessId?, model?, workspace?: "task" \| "shared" }` | Creates task worktree (unless shared) + worker `AgentThread`, enqueues or starts immediately within limits. Returns `{ workerId, name, status, taskId, branch?, threadId }`. |
| `list_workers` | `{}` | Workers with status, role, harness/model, elapsed, result summary, pending feedback count. |
| `send_worker_message` | `{ workerId, message }` | Follow-up turn on the worker's thread. If worker is running, queued and delivered when the current turn ends; if idle, starts now. |
| `wait_for_workers` | `{ workerIds?, timeoutSeconds? }` | Long-poll (cap ~55s) until a worker event arrives or timeout. Returns events: `worker_done`, `worker_error`, `worker_feedback`, `worker_question`, `worker_permission`, plus `resultSummary`/message payload. Lead calls this in a loop to receive feedback. |
| `get_worker_output` | `{ workerId, tailChars? }` | Last N chars of the worker transcript (for reviewing partial progress). |
| `get_worker_diff` | `{ workerId }` | `git status --short` + diff stat of the worker's worktree (small summary; full diff via task dashboard). |
| `answer_worker` | `{ workerId, requestId, reply \| answers }` | Resolve a pending worker permission (`once/always/reject`) or question (`answers: string[][]`). |
| `stop_worker` | `{ workerId, reason? }` | Interrupts the worker run; worker → `cancelled`. Worktree/branch kept. |
| `retry_worker` | `{ workerId, prompt? }` | Requeue/re-run a failed or cancelled worker, optionally with a new instruction. |
| `finish_orchestration` | `{ summary }` | Declares the goal done; fails if workers are still running/queued unless `{ force: true }`. |

### Worker tools (token role = `worker`)

| Tool | Input | Behavior |
|---|---|---|
| `feedback_to_orchestrator` | `{ kind: "progress" \| "blocker" \| "question" \| "done", message, data? }` | Pushes an `OrchestrationEvent` into the lead's inbox, wakes the lead if idle, and shows in the UI. Returns `{ ok: true }` immediately (non-blocking). |

### Automatic feedback (works for every harness, even without MCP)

- Worker run result (`done` / `error` + final assistant text as
  `resultSummary`), permission requests, questions, and cancellation all push
  `OrchestrationEvent`s and are delivered through `wait_for_workers` / auto-wake.
- Worker progress can also be observed from `ThreadEvent` without its
  cooperation.

## Lead lifecycle & auto-wake

1. User creates an orchestration: `{ title?, goal, harnessId, model?,
   maxConcurrency?, maxWorkers? }`, then starts it.
2. Server creates a lead `AgentThread` in the project root (title = goal),
   materializes the MCP token, and starts the first lead turn via
   `startThreadRun` with the orchestrator MCP server injected and an initial
   prompt describing the goal + tools ("delegate implementation; do not edit
   files yourself; workers report back").
3. The lead spawns workers, then either loops on `wait_for_workers` or ends its
   turn. If it ends its turn with workers still active, orchestration status is
   `waiting`; new worker events **auto-wake** the lead with a digest (batched
   ~500ms to coalesce events, bounded by max lead turns per hour to avoid
   ping-pong loops).
4. When the lead calls `finish_orchestration` (or ends with no active workers
   and gives a final summary), orchestration → `done`. `error`/`cancelled` set
   by policy or user.
5. User messages (`POST /orchestrations/:id/message`) are queued and delivered
   to the lead as a user turn (with resume/session continuity), same as worker
   follow-ups.

**Concurrency/limits** (enforced by the runtime, defaulting): max concurrent
workers 2 (cap 4), max total workers per orchestration 8, worker turn timeout
configurable (none by default), lead token can't exceed these; retries capped.

## Data model (Prisma)

```prisma
model Orchestration {
  id             String   @id @default(cuid())
  projectId      String   @map("project_id")
  userId         String   @default("local-user") @map("user_id")
  title          String
  goal           String
  harnessId      String   @map("harness_id")
  modelLabel     String?  @map("model_label")
  leadThreadId   String?  @map("lead_thread_id")
  mcpToken       String   @map("mcp_token")
  status         String   @default("idle") // idle | running | waiting | done | error | cancelled
  maxConcurrency Int      @default(2) @map("max_concurrency")
  maxWorkers     Int      @default(8) @map("max_workers")
  finalSummary   String?  @map("final_summary")
  createdAt      DateTime @default(now()) @map("created_at")
  updatedAt      DateTime @updatedAt @map("updated_at")

  workers Worker[]
  events  OrchestrationEvent[]

  @@index([projectId, createdAt])
  @@map("orchestrations")
}

model Worker {
  id              String    @id @default(cuid())
  orchestrationId String    @map("orchestration_id")
  taskId          String?   @map("task_id")
  threadId        String?   @map("thread_id")
  mcpToken        String    @map("mcp_token")
  name            String
  role            String    @default("worker")
  harnessId       String    @map("harness_id")
  modelLabel      String?   @map("model_label")
  prompt          String
  status          String    @default("queued") // queued | running | waiting | done | error | cancelled
  lastError       String?   @map("last_error")
  resultSummary   String?   @map("result_summary")
  orderIndex      Int       @default(0) @map("order_index")
  startedAt       DateTime? @map("started_at")
  finishedAt      DateTime? @map("finished_at")
  createdAt       DateTime  @default(now()) @map("created_at")
  updatedAt       DateTime  @updatedAt @map("updated_at")

  orchestration Orchestration @relation(fields: [orchestrationId], references: [id], onDelete: Cascade)

  @@index([orchestrationId, orderIndex])
  @@map("workers")
}

model OrchestrationEvent {
  id              String   @id @default(cuid())
  orchestrationId String   @map("orchestration_id")
  workerId        String?  @map("worker_id")
  kind            String   // worker_spawned | worker_status | worker_feedback | worker_question | worker_permission | lead_ready | user_message
  payload         Json
  consumedAt      DateTime? @map("consumed_at")
  createdAt       DateTime @default(now()) @map("created_at")

  orchestration Orchestration @relation(fields: [orchestrationId], references: [id], onDelete: Cascade)

  @@index([orchestrationId, consumedAt, createdAt])
  @@map("orchestration_events")
}
```

No FK from `Worker` to `Task`/`AgentThread`: deleting a task cascades threads, so
the worker keeps terminal state/summary and the serializer resolves task/thread
when still present.

## Server runtime — `server/lib/orchestrator.ts`

Pure helpers exported for checks + runtime in-memory maps (same style as
`thread-runs.ts`):

- **Refactors first**
  - `server/lib/thread-runner.ts`: extract the body of
    `POST /api/threads/:id/run` into `startThreadRun(thread, input, opts?)`
    where `opts.skipPermissions`/`mcpServers`/`clientSignal` are supported.
    HTTP route becomes a thin SSE wrapper (behavior unchanged).
  - `server/lib/task-create.ts`: extract task creation (branch/worktree/port)
    from `server/routes/tasks.ts`, reused by `spawn_worker`.
- **Orchestration runtime**
  - `createOrchestration`, `startOrchestration`, `sendLeadMessage`, `pause`,
    `cancel`, `finish`.
  - `startLeadTurn(orchestration, prompt)` → `startThreadRun` with
    `mcpServers: [infinite-orchestrator token]`, persisting to the lead thread;
    tracks `leadRunning` in memory; auto-wake scheduler coalesces queued events
    into a digest prompt when the lead is idle and orchestration is active.
  - `spawnWorker`, `scheduleWorkers` (queue + `maxConcurrency`), `startWorker`
    (same runner for thread harnesses; `opencode` in phase 3), follow-up
    message queue per worker, interrupt/retry, `stopAll`.
  - Worker run hooks: on `session`/`message` persist as usual; on `result`
    store `resultSummary` (final assistant text, truncated), push
    `worker_status` event, schedule next queued worker, wake lead; on
    `question`/`permission` set worker `waiting` + push event; on error push
    `worker_status` with error.
  - Worker MCP tool `feedback_to_orchestrator` writes event + wake lead.
  - `wait_for_workers` long-poll implemented with per-orchestration event
    waiter list (resolved on new event or timeout; uses `req.signal`/abort of
    the MCP handler when the lead run is interrupted).
  - **Recovery on boot**: `running`/`waiting` workers with no live run →
    `error` ("interrupted by server restart"); orchestrations stay resumable via
    `resume` (restarts queued work, lead wakes when needed).
- **Events/SSE** for the UI: one bus per orchestration id, snapshot from Prisma
  on connect; event types: `orchestration`, `worker`, `worker-output`
  (`HarnessEvent`), `lead-output` (lead run events; the chat can also read the
  lead thread), `event` (inbox entries), `permission`/`question`.

## API — `server/routes/orchestrations.ts` (mounted at `/api`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/projects/:projectId/orchestrations` | list with counts/status |
| POST | `/projects/:projectId/orchestrations` | create `{ goal, title?, harnessId, modelLabel?, maxConcurrency?, maxWorkers?, start? }` |
| GET | `/orchestrations/:id` | detail: orchestration, lead thread, workers (+ task/thread refs), last events |
| POST | `/orchestrations/:id/start` | start/resume: ensure lead thread, launch lead turn |
| POST | `/orchestrations/:id/message` | `{ prompt }` user → lead (queued if lead is running) |
| POST | `/orchestrations/:id/pause` | pause scheduling + optionally interrupt workers (`{ interrupt?: boolean }`) |
| POST | `/orchestrations/:id/resume` | resume scheduling / wake lead |
| POST | `/orchestrations/:id/cancel` | interrupt lead + all workers and cancel queued; keep worktrees/branches |
| DELETE | `/orchestrations/:id?tasks=1` | delete rows; optionally remove task worktrees |
| POST | `/orchestrations/:id/workers` | user-created worker (same shape as `spawn_worker`, allowed any time) |
| POST | `/orchestrations/:id/workers/:workerId/message` | user → worker follow-up (bypass lead) |
| POST | `/orchestrations/:id/workers/:workerId/interrupt` | stop one worker |
| POST | `/orchestrations/:id/workers/:workerId/retry` | retry failed/cancelled worker |
| POST | `/orchestrations/:id/workers/:workerId/permission/:requestId` | user answers worker permission |
| POST | `/orchestrations/:id/workers/:workerId/question/:requestId` | user answers worker question |
| GET | `/orchestrations/:id/events` | SSE snapshot + live transitions |
| POST | `/api/orchestrator/mcp` | MCP JSON-RPC endpoint (bearer token from lead/worker) |

Worker DTO includes `task` (id, branch, directory, port) and `thread` (id,
status) when present for deep-linking. Notes: user replies to worker
permission/question bypass the lead (lead also sees the resolution event);
the lead's pending `answer_worker` for the same request simply becomes a no-op.

## UI — `src/components/OrchestratorPanel.tsx`

New FocusMode workspace panel `orchestrator` ("Orchestrator", `Users`/`GitFork`
icon), shortcut `Ctrl/Cmd+Shift+O`, command palette entry.

- **Start screen**: goal textarea, lead harness + model picker (reuse model
  picker / `HARNESS_STATIC_MODELS` / live models), limits (concurrency, max
  workers), Start. Existing orchestrations list with status/counts.
- **Running view** (two panes):
  - **Lead chat** (left/main): transcript of the lead thread rendered with the
    existing message/parts renderer; tool calls `spawn_worker`,
    `wait_for_workers`, etc. shown as compact tool rows; input box sends
    `POST /orchestrations/:id/message`. Streaming via lead run events/SSE.
  - **Workers board** (right/bottom): cards per worker — status pill, role/name,
    harness + model, elapsed, live output tail (expand for full stream),
    pending question/permission inline (user can answer), buttons: Message
    (follow-up), Stop, Retry, Open task (selects task + Agent/Git/Preview
    panel), View diff / Create PR (existing task dashboard actions).
  - Header: orchestration status, counts (`2 running · 1 queued · 1 done`),
    pause/resume/cancel-all, final summary panel when done, "Copy all
    summaries".
- **Feedback visibility**: worker feedback events appear in the lead chat as
  system/inbox items ("worker-2 (progress): …") and as a badge on the card;
  clicking a feedback item opens that worker.
- **Persistence**: everything server-side; panel reconnects to
  `/orchestrations/:id/events` and reloads snapshot on mount. Prefs remember
  last selected orchestration/lead model.

## Pure helpers + checks

- `server/lib/orchestrator.check.ts`: worker state transitions, queue
  scheduling with `maxConcurrency`/`maxWorkers`, event coalescing/digest
  formatting, token scope validation (lead vs worker tool lists), MCP
  initialize/tools/list/tools/call framing.
- `server/lib/orchestrator-runtime.check.ts`: fake/stub harness adapter —
  lead spawns 2 workers, one sends `feedback_to_orchestrator`, `wait_for_workers`
  resolves on the feedback, follow-up message queued while running, interrupt
  kills running worker, retry requeues, auto-wake fires once on coalesced
  events. No real model needed.
- `server/lib/thread-runner.check.ts`: extracted runner still streams and
  persists thread events and passes `mcpServers`.
- `server/lib/task-create.check.ts` (if extraction changes behavior).
- `src/lib/orchestrator.check.ts`: client helper formatting, SSE frame
  consumption, worker/feedback item derivation.
- Route check `server/routes/orchestrations.check.ts` where feasible without a
  live model; keep DB-touching scenario in runtime check with local sqlite.

## Work items

### Phase 1 — server core + lead/worker orchestration
1. Extract `startThreadRun` (`server/lib/thread-runner.ts`) and task creation
   (`server/lib/task-create.ts`); keep existing routes' behavior identical.
2. Add `RunHarnessOptions.mcpServers`; plumb through ACP (`session/new` +
   resume/load), Claude CLI (`--mcp-config`), Codex CLI (`-c`), and add
   `mcp` capability to the harness registry after verifying each harness.
3. Prisma models `Orchestration`, `Worker`, `OrchestrationEvent`; `db:push`.
4. Implement MCP handler + stdio bridge + token auth; tool schemas & handlers.
5. Implement `server/lib/orchestrator.ts`: lead lifecycle, worker queue,
   automatic feedback, `wait_for_workers`, auto-wake, recovery, SSE bus.
6. Mount `server/routes/orchestrations.ts` and `/api/orchestrator/mcp`.
7. Checks (pure + runtime with stub harness).

### Phase 2 — UI
1. `OrchestratorPanel` + `src/lib/orchestrator.ts` (API client, SSE, pure
   helpers), register in `WORKSPACE_PANELS`, shortcut, command palette.
2. Lead chat (transcript + input + tool rows) and worker cards live view;
   user controls (pause/cancel, worker stop/retry/message/answer, open task).
3. Feedback inbox rendering, final summary, task dashboard deep links.
4. Checks + manual verification in dev.

### Phase 3 — broader harness support & polish
1. Worker-side MCP injection for all supported harnesses so workers can send
   explicit progress/blocker feedback (verify `agy`/`omp`/`dsh`; otherwise
   lifecycle-only).
2. OpenCode lead/workers: inject orchestration MCP server into the spawned
   `opencode serve` config/plugin and drive sessions via the existing proxy
   driver.
3. Notifications (push/notification center) when a worker is blocked or an
   orchestration finishes; cost/usage rollup if usage events exist.
4. Limits polish: max lead turns/hour, optional worker turn timeout, retry
   caps; orchestration templates (roles/prompt presets) and mobile surface.

## Non-goals

- No autonomous worker-to-worker delegation: only the lead spawns workers;
  workers can only report to the lead.
- No replacing `AgentChat`: the orchestrator panel renders the lead transcript
  with the same parts renderer and deep-links workers to the normal Agent panel
  for full manual interaction.
- No automatic merge of worker branches; PR creation stays explicit per task
  (lead can request it via tools in a later phase, UI/lead summary links it).
- No plugin loading or dynamic harness discovery.

## Open questions (defaults chosen, adjust if needed)

- Default lead harness/model: last used or first available MCP-capable harness
  (`claude`/`codex` verified first).
- Lead workspace: project root, instructed not to edit files (delegation only);
  workers get isolated task worktrees unless `workspace: "shared"` (read-only
  review workers).
- Worker permission handling: default auto-approve inside the worker's worktree
  via existing build-mode skip-permissions; if a harness still asks, the
  request goes to the lead (`answer_worker`) and is visible to the user.
- `maxConcurrency` default 2 (cap 4), `maxWorkers` default 8.
