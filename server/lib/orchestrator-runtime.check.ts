// Run: node_modules/.bin/tsx server/lib/orchestrator-runtime.check.ts
import assert from "node:assert/strict";
import { prisma } from "./prisma.js";
import { finishRun } from "./thread-runs.js";
import {
  createOrchestration,
  getOrchestrationDetail,
  isLeadRunning,
  pushOrchestrationEvent,
  resetOrchestratorDepsForTests,
  retryWorker,
  sendWorkerMessage,
  setOrchestratorDepsForTests,
  spawnWorker,
  startOrchestration,
  stopWorker,
  waitForWorkerEvents,
  type OrchestratorDeps,
} from "./orchestrator.js";

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function waitFor(
  label: string,
  fn: () => Promise<boolean>,
  timeoutMs = 6000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await fn()) return;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await delay(20);
  }
}

const project = await prisma.project.create({
  data: { name: `orchestrator-check-${Date.now()}`, canvasData: { windows: [] } },
});
const orchestrationIds: string[] = [];

let activeWorkerTurns = 0;
let maxActiveWorkerTurns = 0;
const promptsByWorker = new Map<string, string[]>();
const gates = new Map<string, () => void>();
const leadCalls = new Map<string, number>();
let cancelElapsedMs = -1;

const executeTurnCore: OrchestratorDeps["executeTurn"] = async (thread, run, input) => {
  const worker = await prisma.worker.findFirst({ where: { threadId: thread.id } });
  if (!worker) {
    const orch = await prisma.orchestration.findFirst({ where: { leadThreadId: thread.id } });
    if (!orch) return { hadError: false, assistantText: "", error: null };
    const call = (leadCalls.get(orch.id) ?? 0) + 1;
    leadCalls.set(orch.id, call);
    if (call === 1) {
      await spawnWorker({
        orchestrationId: orch.id,
        name: "auto-a",
        prompt: "auto-job A",
        workspace: "shared",
      });
      await spawnWorker({
        orchestrationId: orch.id,
        name: "auto-b",
        prompt: "auto-job B",
        workspace: "shared",
      });
      return { hadError: false, assistantText: "spawned", error: null };
    }
    if (input.prompt.startsWith("Worker updates arrived")) {
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline) {
        const active = await prisma.worker.count({
          where: {
            orchestrationId: orch.id,
            status: { in: ["queued", "running", "waiting"] },
          },
        });
        if (active === 0) break;
        await delay(20);
      }
      await waitForWorkerEvents(orch.id, undefined, 0);
    }
    return { hadError: false, assistantText: "auto wake done", error: null };
  }

  activeWorkerTurns += 1;
  maxActiveWorkerTurns = Math.max(maxActiveWorkerTurns, activeWorkerTurns);
  const prompts = promptsByWorker.get(worker.id) ?? [];
  prompts.push(input.prompt);
  promptsByWorker.set(worker.id, prompts);

  try {
    if (input.prompt === "feedback-job") {
      await pushOrchestrationEvent(
        worker.orchestrationId,
        "worker_feedback",
        {
          workerId: worker.id,
          name: worker.name,
          kind: "progress",
          message: "halfway",
        },
        worker.id,
      );
      await new Promise<void>((resolve) => {
        gates.set(worker.id, resolve);
      });
      return { hadError: false, assistantText: "feedback done", error: null };
    }
    if (input.prompt === "follow-up") {
      return { hadError: false, assistantText: "follow up done", error: null };
    }
    if (input.prompt === "queued-job") {
      await delay(20);
      return { hadError: false, assistantText: "queued done", error: null };
    }
    if (input.prompt === "gated-job") {
      await new Promise<void>((resolve) => {
        gates.set(worker.id, resolve);
      });
      return { hadError: false, assistantText: "gated done", error: null };
    }
    if (input.prompt === "slow-job") {
      const startedAt = Date.now();
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 2000);
        const onAbort = () => {
          clearTimeout(timer);
          resolve();
        };
        if (run.controller.signal.aborted) onAbort();
        else run.controller.signal.addEventListener("abort", onAbort, { once: true });
      });
      cancelElapsedMs = Date.now() - startedAt;
      if (run.controller.signal.aborted) {
        return { hadError: true, assistantText: "", error: "interrupted" };
      }
      return { hadError: false, assistantText: "slow done", error: null };
    }
    if (input.prompt === "retry-job") {
      return { hadError: false, assistantText: "retry done", error: null };
    }
    if (input.prompt === "auto-job A") {
      await pushOrchestrationEvent(
        worker.orchestrationId,
        "worker_feedback",
        {
          workerId: worker.id,
          name: worker.name,
          kind: "progress",
          message: "A working",
        },
        worker.id,
      );
      await delay(25);
      return { hadError: false, assistantText: "A done", error: null };
    }
    if (input.prompt === "auto-job B") {
      await delay(25);
      return { hadError: false, assistantText: "B done", error: null };
    }
    return { hadError: false, assistantText: `done ${input.prompt}`, error: null };
  } finally {
    activeWorkerTurns -= 1;
    gates.delete(worker.id);
  }
};

