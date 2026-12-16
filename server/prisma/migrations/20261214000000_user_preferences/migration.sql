-- CreateTable
CREATE TABLE "user_preferences" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" JSONB NOT NULL,
    "user_id" TEXT NOT NULL DEFAULT 'local-user',
    "updated_at" DATETIME NOT NULL
);
