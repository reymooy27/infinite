import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const Database = createRequire(import.meta.url)("better-sqlite3") as new (
  filename: string,
) => {
  exec(sql: string): void;
  prepare(sql: string): { all(): Array<{ name: string }> };
  close(): void;
};

const migrationsDir = path.join(process.cwd(), "server", "prisma", "migrations");
const db = new Database(":memory:");
try {
  for (const name of fs.readdirSync(migrationsDir).sort()) {
    const file = path.join(migrationsDir, name, "migration.sql");
    if (!fs.existsSync(file)) continue;
    db.exec(fs.readFileSync(file, "utf8"));
  }

  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all()
    .map((row) => row.name);
  for (const table of ["orchestrations", "workers", "orchestration_events"]) {
    assert.ok(tables.includes(table), `missing table ${table} after migrations`);
  }

  const indexes = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
    .all()
    .map((row) => row.name);
  for (const index of [
    "orchestrations_mcp_token_key",
    "workers_mcp_token_key",
    "workers_orchestration_id_order_index_idx",
    "orchestration_events_orchestration_id_consumed_at_created_at_idx",
  ]) {
    assert.ok(indexes.includes(index), `missing index ${index} after migrations`);
  }
} finally {
  db.close();
}

console.log("prisma-migrations.check: ok");
