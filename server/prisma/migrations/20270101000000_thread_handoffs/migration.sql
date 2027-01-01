ALTER TABLE "agent_threads" ADD COLUMN "prior_messages" JSONB;

CREATE TABLE "archived_thread_sessions" (
    "project_id" TEXT NOT NULL,
    "harness_id" TEXT NOT NULL,
    "provider_session_id" TEXT NOT NULL,
    PRIMARY KEY ("project_id", "harness_id", "provider_session_id")
);
