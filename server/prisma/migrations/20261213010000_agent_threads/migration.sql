-- CreateTable
CREATE TABLE "agent_threads" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL DEFAULT 'local-user',
    "harness_id" TEXT NOT NULL,
    "provider_session_id" TEXT,
    "title" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'idle',
    "model_label" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "thread_events" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "thread_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "role" TEXT NOT NULL,
    "parts" JSONB NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "thread_events_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "agent_threads" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "agent_threads_project_id_harness_id_provider_session_id_key" ON "agent_threads"("project_id", "harness_id", "provider_session_id");

-- CreateIndex
CREATE INDEX "agent_threads_project_id_updated_at_idx" ON "agent_threads"("project_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "thread_events_thread_id_seq_key" ON "thread_events"("thread_id", "seq");

-- CreateIndex
CREATE INDEX "thread_events_thread_id_seq_idx" ON "thread_events"("thread_id", "seq");