const executeTurn: OrchestratorDeps["executeTurn"] = async (thread, run, input, options) => {
  try {
    return await executeTurnCore(thread, run, input, options);
  } finally {
    finishRun(thread.id, run);
  }
};

setOrchestratorDepsForTests({ executeTurn, backendBaseUrl: () => "http://127.0.0.1:7891" });

try {
  // ---- Queue, feedback events, follow-ups, long-poll ----
  // Lead harness must have verified MCP support.
  await assert.rejects(
    () =>
      createOrchestration({
        projectId: project.id,
        goal: "Unsupported lead",
        harnessId: "omp",
      }),
    /cannot be the orchestration lead/,
  );

  const orchA = await createOrchestration({
    projectId: project.id,
    goal: "Test worker queue",
    harnessId: "claude",
    maxConcurrency: 1,
    maxWorkers: 4,
  });
  orchestrationIds.push(orchA.id);
  assert.equal(orchA.status, "idle");

  const w1 = await spawnWorker({
    orchestrationId: orchA.id,
    name: "w1",
    prompt: "feedback-job",
    workspace: "shared",
  });
  const w2 = await spawnWorker({
    orchestrationId: orchA.id,
    name: "w2",
    prompt: "queued-job",
    workspace: "shared",
  });
  await waitFor("w1 running", async () => {
    const row = await prisma.worker.findUnique({ where: { id: w1.id } });
    return row?.status === "running";
  });
  await waitFor("w1 gate", async () => gates.has(w1.id));
  const w2Row = await prisma.worker.findUnique({ where: { id: w2.id } });
  assert.equal(w2Row?.status, "queued", "maxConcurrency=1 keeps w2 queued");
  assert.equal(maxActiveWorkerTurns, 1);

  const waited = await waitForWorkerEvents(orchA.id, [w1.id], 1000);
  assert.equal(waited.timedOut, false);
  assert.equal(waited.events.length, 1);
  assert.equal(waited.events[0].kind, "worker_feedback");
  assert.equal(
    (waited.events[0].payload as Record<string, unknown>).message,
    "halfway",
  );

  const queuedFollowUp = await sendWorkerMessage(w1.id, "follow-up");
  assert.equal(queuedFollowUp.queued, true);
  gates.get(w1.id)?.();

  await waitFor("w1 done", async () => {
    const row = await prisma.worker.findUnique({ where: { id: w1.id } });
    return row?.status === "done";
  });
  await waitFor("w2 done", async () => {
    const row = await prisma.worker.findUnique({ where: { id: w2.id } });
    return row?.status === "done";
  });
  assert.deepEqual(promptsByWorker.get(w1.id), ["feedback-job", "follow-up"]);
  const w1Row = await prisma.worker.findUnique({ where: { id: w1.id } });
  assert.equal(w1Row?.resultSummary, "follow up done");
  assert.equal(maxActiveWorkerTurns, 1, "queued worker never overlaps active worker");

  // Long-poll that starts waiting before the event arrives.
  const w3 = await spawnWorker({
    orchestrationId: orchA.id,
    name: "w3",
    prompt: "gated-job",
    workspace: "shared",
  });
  await waitFor("w3 gate", async () => gates.has(w3.id));
  const waitStarted = Date.now();
  const pendingWait = waitForWorkerEvents(orchA.id, [w3.id], 3000);
  await delay(100);
  await pushOrchestrationEvent(
    orchA.id,
    "worker_feedback",
    {
      workerId: w3.id,
      name: w3.name,
      kind: "progress",
      message: "late event",
    },
    w3.id,
  );
  const late = await pendingWait;
  assert.equal(late.timedOut, false);
  assert.equal(late.events.length, 1);
  assert.equal(
    (late.events[0].payload as Record<string, unknown>).message,
    "late event",
  );
  assert.ok(Date.now() - waitStarted < 2000, "wait_for_workers resolved on event");
  assert.equal(
    (await waitForWorkerEvents(orchA.id, [w3.id], 0)).events.length,
    0,
    "events are consumed after delivery",
  );
  gates.get(w3.id)?.();
  await waitFor("w3 done", async () => {
    const row = await prisma.worker.findUnique({ where: { id: w3.id } });
    return row?.status === "done";
  });

  // ---- Stop / retry ----
  const w4 = await spawnWorker({
    orchestrationId: orchA.id,
    name: "w4",
    prompt: "slow-job",
    workspace: "shared",
  });
  await waitFor("w4 running", async () => {
    const row = await prisma.worker.findUnique({ where: { id: w4.id } });
    return row?.status === "running";
  });
  await stopWorker(w4.id, "stop test");
  await waitFor("w4 cancelled", async () => {
    const row = await prisma.worker.findUnique({ where: { id: w4.id } });
    return row?.status === "cancelled";
  });
  assert.ok(cancelElapsedMs >= 0 && cancelElapsedMs < 1000, "stop aborted running worker");

  await retryWorker(w4.id, "retry-job");
  await waitFor("w4 retried done", async () => {
    const row = await prisma.worker.findUnique({ where: { id: w4.id } });
    return row?.status === "done";
  });
  assert.deepEqual(promptsByWorker.get(w4.id), ["slow-job", "retry-job"]);

  // Done workers take follow-ups via send_worker_message, not retry_worker.
  await assert.rejects(
    () => retryWorker(w1.id, "nope"),
    /only failed or cancelled workers can be retried/,
  );

  // Worker limit.
  await assert.rejects(
    () =>
      spawnWorker({
        orchestrationId: orchA.id,
        name: "overflow",
        prompt: "nope",
        workspace: "shared",
      }),
    /Worker limit reached/,
  );

  // ---- Lead lifecycle + auto-wake ----
  maxActiveWorkerTurns = 0;
  const orchC = await createOrchestration({
    projectId: project.id,
    goal: "Auto wake goal",
    harnessId: "codex",
    maxConcurrency: 1,
    maxWorkers: 2,
  });
  orchestrationIds.push(orchC.id);
  await startOrchestration(orchC.id);
  await waitFor(
    "orchC done",
    async () => {
      const row = await prisma.orchestration.findUnique({ where: { id: orchC.id } });
      return row?.status === "done";
    },
    8000,
  );
  assert.equal(isLeadRunning(orchC.id), false);
  const finalOrch = await prisma.orchestration.findUnique({ where: { id: orchC.id } });
  assert.equal(finalOrch?.finalSummary, "auto wake done");
  assert.equal(leadCalls.get(orchC.id), 2, "lead woke once for coalesced worker events");
  assert.equal(maxActiveWorkerTurns, 1, "auto-wake workers respected maxConcurrency");

  const detail = await getOrchestrationDetail(orchC.id);
  assert.ok(detail);
  assert.equal(detail?.workers.length, 2);
  assert.equal(detail?.leadThread?.harnessId, "codex");
  for (const worker of detail?.workers ?? []) {
    assert.equal(worker.status, "done");
    assert.ok(worker.threadId);
    assert.equal(worker.task, null, "shared workspace worker has no task worktree");
    assert.ok(worker.thread?.id);
  }
  const kinds = detail?.events.map((e) => e.kind) ?? [];
  assert.ok(kinds.includes("worker_feedback"));
  assert.ok(kinds.includes("worker_done"));
  assert.ok(kinds.includes("worker_spawned"));
} finally {
  resetOrchestratorDepsForTests();
  for (const id of orchestrationIds) {
    await prisma.orchestration.deleteMany({ where: { id } });
  }
  await prisma.agentThread.deleteMany({ where: { projectId: project.id } });
  await prisma.project.deleteMany({ where: { id: project.id } });
}

console.log("orchestrator-runtime.check: ok");
