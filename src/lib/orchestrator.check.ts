import assert from "node:assert/strict";
import type { HarnessEvent } from "@infinite/shared";
import {
  applyHarnessEvent,
  applyOrchestrationStreamEvent,
  canRetryWorkerStatus,
  clipTail,
  countWorkers,
  deriveFeedbackItems,
  derivePendingInteractions,
  entriesToText,
  formatElapsed,
  isOrchestrationActiveStatus,
  isWorkerActiveStatus,
  mergeOrchestrationDetail,
  openOrchestrationStream,
  orchestrationStatusLabel,
  parseLimits,
  parseOrchestrationSseEvent,
  parseSseFrames,
  upsertEvent,
  upsertWorker,
  workerElapsedLabel,
  workerElapsedMs,
  workerLiveText,
  workerStatusLabel,
  type OrchestrationDetail,
  type OrchestrationEventDto,
  type WorkerDto,
} from "./orchestrator.js";

// ---- SSE frame parsing ----
{
  const first = parseSseFrames('data: {"type":"orchestration","data":{"id":"o1","status":"r');
  assert.deepEqual(first.events, []);
  assert.equal(first.rest, 'data: {"type":"orchestration","data":{"id":"o1","status":"r');

  const second = parseSseFrames(`${first.rest}unning"}}\n\n: ping\n\ndata: {"type":"event","data":{"id":"e1"}}\n\n`);
  assert.deepEqual(second.events, [
    '{"type":"orchestration","data":{"id":"o1","status":"running"}}',
    '{"type":"event","data":{"id":"e1"}}',
  ]);
  assert.equal(second.rest, "");

  const crlf = parseSseFrames('data: {"type":"worker","data":{"id":"w1"}}\r\n\r\n');
  assert.deepEqual(crlf.events, ['{"type":"worker","data":{"id":"w1"}}']);

  const multi = parseSseFrames("data: line1\ndata: line2\n\n");
  assert.deepEqual(multi.events, ["line1\nline2"]);
}

// ---- SSE event parsing ----
{
  assert.deepEqual(
    parseOrchestrationSseEvent('{"type":"snapshot","data":{"id":"o1"}}'),
    { type: "snapshot", data: { id: "o1" } },
  );
  assert.equal(parseOrchestrationSseEvent("not json"), null);
  assert.equal(parseOrchestrationSseEvent("null"), null);
  assert.equal(parseOrchestrationSseEvent("[]"), null);
  assert.equal(parseOrchestrationSseEvent('{"type":"worker"}'), null);
  assert.equal(parseOrchestrationSseEvent('{"data":{}}'), null);
}

