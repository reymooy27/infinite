-- CreateTable
CREATE TABLE "orchestrations" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL DEFAULT 'local-user',
    "title" TEXT NOT NULL,
    "goal" TEXT NOT NULL,
    "harness_id" TEXT NOT NULL,
    "model_label" TEXT,
    "lead_thread_id" TEXT,
    "mcp_token" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'idle',
    "max_concurrency" INTEGER NOT NULL DEFAULT 2,
    "max_workers" INTEGER NOT NULL DEFAULT 8,
    "final_summary" TEXT,
    "last_error" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "workers" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orchestration_id" TEXT NOT NULL,
    "task_id" TEXT,
    "thread_id" TEXT,
    "mcp_token" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'worker',
    "harness_id" TEXT NOT NULL,
    "model_label" TEXT,
    "prompt" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "last_error" TEXT,
    "result_summary" TEXT,
    "order_index" INTEGER NOT NULL DEFAULT 0,
    "started_at" DATETIME,
    "finished_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "workers_orchestration_id_fkey" FOREIGN KEY ("orchestration_id") REFERENCES "orchestrations" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "orchestration_events" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orchestration_id" TEXT NOT NULL,
    "worker_id" TEXT,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "consumed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "orchestration_events_orchestration_id_fkey" FOREIGN KEY ("orchestration_id") REFERENCES "orchestrations" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "orchestrations_mcp_token_key" ON "orchestrations"("mcp_token");

-- CreateIndex
CREATE INDEX "orchestrations_project_id_created_at_idx" ON "orchestrations"("project_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "workers_mcp_token_key" ON "workers"("mcp_token");

-- CreateIndex
CREATE INDEX "workers_orchestration_id_order_index_idx" ON "workers"("orchestration_id", "order_index");

-- CreateIndex
CREATE INDEX "orchestration_events_orchestration_id_consumed_at_created_at_idx" ON "orchestration_events"("orchestration_id", "consumed_at", "created_at");
