-- CreateTable
CREATE TABLE "thread_checkpoints" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "thread_id" TEXT NOT NULL,
    "commit" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "thread_checkpoints_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "agent_threads" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "thread_checkpoints_thread_id_created_at_idx" ON "thread_checkpoints"("thread_id", "created_at");