// ---- fixtures ----
const baseOrch = {
  id: "o1",
  projectId: "p1",
  title: "Build feature",
  goal: "Ship it",
  harnessId: "claude",
  modelLabel: "sonnet",
  leadThreadId: "t-lead",
  status: "running",
  maxConcurrency: 2,
  maxWorkers: 8,
  finalSummary: null,
  lastError: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function worker(overrides: Partial<WorkerDto> = {}): WorkerDto {
  return {
    id: "w1",
    orchestrationId: "o1",
    taskId: "task-1",
    threadId: "thread-1",
    name: "Worker One",
    role: "worker",
    harnessId: "claude",
    modelLabel: "sonnet",
    prompt: "do work",
    status: "running",
    lastError: null,
    resultSummary: null,
    orderIndex: 0,
    startedAt: "2026-01-01T00:00:00.000Z",
    finishedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    task: {
      id: "task-1",
      name: "Task One",
      branch: "task/one",
      directory: "/tmp/one",
      port: 3001,
    },
    thread: { id: "thread-1", status: "running" },
    ...overrides,
  };
}

const detail: OrchestrationDetail = {
  ...baseOrch,
  leadThread: {
    id: "t-lead",
    status: "running",
    title: "Build feature",
    harnessId: "claude",
    modelLabel: "sonnet",
  },
  workers: [worker()],
  events: [],
};

// ---- status helpers + counts ----
{
  assert.equal(isWorkerActiveStatus("queued"), true);
  assert.equal(isWorkerActiveStatus("running"), true);
  assert.equal(isWorkerActiveStatus("waiting"), true);
  assert.equal(isWorkerActiveStatus("done"), false);
  assert.equal(isOrchestrationActiveStatus("idle"), true);
  assert.equal(isOrchestrationActiveStatus("done"), false);
  assert.equal(canRetryWorkerStatus("error"), true);
  assert.equal(canRetryWorkerStatus("cancelled"), true);
  assert.equal(canRetryWorkerStatus("done"), false);
  assert.equal(orchestrationStatusLabel("waiting"), "Waiting");
  assert.equal(orchestrationStatusLabel("weird"), "weird");
  assert.equal(workerStatusLabel("error"), "Failed");
  assert.equal(workerStatusLabel("queued"), "Queued");

  const workers = [
    worker({ id: "w1", status: "running" }),
    worker({ id: "w2", status: "waiting" }),
    worker({ id: "w3", status: "done" }),
    worker({ id: "w4", status: "error" }),
    worker({ id: "w5", status: "cancelled" }),
    worker({ id: "w6", status: "queued" }),
  ];
  assert.deepEqual(countWorkers(workers), {
    total: 6,
    queued: 1,
    running: 1,
    waiting: 1,
    done: 1,
    error: 1,
    cancelled: 1,
    active: 3,
  });
}

// ---- elapsed formatting ----
{
  assert.equal(formatElapsed(0), "0s");
  assert.equal(formatElapsed(999), "0s");
  assert.equal(formatElapsed(45_000), "45s");
  assert.equal(formatElapsed(65_000), "1m 05s");
  assert.equal(formatElapsed(3_600_000 + 7 * 60_000), "1h 07m");
  assert.equal(formatElapsed(-5), "0s");
  assert.equal(workerElapsedMs(worker(), Date.parse("2026-01-01T00:01:05.000Z")), 65_000);
  assert.equal(
    workerElapsedMs(
      worker({ finishedAt: "2026-01-01T00:00:10.000Z" }),
      Date.parse("2026-01-01T01:00:00.000Z"),
    ),
    10_000,
  );
  assert.equal(workerElapsedMs(worker({ startedAt: null })), null);
  assert.equal(workerElapsedLabel(worker(), Date.parse("2026-01-01T00:00:42.000Z")), "42s");
  assert.equal(
    workerElapsedLabel(
      worker({ status: "done", finishedAt: null }),
      Date.parse("2026-01-01T00:00:42.000Z"),
    ),
    "",
  );
  assert.equal(
    workerElapsedLabel(
      worker({ status: "done", finishedAt: "2026-01-01T00:00:09.000Z" }),
      Date.parse("2026-01-01T00:00:42.000Z"),
    ),
    "9s",
  );
}

// ---- stream reducer: preserve links + partial patches ----
{
  const partial = worker({ status: "done", resultSummary: "all good" });
  delete partial.task;
  delete partial.thread;
  const merged = upsertWorker(detail.workers, partial);
  assert.equal(merged.length, 1);
  assert.equal(merged[0]?.status, "done");
  assert.equal(merged[0]?.task?.branch, "task/one");
  assert.equal(merged[0]?.thread?.id, "thread-1");

  const added = upsertWorker(merged, worker({ id: "w2", orderIndex: -1, name: "First" }));
  assert.deepEqual(added.map((w) => w.id), ["w2", "w1"]);

  let next = applyOrchestrationStreamEvent(detail, {
    type: "orchestration",
    data: { id: "o1", status: "waiting" },
  });
  assert.equal(next?.status, "waiting");
  assert.equal(next?.title, "Build feature");
  assert.equal(next?.leadThread?.id, "t-lead");

  next = applyOrchestrationStreamEvent(next, {
    type: "worker",
    data: partial,
  });
  assert.equal(next?.workers[0]?.status, "done");
  assert.equal(next?.workers[0]?.task?.id, "task-1");

  const ev1: OrchestrationEventDto = {
    id: "e1",
    orchestrationId: "o1",
    workerId: "w1",
    kind: "worker_feedback",
    payload: { message: "halfway" },
    consumedAt: null,
    createdAt: "2026-01-01T00:00:05.000Z",
  };
  const ev2 = { ...ev1, id: "e2", createdAt: "2026-01-01T00:00:06.000Z" };
  next = applyOrchestrationStreamEvent(next, { type: "event", data: ev1 });
  next = applyOrchestrationStreamEvent(next, { type: "event", data: ev2 });
  assert.deepEqual(next?.events.map((e) => e.id), ["e1", "e2"]);
  const replaced = upsertEvent(next?.events ?? [], { ...ev1, consumedAt: "2026-01-01T00:00:07.000Z" });
  assert.equal(replaced.length, 2);
  assert.equal(replaced[0]?.consumedAt, "2026-01-01T00:00:07.000Z");

  // lead-output/worker-output leave snapshot state untouched
  const same = applyOrchestrationStreamEvent(next, {
    type: "lead-output",
    data: { event: { type: "error", message: "x" } },
  });
  assert.equal(same, next);
  assert.equal(applyOrchestrationStreamEvent(null, { type: "event", data: ev1 }), null);

  // mismatched orchestration patch is ignored
  const wrong = mergeOrchestrationDetail(detail, { id: "other", status: "done" });
  assert.equal(wrong?.status, "running");

  const snapshot = applyOrchestrationStreamEvent(detail, {
    type: "snapshot",
    data: { ...detail, status: "done", finalSummary: "finished" },
  });
  assert.equal(snapshot?.finalSummary, "finished");
}

// ---- pending interactions ----
{
  const events: OrchestrationEventDto[] = [
    {
      id: "e1",
      orchestrationId: "o1",
      workerId: "w1",
      kind: "worker_permission",
      payload: { workerId: "w1", requestId: "r1", name: "Worker One", label: "bash", detail: "rm -rf" },
      consumedAt: null,
      createdAt: "2026-01-01T00:00:01.000Z",
    },
    {
      id: "e2",
      orchestrationId: "o1",
      workerId: "w1",
      kind: "worker_question",
      payload: {
        workerId: "w1",
        requestId: "r2",
        name: "Worker One",
        questions: [
          { question: "Which DB?", header: "DB", options: [{ label: "sqlite" }], multiple: false },
        ],
      },
      consumedAt: null,
      createdAt: "2026-01-01T00:00:02.000Z",
    },
  ];
  let pending = derivePendingInteractions(events);
  assert.equal(pending.permissions.length, 1);
  assert.equal(pending.permissions[0]?.label, "bash");
  assert.equal(pending.questions.length, 1);
  assert.equal(pending.questions[0]?.questions[0]?.question, "Which DB?");

  pending = derivePendingInteractions([
    ...events,
    {
      id: "e3",
      orchestrationId: "o1",
      workerId: "w1",
      kind: "worker_permission_resolved",
      payload: { workerId: "w1", requestId: "r1", reply: "once", by: "user" },
      consumedAt: null,
      createdAt: "2026-01-01T00:00:03.000Z",
    },
  ]);
  assert.equal(pending.permissions.length, 0);
  assert.equal(pending.questions.length, 1);

  pending = derivePendingInteractions([
    ...events,
    {
      id: "e4",
      orchestrationId: "o1",
      workerId: "w1",
      kind: "worker_done",
      payload: { workerId: "w1", name: "Worker One" },
      consumedAt: null,
      createdAt: "2026-01-01T00:00:04.000Z",
    },
  ]);
  assert.equal(pending.permissions.length, 0);
  assert.equal(pending.questions.length, 0);
}

// ---- feedback inbox ----
{
  const mk = (
    id: string,
    kind: string,
    payload: Record<string, unknown>,
    workerId: string | null = "w1",
  ): OrchestrationEventDto => ({
    id,
    orchestrationId: "o1",
    workerId,
    kind,
    payload,
    consumedAt: null,
    createdAt: `2026-01-01T00:00:0${id.replace(/\D/g, "") || "0"}.000Z`,
  });
  const items = deriveFeedbackItems([
    mk("e1", "worker_spawned", { workerId: "w1", name: "Worker One", workspace: "task" }),
    mk("e2", "worker_feedback", {
      workerId: "w1",
      name: "Worker One",
      feedbackKind: "blocker",
      message: "missing key",
    }),
    mk("e3", "worker_permission", {
      workerId: "w1",
      name: "Worker One",
      requestId: "r1",
      label: "bash",
      detail: "ls",
    }),
    mk("e4", "worker_question", {
      workerId: "w1",
      name: "Worker One",
      requestId: "r2",
      questions: [{ question: "Which DB?", options: [] }],
    }),
    mk("e5", "worker_question_resolved", {
      workerId: "w1",
      name: "Worker One",
      requestId: "r2",
      answers: [["sqlite"]],
      by: "user",
    }),
    mk("e6", "worker_done", {
      workerId: "w1",
      name: "Worker One",
      status: "done",
      resultSummary: "Implemented it",
    }),
    mk("e7", "user_message", { prompt: "please continue" }, null),
    mk("e8", "worker_status", { status: "running" }),
  ]);
  assert.deepEqual(
    items.map((item) => item.kind),
    [
      "worker_spawned",
      "worker_feedback",
      "worker_permission",
      "worker_question",
      "worker_question_resolved",
      "worker_done",
      "user_message",
    ],
  );
  assert.equal(items[1]?.tone, "warning");
  assert.equal(items[1]?.title, "Worker One · blocker");
  assert.equal(items[1]?.body, "missing key");
  assert.equal(items[2]?.body, "bash — ls");
  assert.equal(items[3]?.tone, "question");
  assert.equal(items[3]?.body, "Which DB?");
  assert.equal(items[4]?.body, "sqlite · by user");
  assert.equal(items[5]?.tone, "success");
  assert.equal(items[5]?.body, "Implemented it");
  assert.equal(items[6]?.tone, "user");
  assert.equal(items[6]?.title, "You");
  assert.equal(items[6]?.body, "please continue");
}

// ---- lead harness event reducer ----
{
  let entries = applyHarnessEvent([], { type: "session", sessionId: "s1" }, 0);
  assert.equal(entries.length, 0);

  const toolEvent: HarnessEvent = {
    type: "message",
    sessionId: "s1",
    role: "assistant",
    parts: [
      { kind: "text", text: "Checking" },
      { kind: "tool", id: "call-1", name: "spawn_worker", input: { prompt: "x" } },
    ],
  };
  entries = applyHarnessEvent(entries, toolEvent, 1);
  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.parts.length, 2);
  assert.equal(entries[0]?.parts[1]?.type, "tool");
  assert.equal(entries[0]?.parts[1]?.state?.status, "completed");

  entries = applyHarnessEvent(
    entries,
    {
      type: "message",
      sessionId: "s1",
      role: "assistant",
      parts: [
        {
          kind: "tool",
          id: "call-1",
          name: "tool_result",
          output: { workerId: "w1" },
          isError: false,
        },
      ],
    },
    2,
  );
  assert.equal(entries.length, 1, "tool_result merges into existing tool part");
  assert.equal(entries[0]?.parts[1]?.state?.output, '{"workerId":"w1"}');
  assert.equal(entries[0]?.parts[1]?.state?.status, "completed");

  entries = applyHarnessEvent(entries, { type: "error", message: "boom" }, 3);
  assert.equal(entries.length, 2);
  assert.equal(entries[1]?.info.error?.data?.message, "boom");

  entries = applyHarnessEvent(
    entries,
    {
      type: "message",
      sessionId: "s1",
      role: "user",
      parts: [{ kind: "text", text: "hello" }],
    },
    4,
  );
  assert.equal(
    entriesToText(entries),
    "Checking\nerror: boom\nuser: hello",
  );
  assert.equal(workerLiveText(entries), "Checking\nerror: boom");
  assert.equal(clipTail("  abcdef  ", 3), "…def");
  assert.equal(clipTail("abc", 10), "abc");
}

