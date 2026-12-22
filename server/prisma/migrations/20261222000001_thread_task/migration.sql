-- AlterTable
ALTER TABLE "agent_threads" ADD COLUMN "task_id" TEXT;

-- CreateIndex
CREATE INDEX "agent_threads_project_id_task_id_updated_at_idx" ON "agent_threads"("project_id", "task_id", "updated_at");
