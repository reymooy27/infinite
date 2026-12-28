-- RedefineTables (SQLite cannot ADD COLUMN with a non-constant default)
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_projects" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "user_id" TEXT NOT NULL DEFAULT 'local-user',
    "directory" TEXT,
    "connection_id" INTEGER,
    "canvasData" JSONB NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "last_accessed_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);
INSERT INTO "new_projects" (
    "id",
    "name",
    "user_id",
    "directory",
    "connection_id",
    "canvasData",
    "is_default",
    "created_at",
    "updated_at"
)
SELECT
    "id",
    "name",
    "user_id",
    "directory",
    "connection_id",
    "canvasData",
    "is_default",
    "created_at",
    "updated_at"
FROM "projects";
DROP TABLE "projects";
ALTER TABLE "new_projects" RENAME TO "projects";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