// ---- limits ----
{
  assert.deepEqual(parseLimits({}), { maxConcurrency: 2, maxWorkers: 8 });
  assert.deepEqual(parseLimits({ maxConcurrency: "99", maxWorkers: "0" }), {
    maxConcurrency: 4,
    maxWorkers: 1,
  });
  assert.deepEqual(parseLimits({ maxConcurrency: 3.9, maxWorkers: 12 }), {
    maxConcurrency: 3,
    maxWorkers: 12,
  });
}

// ---- stream consumer smoke test (in-process fake fetch) ----
{
  const originalFetch = globalThis.fetch;
  let closed = false;
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(
        encoder.encode('data: {"type":"snapshot","data":{"id":"o1"}}\n\n'),
      );
      controller.enqueue(
        encoder.encode('data: {"type":"orchestration","data":{"id":"o1","status":"waiting"}}\n\n'),
      );
      controller.close();
    },
  });
  globalThis.fetch = (async () =>
    new Response(body, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    })) as typeof fetch;
  const seen: string[] = [];
  await new Promise<void>((resolve) => {
    const close = openOrchestrationStream("http://test/events", {
      onEvent: (event) => {
        seen.push(event.type);
        if (seen.length === 2) {
          closed = true;
          close();
          resolve();
        }
      },
    });
  });
  globalThis.fetch = originalFetch;
  assert.equal(closed, true);
  assert.deepEqual(seen, ["snapshot", "orchestration"]);
}
